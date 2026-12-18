/**
 * 阶段五：告警规则测试（低电量 / 失联）。
 * 运行：npx tsx tests/alerts.test.mts   （需服务端已启动 :8080 + MySQL 可连）
 *
 * 覆盖：
 *  A. 低电量开告警（≤20% 且未充电）
 *  B. 幂等：重复上报不产生重复未关闭告警
 *  C. 恢复：电量回升/充电 → 告警自动关闭（resolved_at）
 *  D. 失联开告警（last_seen 超阈值，直测引擎 evaluateDeviceAlerts）
 *  E. 失联恢复：新上报后告警关闭
 */
import { evaluateDeviceAlerts } from '../src/alerts';
import { pool } from '../src/db';

const BASE = process.env.API_BASE ?? 'http://127.0.0.1:8080';
const RUN = Date.now().toString(36);

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    pass++;
    console.log(`  ✅ ${name}`);
  } else {
    fail++;
    console.log(`  ❌ ${name} ${detail}`);
  }
}

async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json };
}

async function main(): Promise<void> {
  console.log('== A. 低电量开告警 ==');
  const username = `alert_${RUN}`;
  const reg = await api('POST', '/api/auth/register', {
    body: { username, password: 'Passw0rd2026', displayName: username },
  });
  check('注册成功', reg.status === 201 || reg.status === 200, `got ${reg.status}`);
  const token = reg.json?.data?.token;

  const fam = await api('POST', '/api/families', { token, body: { name: `告警测试家庭_${RUN}` } });
  const familyId = fam.json?.data?.id ?? fam.json?.data?.familyId;
  check('创建家庭', !!familyId, JSON.stringify(fam.json));

  const dev = await api('POST', `/api/families/${familyId}/devices`, {
    token,
    body: { deviceId: `alert-dev-${RUN}`, name: '告警测试设备' },
  });
  check('绑定设备', dev.status === 201 || dev.status === 200, JSON.stringify(dev.json));

  // 低电量且未充电 → 应开 low_battery
  const low = await api('POST', `/api/devices/alert-dev-${RUN}/status`, {
    token,
    body: { batteryLevel: 15, isCharging: false, recordedAt: Date.now() },
  });
  check('低电量心跳上报', low.status === 201, `got ${low.status}`);
  await sleep(800); // 告警评估是异步的（不影响心跳响应）

  let alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  let openLow = (alerts.json?.data ?? []).filter(
    (a: any) => a.type === 'low_battery' && a.resolved_at == null,
  );
  check('A: 低电量告警已开启', openLow.length === 1, `open=${openLow.length}`);
  check(
    'A: message 含电量信息',
    openLow.length === 1 && /15%/.test(openLow[0].message),
    openLow[0]?.message,
  );

  console.log('== B. 幂等：重复上报不重复开告警 ==');
  await api('POST', `/api/devices/alert-dev-${RUN}/status`, {
    token,
    body: { batteryLevel: 14, isCharging: false, recordedAt: Date.now() },
  });
  await sleep(800);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  openLow = (alerts.json?.data ?? []).filter(
    (a: any) => a.type === 'low_battery' && a.resolved_at == null,
  );
  check('B: 仍只有 1 条未关闭告警', openLow.length === 1, `open=${openLow.length}`);

  console.log('== C. 恢复：电量回升 → 告警关闭 ==');
  await api('POST', `/api/devices/alert-dev-${RUN}/status`, {
    token,
    body: { batteryLevel: 85, isCharging: false, recordedAt: Date.now() },
  });
  await sleep(800);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  const lowAll = (alerts.json?.data ?? []).filter((a: any) => a.type === 'low_battery');
  const stillOpen = lowAll.filter((a: any) => a.resolved_at == null);
  check('C: 低电量告警已关闭', stillOpen.length === 0, `open=${stillOpen.length}`);
  check('C: 关闭的告警有 resolved_at', lowAll.length >= 1 && lowAll[0].resolved_at != null);

  console.log('== D/E. 失联告警（直测引擎） ==');
  const [devRows] = await pool.query('SELECT id FROM devices WHERE device_id = ?', [
    `alert-dev-${RUN}`,
  ]);
  const deviceRowId = (devRows as Array<{ id: number }>)[0]?.id;
  check('取到设备行 ID', !!deviceRowId);

  // 把 last_seen 拨到 40 分钟前（超过默认 30 分钟阈值）
  await pool.query('UPDATE devices SET last_seen_at = ? WHERE id = ?', [
    Date.now() - 40 * 60_000,
    deviceRowId,
  ]);
  await evaluateDeviceAlerts(deviceRowId!);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  const openOffline = (alerts.json?.data ?? []).filter(
    (a: any) => a.type === 'offline' && a.resolved_at == null,
  );
  check('D: 失联告警已开启', openOffline.length === 1, `open=${openOffline.length}`);

  // 再评估一次 → 幂等，不应重复
  await evaluateDeviceAlerts(deviceRowId!);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  const offlineAll = (alerts.json?.data ?? []).filter((a: any) => a.type === 'offline');
  check(
    'D: 重复评估不产生重复告警',
    offlineAll.filter((a: any) => a.resolved_at == null).length === 1,
    `total=${offlineAll.length}`,
  );

  // 模拟新上报（恢复 last_seen）→ 应关闭
  await api('POST', `/api/devices/alert-dev-${RUN}/status`, {
    token,
    body: { batteryLevel: 85, isCharging: true, recordedAt: Date.now() },
  });
  await sleep(800);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  const stillOpenOffline = (alerts.json?.data ?? []).filter(
    (a: any) => a.type === 'offline' && a.resolved_at == null,
  );
  check('E: 上报后失联告警关闭', stillOpenOffline.length === 0, `open=${stillOpenOffline.length}`);

  await pool.end();
  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail === 0 ? 0 : 1);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e) => {
  console.error('测试异常:', e);
  process.exit(1);
});
