import { API_BASE, STORAGE_KEYS } from '../config';
import type { ApiResponse } from './types';

/** 业务错误：message 为后端返回的人类可读原因 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let authToken: string | null = null;

/** 启动时由会话恢复注入（见 session.ts） */
export function setToken(token: string | null): void {
  authToken = token;
}

export function getToken(): string | null {
  return authToken;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  /** 查询参数，值为 undefined 时自动忽略 */
  query?: Record<string, string | number | undefined>;
}

/**
 * 统一请求封装：
 * - 自动拼接 API_BASE 与 Bearer token；
 * - 解析后端统一 {code,message,data}，code!=0 一律抛 ApiError；
 * - 网络/超时错误抛 ApiError(-1, ...)，界面统一展示。
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query } = options;

  let url = API_BASE + path;
  if (query) {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    if (qs) {
      url += (url.includes('?') ? '&' : '?') + qs;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    // abort = 超时；其余多为网络不可达（如服务端未启动、10.0.2.2 无法路由）
    const isTimeout = (e as Error)?.name === 'AbortError';
    throw new ApiError(-1, isTimeout ? '请求超时（15s），请检查服务端是否启动' : '网络请求失败，请检查网络与服务地址');
  } finally {
    clearTimeout(timer);
  }

  let payload: ApiResponse<T>;
  try {
    payload = (await res.json()) as ApiResponse<T>;
  } catch {
    throw new ApiError(res.status, `服务端返回非 JSON（HTTP ${res.status}）`);
  }

  if (payload.code !== 0 || !res.ok) {
    throw new ApiError(res.status, payload.message || `请求失败（HTTP ${res.status}）`);
  }
  // code===0 且 HTTP 2xx 时必为 ApiOk<T>（ApiErr 已在上面抛出）
  return (payload as import('./types').ApiOk<T>).data;
}

/** 会话持久化 key 统一出口（供 session.ts 使用） */
export const storageKeys = STORAGE_KEYS;
