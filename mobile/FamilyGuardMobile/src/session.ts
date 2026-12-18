import { request, setToken } from './api/client';
import type { AuthResult, MeResult } from './api/types';
import { STORAGE_KEYS } from './config';
import { NativeGuardian } from './native/GuardianNative';

/**
 * 登录会话管理：
 * - token 通过原生模块存 SharedPreferences（不引入额外第三方存储依赖）；
 * - 冷启动 restore() 恢复会话，失败则进入登录页；
 * - 服务端 401（token 过期）时由界面调用 logout() 清理。
 */
export interface Session {
  token: string;
  userId: number;
  username: string;
}

let current: Session | null = null;

export function getSession(): Session | null {
  return current;
}

export async function restoreSession(): Promise<boolean> {
  try {
    const token = await NativeGuardian.getStorage(STORAGE_KEYS.token);
    const username = await NativeGuardian.getStorage(STORAGE_KEYS.username);
    if (!token) {
      return false;
    }
    setToken(token);
    // 用 /auth/me 校验 token 是否仍有效（过期即视为未登录）
    const me = await request<MeResult>('/api/auth/me');
    current = { token, userId: me.id, username: me.username };
    return true;
  } catch {
    setToken(null);
    current = null;
    return false;
  }
}

export async function login(username: string, password: string): Promise<void> {
  const r = await request<AuthResult>('/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  await persist(r, username);
}

export async function register(
  username: string,
  password: string,
  displayName?: string,
): Promise<void> {
  const r = await request<AuthResult>('/api/auth/register', {
    method: 'POST',
    body: { username, password, displayName: displayName || username },
  });
  await persist(r, username);
}

async function persist(r: AuthResult, username: string): Promise<void> {
  await NativeGuardian.setStorage(STORAGE_KEYS.token, r.token);
  await NativeGuardian.setStorage(STORAGE_KEYS.username, username);
  setToken(r.token);
  current = { token: r.token, userId: r.userId, username };
}

export async function logout(): Promise<void> {
  await NativeGuardian.setStorage(STORAGE_KEYS.token, '');
  await NativeGuardian.setStorage(STORAGE_KEYS.username, '');
  setToken(null);
  current = null;
}
