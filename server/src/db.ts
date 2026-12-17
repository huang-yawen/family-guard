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
});

export function nowMs(): number {
  return Date.now();
}
