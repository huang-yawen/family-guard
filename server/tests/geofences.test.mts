/**
 * 阶段五：电子围栏测试。
 * 运行：npx tsx tests/geofences.test.mts   （需服务端已启动 :8080 + MySQL 可连）
 *
 * 覆盖：
 *  A. Haversine 距离函数（已知坐标对）
 *  B. 围栏 CRUD + 权限（viewer 403 / 非成员 403 / 参数校验 400）
 *  C. 基线：首次评估只记状态不告警
 *  D. 出围：内→外 翻转产生 geofence_exit，重复上传同位置不刷屏（幂等）
 *  E. 入围：外→内 翻转产生 geofence_enter
 *  F. 删除围栏 → 列表为空、状态级联清理
 */
import { distanceMeters } from '../src/geofences';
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

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 上传一条位置（唯一 eventId/batchId） */
async function upload(
  token: string,
  deviceId: string,
  lat: number,
  lng: number,
): Promise<{ status: number; json: any }> {
  return api('POST', '/api/locations/batch', {
    token,
    body: {
      deviceId,
      batchId: `gf-${RUN}-${Math.random().toString(36).slice(2, 10)}`,
      records: [
        {
          eventId: `gf-${RUN}-${Math.random().toString(36).slice(2, 10)}`,
          latitude: lat,
          longitude: lng,
          accuracyMeters: 5,
          recordedAt: Date.now(),
          isCached: false,
          source: 'test',
        },
      ],
    },
  });
}

async function main(): Promise<void> {
  console.log('== A. Haversine 距离 ==');
  // 天安门 → 约 0m（同点）
  check('同点距离 ≈ 0', distanceMeters(39.9087, 116.3975, 39.9087, 116.3975) < 0.01);
  // 纬度差 0.01° ≈ 1111.9m（赤道附近每度 111.32km，39.9° 处经度 0.01°≈854m）
  const d1 = distanceMeters(39.9087, 116.3975, 39.9187, 116.3975);
  check('纬度 0.01° ≈ 1112m', Math.abs(d1 - 1111.9) < 5, `got ${d1.toFixed(1)}`);
  const d2 = distanceMeters(39.9087, 116.3975, 39.9087, 116.4075);
  check('经度 0.01°@39.9° ≈ 854m', Math.abs(d2 - 854) < 10, `got ${d2.toFixed(1)}`);

  console.log('== B. 围栏 CRUD 与权限 ==');
  const username = `gf_${RUN}`;
  const reg = await api('POST', '/api/auth/register', {
    body: { username, password: 'Passw0rd2026', displayName: username },
  });
  check('注册成功', reg.status === 201 || reg.status === 200, `got ${reg.status}`);
  const token = reg.json?.data?.token;

  const fam = await api('POST', '/api/families', { token, body: { name: `围栏测试家庭_${RUN}` } });
  const familyId = fam.json?.data?.id ?? fam.json?.data?.familyId;
  check('创建家庭', !!familyId, JSON.stringify(fam.json));

  // viewer 角色
  const vName = `gfv_${RUN}`;
  const vReg = await api('POST', '/api/auth/register', {
    body: { username: vName, password: 'Passw0rd2026', displayName: vName },
  });
  const vToken = vReg.json?.data?.token;
  await api('POST', `/api/families/${familyId}/members`, {
    token,
    body: { username: vName, role: 'viewer' },
  });

  const bad = await api('POST', `/api/families/${familyId}/geofences`, {
    token: vToken,
    body: { name: 'x', latitude: 39.9, longitude: 116.4, radiusM: 100 },
  });
  check('viewer 创建围栏 → 403', bad.status === 403, `got ${bad.status}`);

  const noMem = await api('POST', `/api/families/${familyId}/geofences`, {
    body: { name: 'x', latitude: 39.9, longitude: 116.4, radiusM: 100 },
  });
  check('无令牌 → 401', noMem.status === 401, `got ${noMem.status}`);

  const badRadius = await api('POST', `/api/families/${familyId}/geofences`, {
    token,
    body: { name: 'bad', latitude: 39.9, longitude: 116.4, radiusM: 5 },
  });
  check('radiusM < 10 → 400', badRadius.status === 400, `got ${badRadius.status}`);

  // 围栏：圆心 39.94,116.43 半径 200m
  const create = await api('POST', `/api/families/${familyId}/geofences`, {
    token,
    body: { name: '家', latitude: 39.94, longitude: 116.43, radiusM: 200 },
  });
  check('创建围栏 → 201', create.status === 201, JSON.stringify(create.json));
  const fenceId = create.json?.data?.id;

  const list1 = await api('GET', `/api/families/${familyId}/geofences`, { token });
  check('列表含新围栏', (list1.json?.data ?? []).some((f: any) => f.id === fenceId));

  const dev = await api('POST', `/api/families/${familyId}/devices`, {
    token,
    body: { deviceId: `gf-dev-${RUN}`, name: '围栏测试设备' },
  });
  check('绑定设备', dev.status === 201 || dev.status === 200, JSON.stringify(dev.json));

  console.log('== C. 基线：首次评估不告警 ==');
  // 圆心处 → 首次评估应只记录 inside=1 基线
  let up = await upload(token, `gf-dev-${RUN}`, 39.94, 116.43);
  check('上传（围栏内）成功', up.status === 201, `got ${up.status}`);
  await sleep(900);
  let alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  let geofenceAlerts = (alerts.json?.data ?? []).filter((a: any) =>
    String(a.type).startsWith('geofence_'),
  );
  check('基线无围栏告警', geofenceAlerts.length === 0, `got ${geofenceAlerts.length}`);

  console.log('== D. 出围 + 幂等 ==');
  // 圆心外 1km（约 0.011° 纬度差）→ 状态翻转 inside→outside
  up = await upload(token, `gf-dev-${RUN}`, 39.951, 116.43);
  check('上传（围栏外）成功', up.status === 201, `got ${up.status}`);
  await sleep(900);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  geofenceAlerts = (alerts.json?.data ?? []).filter((a: any) =>
    String(a.type).startsWith('geofence_'),
  );
  check(
    '产生 1 条 geofence_exit',
    geofenceAlerts.length === 1 && geofenceAlerts[0].type === 'geofence_exit',
    JSON.stringify(geofenceAlerts),
  );
  check(
    'message 含围栏名',
    geofenceAlerts.length === 1 && /家/.test(geofenceAlerts[0].message),
    geofenceAlerts[0]?.message,
  );

  // 同位置再传两次 → 无翻转，不新增
  await upload(token, `gf-dev-${RUN}`, 39.951, 116.43);
  await upload(token, `gf-dev-${RUN}`, 39.951, 116.43);
  await sleep(900);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  geofenceAlerts = (alerts.json?.data ?? []).filter((a: any) =>
    String(a.type).startsWith('geofence_'),
  );
  check('重复上传不刷屏（仍 1 条）', geofenceAlerts.length === 1, `got ${geofenceAlerts.length}`);

  console.log('== E. 入围 ==');
  up = await upload(token, `gf-dev-${RUN}`, 39.94, 116.43);
  check('上传（回到围栏内）成功', up.status === 201, `got ${up.status}`);
  await sleep(900);
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  geofenceAlerts = (alerts.json?.data ?? []).filter((a: any) =>
    String(a.type).startsWith('geofence_'),
  );
  const enter = geofenceAlerts.filter((a: any) => a.type === 'geofence_enter');
  check(
    '产生 geofence_enter（共 2 条）',
    geofenceAlerts.length === 2 && enter.length === 1,
    JSON.stringify(geofenceAlerts.map((a: any) => a.type)),
  );

  console.log('== F. 删除围栏 ==');
  const del = await api('DELETE', `/api/families/${familyId}/geofences/${fenceId}`, { token });
  check('删除成功', del.status === 200, `got ${del.status}`);
  const list2 = await api('GET', `/api/families/${familyId}/geofences`, { token });
  check('列表已空', (list2.json?.data ?? []).length === 0);
  const [stRows] = await pool.query('SELECT COUNT(*) c FROM geofence_state WHERE geofence_id = ?', [
    fenceId,
  ]);
  check('状态级联清理', (stRows as Array<{ c: number }>)[0].c === 0);
  const del404 = await api('DELETE', `/api/families/${familyId}/geofences/${fenceId}`, { token });
  check('重复删除 → 404', del404.status === 404, `got ${del404.status}`);
  // 历史告警保留
  alerts = await api('GET', `/api/families/${familyId}/alerts`, { token });
  geofenceAlerts = (alerts.json?.data ?? []).filter((a: any) =>
    String(a.type).startsWith('geofence_'),
  );
  check('历史告警保留（2 条）', geofenceAlerts.length === 2, `got ${geofenceAlerts.length}`);

  await pool.end();
  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('测试异常:', e);
  process.exit(1);
});
