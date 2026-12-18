import mysql from 'mysql2/promise';
import { config } from './config';

/** 连接池：所有 SQL 都通过参数化查询，杜绝 SQL 注入 */
export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  timezone: '+00:00',
  // MySQL 8+/9 默认 caching_sha2_password：本机非 TLS 连接在服务端密码缓存
  // 失效（如服务重启）后需要拉取服务器 RSA 公钥。仅用于本地开发环境，
  // 生产环境应改用 TLS（ssl 选项）而不是放开该开关。
  allowPublicKeyRetrieval: true,
});

export function nowMs(): number {
  return Date.now();
}
