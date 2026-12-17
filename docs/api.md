# Family Guardian 后端 API 文档（阶段三）

- 基础路径：`http://<host>:8080/api`
- 认证：除 `POST /auth/register`、`POST /auth/login`、`GET /health` 外，均需请求头 `Authorization: Bearer <token>`
- 统一响应结构：
  - 成功：`{ "code": 0, "message": "ok", "data": ... }`
  - 失败：`{ "code": <HTTP状态码>, "message": "<原因>", "data": null }`
- 时间字段：一律为**毫秒时间戳**（BIGINT）。
  - `recordedAt` / `recorded_at`：客户端采集时间
  - `receivedAt` / `received_at`：服务端接收时间（两者严格分开，不混用）

## 角色模型（服务端强制校验，不依赖前端）

| 角色 | 家庭信息/成员列表 | 位置/状态/告警读取 | 成员管理 | 设备绑定 | 位置/状态上报 |
|---|---|---|---|---|---|
| `admin` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `member` | ✅ | ✅ | ❌ 403 | ✅ | ✅ |
| `viewer`（只读） | ✅ | ✅ | ❌ 403 | ❌ 403 | ❌ 403 |
| 非成员 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 |

## 接口一览

### 健康检查

#### `GET /health`（无需认证）
```json
{ "code": 0, "message": "ok", "data": { "uptimeSec": 12 } }
```

### 认证 `/auth`

#### `POST /auth/register`
请求：`{ "username": "2-64位字母/数字/下划线或中文", "password": "至少8位", "displayName": "可选" }`
- 201：`data: { userId, token }`
- 409 用户已存在；400 参数非法

#### `POST /auth/login`
请求：`{ "username", "password" }` → 200：`data: { userId, token }`
- 401 用户名或密码错误

#### `GET /auth/me`
```json
{ "code": 0, "message": "ok",
  "data": { "id": 1, "username": "alice",
            "families": [ { "id": 3, "name": "我家", "role": "admin" } ] } }
```

### 家庭与成员 `/families`

#### `POST /families`（任何已登录用户）
请求：`{ "name": "1-64字" }` → 201：`data: { familyId, name, role: "admin" }`（创建者自动成为 admin）

#### `GET /families/:familyId`（成员可见）
```json
{ "data": { "id": 3, "name": "我家", "created_by": 1, "myRole": "viewer",
            "members": [ { "id": 1, "username": "alice", "display_name": "alice", "role": "admin" } ] } }
```

#### `POST /families/:familyId/members`（仅 admin）
请求：`{ "username": "已有用户", "role": "admin|member|viewer" }` → 201
- 404 用户不存在；409 已是成员；400 非法角色

#### `DELETE /families/:familyId/members/:userId`（仅 admin）
- 200 成功；409 不能移除最后一名管理员

### 设备 `/families/:familyId/devices`、`/devices/:deviceId`

#### `POST /families/:familyId/devices`（admin/member）
请求：`{ "deviceId": "客户端稳定标识 1-64字", "name": "可选" }`
- 201 首次绑定；200 `alreadyBound:true`（同家庭重复绑定幂等）
- 409 已绑定其他家庭；403 viewer/非成员

#### `GET /families/:familyId/devices`（成员可见）
返回家庭设备列表 + 每台设备**最新一条**状态：
```json
{ "data": [ { "id": 1, "device_id": "dev-abc", "name": "奶奶的手机",
              "last_seen_at": 1797500000000,
              "battery_level": 76, "is_charging": 0, "status_recorded_at": 1797500000000 } ] }
```

#### `POST /devices/:deviceId/status`（admin/member；viewer 403）
请求：`{ "batteryLevel": 0-100, "isCharging": bool, "recordedAt": 可选毫秒 }` → 201

#### `GET /devices/:deviceId/status?limit=20`（成员可见）
返回按时间倒序的状态数组，含 `recorded_at`（采集）与 `received_at`（接收）。

### 位置 `/locations/batch`、`/devices/:deviceId/locations`

#### `POST /locations/batch`（admin/member；viewer 403；无令牌 401）
请求：
```json
{ "deviceId": "dev-abc",
  "batchId": "批次UUID",
  "records": [
    { "eventId": "记录UUID", "latitude": 39.915, "longitude": 116.405,
      "accuracyMeters": 12.5, "recordedAt": 1797500000000,
      "isCached": false, "source": "gps" } ] }
```
- 幂等（双保险）：
  1. 同 `batchId` 重发 → 200 `{ duplicated: true, inserted: 0 }`（整批跳过）
  2. 同 `eventId` 不同 batch → `inserted` 只计真实入库数（唯一键去重）
- 201：`{ duplicated: false, inserted: 3, received: 3 }`
- 单批 ≤500 条；非法坐标 400；设备未绑定 409

#### `GET /devices/:deviceId/locations?before=<recordedAt>&limit=50`（家庭成员可见）
游标分页（按 `recorded_at` 倒序）：
```json
{ "data": { "list": [ { "event_id", "latitude", "longitude", "accuracy_meters",
                         "recorded_at", "received_at", "is_cached", "source" } ],
            "nextBefore": 1797499915017 } }
```
- `nextBefore` 非 null 时作为下一页 `before` 参数；null 表示没有更多数据
- `limit` 上限 200

### 告警 `/families/:familyId/alerts`

#### `GET /families/:familyId/alerts?limit=50`（成员可见）
```json
{ "data": [ { "id": 1, "device_id": 1, "type": "low_battery",
              "message": "...", "created_at": 1797500000000, "resolved_at": null } ] }
```
> 阶段三仅提供落库与查询；告警生成策略在阶段五实现。

## 错误码约定

| 状态码 | 含义 |
|---|---|
| 400 | 参数校验失败 / JSON 解析失败 |
| 401 | 未认证、令牌无效或过期 |
| 403 | 角色权限不足（服务端强制） |
| 404 | 资源不存在 / 路由不存在 |
| 409 | 冲突（用户名占用、设备已绑定、批次重复等） |
| 500 | 服务器内部错误（不向客户端泄露堆栈） |

## 测试

```powershell
cd E:\CodeSet\FamilyGuard\server
npm run dev              # 启动（需 MySQL 运行 + .env 配置）
node tests/api.test.mjs  # 39 项集成测试
```
