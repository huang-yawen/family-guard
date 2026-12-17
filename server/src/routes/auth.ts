import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { nowMs, pool } from '../db';
import { HttpError, h, ok } from '../http';
import { requireAuth } from '../middleware/auth';

export const authRouter = Router();

const USERNAME_RE = /^[a-zA-Z0-9_一-龥]{2,64}$/;

/** POST /api/auth/register  注册（首个家庭成员由后续创建家庭时确定） */
authRouter.post(
  '/register',
  h(async (req, res) => {
    const { username, password, displayName } = req.body ?? {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      throw new HttpError(400, '用户名需为 2-64 位字母/数字/下划线或中文');
    }
    if (typeof password !== 'string' || password.length < 8) {
      throw new HttpError(400, '密码至少 8 位');
    }
    const [dup] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
    if ((dup as unknown[]).length > 0) throw new HttpError(409, '用户名已存在');

    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      'INSERT INTO users (username, password_hash, display_name, created_at) VALUES (?,?,?,?)',
      [username, hash, String(displayName ?? username), nowMs()],
    );
    const userId = Number((r[0] as { insertId: number }).insertId);
    ok(res, { userId, token: sign(userId, username) }, 201);
  }),
);

/** POST /api/auth/login  登录 */
authRouter.post(
  '/login',
  h(async (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      throw new HttpError(400, '缺少用户名或密码');
    }
    const [rows] = await pool.query(
      'SELECT id, password_hash FROM users WHERE username = ?',
      [username],
    );
    const user = (rows as Array<{ id: number; password_hash: string }>)[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      throw new HttpError(401, '用户名或密码错误');
    }
    ok(res, { userId: user.id, token: sign(user.id, username) });
  }),
);

/** GET /api/auth/me  当前用户信息 */
authRouter.get(
  '/me',
  requireAuth,
  h(async (req, res) => {
    const u = req.user!;
    const [rows] = await pool.query(
      `SELECT f.id, f.name, m.role FROM families f
       JOIN family_members m ON m.family_id = f.id
       WHERE m.user_id = ? ORDER BY f.id`,
      [u.id],
    );
    ok(res, { id: u.id, username: u.username, families: rows });
  }),
);

function sign(userId: number, username: string): string {
  return jwt.sign({ username }, config.jwt.secret, {
    subject: String(userId),
    expiresIn: config.jwt.expiresIn as jwt.SignOptions['expiresIn'],
  });
}
