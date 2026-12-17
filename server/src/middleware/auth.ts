import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { pool } from '../db';
import { HttpError, fail } from '../http';

export interface AuthUser {
  id: number;
  username: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export interface TokenPayload extends jwt.JwtPayload {
  sub: string;
  username: string;
}

/** 校验 Bearer JWT，写入 req.user */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(header);
    if (!m) throw new HttpError(401, '缺少访问令牌');
    let payload: TokenPayload;
    try {
      payload = jwt.verify(m[1], config.jwt.secret) as TokenPayload;
    } catch {
      throw new HttpError(401, '令牌无效或已过期');
    }
    const [rows] = await pool.query(
      'SELECT id, username FROM users WHERE id = ?',
      [Number(payload.sub)],
    );
    const user = (rows as Array<{ id: number; username: string }>)[0];
    if (!user) throw new HttpError(401, '用户不存在');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export type FamilyRole = 'admin' | 'member' | 'viewer';

/** 查询用户在家庭中的角色；非成员返回 null */
export async function getFamilyRole(
  userId: number,
  familyId: number,
): Promise<FamilyRole | null> {
  const [rows] = await pool.query(
    'SELECT role FROM family_members WHERE family_id = ? AND user_id = ?',
    [familyId, userId],
  );
  const row = (rows as Array<{ role: FamilyRole }>)[0];
  return row?.role ?? null;
}

/**
 * 家庭角色守卫：req.params 中的 familyId 参数。
 * 允许角色：至少 viewer（只读）；写操作传 ['admin','member']，成员管理传 ['admin']。
 * 只读角色的一切写操作在服务端被拒绝（服务端强制校验，不依赖前端隐藏按钮）。
 */
export function requireFamilyRole(allowed: FamilyRole[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new HttpError(401, '缺少访问令牌');
      const familyId = Number(req.params.familyId);
      if (!Number.isInteger(familyId) || familyId <= 0) {
        throw new HttpError(400, '家庭 ID 无效');
      }
      const role = await getFamilyRole(req.user.id, familyId);
      if (!role) throw new HttpError(403, '您不是该家庭成员');
      if (!allowed.includes(role)) {
        fail(res, 403, `当前角色（${role}）无权执行此操作`);
        return;
      }
      // 供后续处理器直接使用，避免重复查询
      (req as Request & { familyRole?: FamilyRole }).familyRole = role;
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function familyRoleOf(req: Request): FamilyRole {
  return (req as Request & { familyRole?: FamilyRole }).familyRole!;
}
