import cors from 'cors';
import express from 'express';
import { sweepAlerts } from './alerts';
import { config } from './config';
import { pool } from './db';
import { HttpError, fail } from './http';
import { authRouter } from './routes/auth';
import { devicesRouter } from './routes/devices';
import { familiesRouter } from './routes/families';
import { geofencesRouter } from './routes/geofences';
import { locationsRouter } from './routes/locations';

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// 健康检查（不鉴权）
app.get('/api/health', (_req, res) => {
  res.json({ code: 0, message: 'ok', data: { uptimeSec: Math.round(process.uptime()) } });
});

app.use('/api/auth', authRouter);
app.use('/api/families', familiesRouter);
app.use('/api', devicesRouter); // /api/families/:id/devices 与 /api/devices/:id/...
app.use('/api', locationsRouter); // /api/locations/batch 与 /api/families/:id/alerts
app.use('/api', geofencesRouter); // /api/families/:id/geofences CRUD

// 404
app.use((req, res) => {
  fail(res, 404, `接口不存在: ${req.method} ${req.path}`);
});

// 统一错误处理：业务错误 → 原样状态码；未知错误 → 500（不向客户端泄露堆栈）
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err instanceof HttpError) {
      fail(res, err.status, err.message);
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      fail(res, 400, '请求体 JSON 解析失败');
      return;
    }
    console.error('[error]', err);
    fail(res, 500, '服务器内部错误');
  },
);

async function main(): Promise<void> {
  // 启动前验证数据库连通性（fail fast）
  await pool.query('SELECT 1');
  app.listen(config.port, () => {
    console.log(`family-guardian server listening on :${config.port}`);
  });

  // 告警周期扫描：覆盖「设备彻底静默」的失联场景（单轮异常不中断下一轮）
  const sweepEveryMs = Number(process.env.ALERT_SWEEP_MIN ?? 5) * 60_000;
  setInterval(() => {
    sweepAlerts()
      .then((n) => {
        if (n > 0) console.log(`[alerts] sweep evaluated ${n} device(s)`);
      })
      .catch((e) => console.error('[alerts] sweep failed:', e instanceof Error ? e.message : e));
  }, sweepEveryMs);
}

main().catch((e) => {
  console.error('启动失败:', e instanceof Error ? e.message : e);
  process.exit(1);
});
