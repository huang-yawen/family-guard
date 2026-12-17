import path from 'path';
import dotenv from 'dotenv';

// 显式按模块位置解析 .env（不依赖进程 cwd，兼容 npm/tsx watch 子进程）
const ENV_FILE = path.resolve(__dirname, '..', '.env');
const envResult = dotenv.config({ path: ENV_FILE });
if (process.env.DEBUG_ENV === '1') {
  console.log(
    `[debug] cwd=${process.cwd()} __dirname=${__dirname} envFile=${ENV_FILE} ` +
      `parsed=${Object.keys(envResult.parsed ?? {}).length} err=${envResult.error?.message ?? 'none'}`,
  );
}

/**
 * 配置集中管理：所有密钥/凭据只从环境变量读取，代码中不出现任何硬编码密钥。
 * 关键配置缺失时启动即失败（fail fast）。
 */
function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    throw new Error(`缺少必要环境变量 ${name}（请参照 .env.example 配置 .env）`);
  }
  return v.trim();
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'family_guardian',
    password: required('DB_PASSWORD'),
    database: process.env.DB_NAME ?? 'family_guardian',
  },
  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  },
};
