import { Router } from 'express';
import { nowMs, pool } from '../db';
import { HttpError, h, ok } from '../http';
import { familyRoleOf, getFamilyRole, requireAuth, requireFamilyRole } from '../middleware/auth';

export const familiesRouter = Router();
familiesRouter.use(requireAuth);

/** POST /api/families  创建家庭（创建者自动成为 admin） */
familiesRouter.post(
  '/',
  h(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name || name.length > 64) throw new HttpError(400, '家庭名称需为 1-64 字');
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [r] = await conn.query(
        'INSERT INTO families (name, created_by, created_at) VALUES (?,?,?)',
        [name, req.user!.id, nowMs()],
      );
      const familyId = Number((r as { insertId: number }).insertId);
      await conn.query(
        "INSERT INTO family_members (family_id, user_id, role, created_at) VALUES (?,?,'admin',?)",
        [familyId, req.user!.id, nowMs()],
      );
      await conn.commit();
      ok(res, { familyId, name, role: 'admin' }, 201);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }),
);

/** GET /api/families/:familyId  家庭信息 + 成员列表（成员可见） */
familiesRouter.get(
  '/:familyId',
  requireFamilyRole(['viewer', 'member', 'admin']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const [fam] = await pool.query('SELECT id, name, created_by FROM families WHERE id = ?', [
      familyId,
    ]);
    const family = (fam as Array<{ id: number; name: string; created_by: number }>)[0];
    if (!family) throw new HttpError(404, '家庭不存在');
    const [members] = await pool.query(
      `SELECT u.id, u.username, u.display_name, m.role
       FROM family_members m JOIN users u ON u.id = m.user_id
       WHERE m.family_id = ? ORDER BY m.id`,
      [familyId],
    );
    ok(res, { ...family, myRole: familyRoleOf(req), members });
  }),
);

/** POST /api/families/:familyId/members  添加成员（仅 admin） */
familiesRouter.post(
  '/:familyId/members',
  requireFamilyRole(['admin']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const { username, role } = req.body ?? {};
    if (!['admin', 'member', 'viewer'].includes(role)) {
      throw new HttpError(400, 'role 必须为 admin / member / viewer');
    }
    const [users] = await pool.query('SELECT id FROM users WHERE username = ?', [String(username ?? '')]);
    const user = (users as Array<{ id: number }>)[0];
    if (!user) throw new HttpError(404, '用户不存在，请先注册');
    try {
      await pool.query(
        'INSERT INTO family_members (family_id, user_id, role, created_at) VALUES (?,?,?,?)',
        [familyId, user.id, role, nowMs()],
      );
    } catch (e: unknown) {
      if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new HttpError(409, '该用户已是家庭成员');
      throw e;
    }
    ok(res, { userId: user.id, role }, 201);
  }),
);

/** DELETE /api/families/:familyId/members/:userId  移除成员（仅 admin，不能移除最后一名 admin） */
familiesRouter.delete(
  '/:familyId/members/:userId',
  requireFamilyRole(['admin']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const userId = Number(req.params.userId);
    const role = await getFamilyRole(userId, familyId);
    if (!role) throw new HttpError(404, '该用户不是家庭成员');
    if (role === 'admin') {
      const [admins] = await pool.query(
        "SELECT COUNT(*) AS n FROM family_members WHERE family_id = ? AND role='admin'",
        [familyId],
      );
      if ((admins as Array<{ n: number }>)[0].n <= 1) {
        throw new HttpError(409, '不能移除最后一名管理员');
      }
    }
    await pool.query('DELETE FROM family_members WHERE family_id = ? AND user_id = ?', [
      familyId,
      userId,
    ]);
    ok(res, null);
  }),
);
