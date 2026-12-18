/**
 * 幂等迁移执行器：把 sql/ 下的 .sql 文件依次跑一遍（全部 IF NOT EXISTS，可重复执行）。
 * 运行：npx tsx scripts/migrate.mts [file.sql...]
 * 不带参数时执行全部 sql/*.sql（按文件名排序）。
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { config } from '../src/config';

async function main(): Promise<void> {
  const sqlDir = path.resolve(process.cwd(), 'sql');
  const args = process.argv.slice(2);
  const files =
    args.length > 0
      ? args.map((a) => path.resolve(a))
      : fs
          .readdirSync(sqlDir)
          .filter((f) => f.endsWith('.sql'))
          .sort()
          .map((f) => path.join(sqlDir, f));

  // 迁移需要一次执行多条语句 → 独立连接开 multipleStatements（仅迁移脚本使用）
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
  try {
    for (const file of files) {
      const sql = fs.readFileSync(file, 'utf8');
      await conn.query(sql);
      console.log(`✅ applied ${path.basename(file)}`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((e) => {
  console.error('迁移失败:', e instanceof Error ? e.message : e);
  process.exit(1);
});
