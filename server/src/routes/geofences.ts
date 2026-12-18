import { Router } from 'express';
import { nowMs, pool } from '../db';
import { HttpError, h, ok } from '../http';
import { requireAuth, requireFamilyRole } from '../middleware/auth';

export const geofencesRouter = Router();

/**
 * GET /api/families/:familyId/geofences  围栏列表（家庭成员可见）
 */
geofencesRouter.get(
  '/families/:familyId/geofences',
  requireAuth,
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const role = await myRole(req.user!.id, familyId);
    if (!role) throw new HttpError(403, '您不是该家庭成员');
    const [rows] = await pool.query(
      `SELECT id, name, center_lat, center_lng, radius_m, created_by, created_at
       FROM geofences WHERE family_id = ? ORDER BY id`,
      [familyId],
    );
    ok(res, rows);
  }),
);

/**
 * POST /api/families/:familyId/geofences  创建围栏（admin/member，viewer 服务端 403）
 * body: { name, latitude, longitude, radiusM }
 */
geofencesRouter.post(
  '/families/:familyId/geofences',
  requireFamilyRole(['admin', 'member']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const name = String(req.body?.name ?? '').trim();
    const latitude = req.body?.latitude;
    const longitude = req.body?.longitude;
    const radiusM = req.body?.radiusM;

    if (!name || name.length > 64) throw new HttpError(400, 'name 需为 1-64 字符');
    if (typeof latitude !== 'number' || latitude < -90 || latitude > 90) {
      throw new HttpError(400, 'latitude 无效');
    }
    if (typeof longitude !== 'number' || longitude < -180 || longitude > 180) {
      throw new HttpError(400, 'longitude 无效');
    }
    // 半径上限 50km：围栏是家庭级语义，超大范围无意义且易误配
    if (typeof radiusM !== 'number' || !Number.isFinite(radiusM) || radiusM < 10 || radiusM > 50_000) {
      throw new HttpError(400, 'radiusM 需为 10-50000（米）');
    }

    const [result] = await pool.query(
      `INSERT INTO geofences (family_id, name, center_lat, center_lng, radius_m, created_by, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [familyId, name, latitude, longitude, radiusM, req.user!.id, nowMs()],
    );
    ok(res, { id: (result as { insertId: number }).insertId }, 201);
  }),
);

/**
 * DELETE /api/families/:familyId/geofences/:geofenceId  删除围栏（admin/member）
 * 级联删除 geofence_state；已产生的历史告警保留（审计）。
 */
geofencesRouter.delete(
  '/families/:familyId/geofences/:geofenceId',
  requireFamilyRole(['admin', 'member']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const geofenceId = Number(req.params.geofenceId);
    if (!Number.isInteger(geofenceId) || geofenceId <= 0) {
      throw new HttpError(400, '围栏 ID 无效');
    }
    const [rows] = await pool.query(
      'SELECT id FROM geofences WHERE id = ? AND family_id = ?',
      [geofenceId, familyId],
    );
    if ((rows as unknown[]).length === 0) throw new HttpError(404, '围栏不存在');
    await pool.query('DELETE FROM geofences WHERE id = ?', [geofenceId]);
    ok(res, null);
  }),
);

async function myRole(userId: number, familyId: number): Promise<string | null> {
  const [rows] = await pool.query(
    'SELECT role FROM family_members WHERE family_id = ? AND user_id = ?',
    [familyId, userId],
  );
  return ((rows as Array<{ role: string }>)[0]?.role as string) ?? null;
}
