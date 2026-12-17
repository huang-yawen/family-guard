/**
 * 阶段三 API 集成测试（对运行中的服务端执行，不依赖测试框架）。
 * 运行：node tests/api.test.mjs   （需服务端已在 :8080 启动）
 * 覆盖：注册/登录、家庭与三角色权限、设备绑定、批量上传幂等、分页、状态心跳、告警、鉴权失败路径。
 */
const BASE = process.env.API_BASE ?? 'http://127.0.0.1:8080';
const RUN = Date.now().toString(36); // 每次运行用不同用户名，避免与历史数据冲突

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  ✅ ${name}`);
  } else {
    fail++;
    console.log(`  ❌ ${name} ${detail}`);
  }
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json };
}

async function main() {
  console.log('== 1. 注册与登录 ==');
  const users = {};
  for (const [key, username] of [
    ['admin', `admin_${RUN}`],
    ['member', `member_${RUN}`],
    ['viewer', `viewer_${RUN}`],
    ['stranger', `stranger_${RUN}`],
  ]) {
    const r = await api('POST', '/api/auth/register', {
      body: { username, password: 'password123', displayName: username },
    });
    check(`注册 ${key} → 201`, r.status === 201 && r.json?.code === 0, JSON.stringify(r));
    users[key] = { username, token: r.json?.data?.token };
  }
  const dup = await api('POST', '/api/auth/register', {
    body: { username: users.admin.username, password: 'password123' },
  });
  check('重复注册 → 409', dup.status === 409, `got ${dup.status}`);
  const badLogin = await api('POST', '/api/auth/login', {
    body: { username: users.admin.username, password: 'wrong-pass' },
  });
  check('错误密码 → 401', badLogin.status === 401, `got ${badLogin.status}`);
  const login = await api('POST', '/api/auth/login', {
    body: { username: users.member.username, password: 'password123' },
  });
  check('正常登录 → token', login.status === 200 && typeof login.json?.data?.token === 'string');
  users.member.token = login.json.data.token;
  const noAuth = await api('GET', '/api/auth/me');
  check('无令牌 /me → 401', noAuth.status === 401, `got ${noAuth.status}`);
  const badAuth = await api('GET', '/api/auth/me', { token: 'not.a.jwt' });
  check('伪造令牌 → 401', badAuth.status === 401, `got ${badAuth.status}`);

  console.log('== 2. 家庭与角色 ==');
  const fam = await api('POST', '/api/families', {
    token: users.admin.token,
    body: { name: `测试家庭_${RUN}` },
  });
  check('创建家庭 → 201 admin', fam.status === 201 && fam.json?.data?.role === 'admin', JSON.stringify(fam));
  const familyId = fam.json.data.familyId;

  const addMember = await api('POST', `/api/families/${familyId}/members`, {
    token: users.admin.token,
    body: { username: users.member.username, role: 'member' },
  });
  check('管理员添加 member → 201', addMember.status === 201, `got ${addMember.status}`);
  const addViewer = await api('POST', `/api/families/${familyId}/members`, {
    token: users.admin.token,
    body: { username: users.viewer.username, role: 'viewer' },
  });
  check('管理员添加 viewer → 201', addViewer.status === 201, `got ${addViewer.status}`);

  const viewerAdd = await api('POST', `/api/families/${familyId}/members`, {
    token: users.viewer.token,
    body: { username: users.stranger.username, role: 'member' },
  });
  check('viewer 添加成员 → 403（服务端拒绝）', viewerAdd.status === 403, `got ${viewerAdd.status}`);
  const memberAdd = await api('POST', `/api/families/${familyId}/members`, {
    token: users.member.token,
    body: { username: users.stranger.username, role: 'member' },
  });
  check('member 添加成员 → 403（仅 admin）', memberAdd.status === 403, `got ${memberAdd.status}`);
  const strangerRead = await api('GET', `/api/families/${familyId}`, {
    token: users.stranger.token,
  });
  check('非成员读家庭 → 403', strangerRead.status === 403, `got ${strangerRead.status}`);
  const famInfo = await api('GET', `/api/families/${familyId}`, { token: users.viewer.token });
  check(
    'viewer 可读家庭且 myRole=viewer',
    famInfo.status === 200 && famInfo.json?.data?.myRole === 'viewer' && famInfo.json.data.members.length === 3,
    JSON.stringify(famInfo.json),
  );
  const badRole = await api('POST', `/api/families/${familyId}/members`, {
    token: users.admin.token,
    body: { username: users.stranger.username, role: 'superuser' },
  });
  check('非法角色 → 400', badRole.status === 400, `got ${badRole.status}`);

  console.log('== 3. 设备绑定 ==');
  const deviceId = `dev-${RUN}`;
  const bind = await api('POST', `/api/families/${familyId}/devices`, {
    token: users.admin.token,
    body: { deviceId, name: '奶奶的手机' },
  });
  check('绑定设备 → 201', bind.status === 201, JSON.stringify(bind));
  const rebind = await api('POST', `/api/families/${familyId}/devices`, {
    token: users.admin.token,
    body: { deviceId, name: '奶奶的手机' },
  });
  check('重复绑定同家庭 → 幂等成功', rebind.status === 200 && rebind.json?.data?.alreadyBound === true, JSON.stringify(rebind));
  const bindViewer = await api('POST', `/api/families/${familyId}/devices`, {
    token: users.viewer.token,
    body: { deviceId: `dev2-${RUN}` },
  });
  check('viewer 绑定设备 → 403', bindViewer.status === 403, `got ${bindViewer.status}`);

  // 第二个家庭，验证跨家庭设备冲突
  const fam2 = await api('POST', '/api/families', {
    token: users.stranger.token,
    body: { name: `另一个家庭_${RUN}` },
  });
  const bindConflict = await api('POST', `/api/families/${fam2.json.data.familyId}/devices`, {
    token: users.stranger.token,
    body: { deviceId }, // 已绑定 admin 家庭
  });
  check('设备已绑定其他家庭 → 409', bindConflict.status === 409, `got ${bindConflict.status}`);

  console.log('== 4. 批量位置上传与幂等 ==');
  const now = Date.now();
  const mkRecords = (n, offset = 0) =>
    Array.from({ length: n }, (_, i) => ({
      eventId: `evt-${RUN}-${i}`,
      latitude: 39.915 + i * 0.0001,
      longitude: 116.405,
      accuracyMeters: 12.5,
      recordedAt: now - offset - i * 60000,
      isCached: i % 2 === 0,
      source: 'gps',
    }));
  const batchId = `batch-${RUN}-1`;
  const up1 = await api('POST', '/api/locations/batch', {
    token: users.member.token,
    body: { deviceId, batchId, records: mkRecords(3) },
  });
  check('member 上传 3 条 → 201 inserted=3', up1.status === 201 && up1.json?.data?.inserted === 3, JSON.stringify(up1));

  const upDupBatch = await api('POST', '/api/locations/batch', {
    token: users.member.token,
    body: { deviceId, batchId, records: mkRecords(3) },
  });
  check(
    '同 batchId 重发 → duplicated=true inserted=0',
    upDupBatch.status === 200 && upDupBatch.json?.data?.duplicated === true && upDupBatch.json.data.inserted === 0,
    JSON.stringify(upDupBatch),
  );

  const upDupEvents = await api('POST', '/api/locations/batch', {
    token: users.member.token,
    body: { deviceId, batchId: `batch-${RUN}-2`, records: mkRecords(3) }, // 同 eventId 不同 batch
  });
  check(
    '同 eventId 不同 batch → inserted=0（唯一键去重）',
    upDupEvents.json?.data?.inserted === 0 && upDupEvents.json?.data?.duplicated === false,
    JSON.stringify(upDupEvents),
  );

  const upViewer = await api('POST', '/api/locations/batch', {
    token: users.viewer.token,
    body: { deviceId, batchId: `batch-${RUN}-v`, records: mkRecords(1) },
  });
  check('viewer 上传 → 403（只读角色）', upViewer.status === 403, `got ${upViewer.status}`);
  const upNoAuth = await api('POST', '/api/locations/batch', {
    body: { deviceId, batchId: `batch-${RUN}-n`, records: mkRecords(1) },
  });
  check('无令牌上传 → 401', upNoAuth.status === 401, `got ${upNoAuth.status}`);
  const upBadCoord = await api('POST', '/api/locations/batch', {
    token: users.member.token,
    body: { deviceId, batchId: `batch-${RUN}-bad`, records: [{ eventId: 'x', latitude: 999, longitude: 0, recordedAt: now }] },
  });
  check('非法纬度 → 400', upBadCoord.status === 400, `got ${upBadCoord.status}`);

  console.log('== 5. 位置分页查询 ==');
  const p1 = await api('GET', `/api/devices/${deviceId}/locations?limit=2`, {
    token: users.viewer.token,
  });
  check(
    'viewer 可读位置（只读角色可读）→ 2 条',
    p1.status === 200 && p1.json?.data?.list?.length === 2 && p1.json.data.nextBefore != null,
    JSON.stringify(p1.json),
  );
  const p2 = await api(
    'GET',
    `/api/devices/${deviceId}/locations?limit=2&before=${p1.json.data.nextBefore}`,
    { token: users.viewer.token },
  );
  const page2Ids = (p2.json?.data?.list ?? []).map((r) => r.event_id);
  check(
    '游标翻页 → 第二页且与首页无重叠',
    p2.status === 200 && page2Ids.length >= 1 && !page2Ids.includes(p1.json.data.list[0].event_id),
    JSON.stringify(p2.json),
  );
  const pStranger = await api('GET', `/api/devices/${deviceId}/locations`, {
    token: users.stranger.token,
  });
  check('非成员读位置 → 403', pStranger.status === 403, `got ${pStranger.status}`);

  console.log('== 6. 设备状态心跳 ==');
  const st = await api('POST', `/api/devices/${deviceId}/status`, {
    token: users.member.token,
    body: { batteryLevel: 76, isCharging: false, recordedAt: now },
  });
  check('member 上报状态 → 201', st.status === 201, `got ${st.status}`);
  const stViewer = await api('POST', `/api/devices/${deviceId}/status`, {
    token: users.viewer.token,
    body: { batteryLevel: 50, isCharging: false },
  });
  check('viewer 上报状态 → 403', stViewer.status === 403, `got ${stViewer.status}`);
  const stBad = await api('POST', `/api/devices/${deviceId}/status`, {
    token: users.member.token,
    body: { batteryLevel: 150 },
  });
  check('电量越界 → 400', stBad.status === 400, `got ${stBad.status}`);
  const stList = await api('GET', `/api/devices/${deviceId}/status?limit=5`, {
    token: users.viewer.token,
  });
  check(
    '读状态历史 → 200 含 received_at>recorded_at 语义字段',
    stList.status === 200 && Array.isArray(stList.json?.data) &&
      stList.json.data.every((r) => typeof r.recorded_at === 'number' && typeof r.received_at === 'number'),
    JSON.stringify(stList.json),
  );
  const devList = await api('GET', `/api/families/${familyId}/devices`, {
    token: users.viewer.token,
  });
  const dev = (devList.json?.data ?? []).find((d) => d.device_id === deviceId);
  check(
    '设备列表含最新电量',
    devList.status === 200 && dev && dev.battery_level === 76 && dev.last_seen_at != null,
    JSON.stringify(devList.json),
  );

  console.log('== 7. 告警查询 ==');
  const al = await api('GET', `/api/families/${familyId}/alerts`, { token: users.viewer.token });
  check('成员读告警 → 200 数组', al.status === 200 && Array.isArray(al.json?.data), JSON.stringify(al));
  const alStranger = await api('GET', `/api/families/${familyId}/alerts`, {
    token: users.stranger.token,
  });
  check('非成员读告警 → 403', alStranger.status === 403, `got ${alStranger.status}`);

  console.log('== 8. 通用错误路径 ==');
  const nf = await api('GET', '/api/no-such-route');
  check('未知路由 → 404 统一结构', nf.status === 404 && nf.json?.code === 404 && nf.json?.data === null, JSON.stringify(nf));
  const malformed = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad json',
  });
  check('坏 JSON → 400', malformed.status === 400, `got ${malformed.status}`);

  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('测试执行异常:', e);
  process.exit(1);
});
