/**
 * 全局配置。
 *
 * - API 基址：Android 模拟器访问宿主机用 10.0.2.2（与阶段二 debug 构建一致）；
 *   真机调试时改为局域网 IP。release 构建由环境注入，不写死生产地址。
 * - 所有密钥类配置不在代码中出现（后端 JWT/DB 密钥在 server/.env）。
 */
export const API_BASE = __DEV__ ? 'http://10.0.2.2:8080' : '';

/** 本地持久化 key（值经原生模块存 SharedPreferences，不落 JS 内存以外的地方） */
export const STORAGE_KEYS = {
  token: 'fg_token',
  username: 'fg_username',
  deviceId: 'fg_device_id',
} as const;
