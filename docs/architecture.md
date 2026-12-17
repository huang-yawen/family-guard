# Family Guardian 架构说明

> 版本：阶段一（定位技术验证）  
> 本文随阶段推进持续更新；未实现的部分明确标注「计划中」。

## 1. 总体架构（目标态）

```
┌────────────────────────── 手机端（同一安装包，两种模式） ──────────────────────────┐
│                                                                                  │
│  React Native (TypeScript)                    Kotlin 原生模块                     │
│  ├─ 页面 / 登录 / 家庭管理                     ├─ 定位适配层（LocationProvider）    │
│  ├─ 地图展示 / 历史位置                        ├─ 后台任务（WorkManager，阶段二）    │
│  ├─ 设备状态 / 告警展示                        ├─ 本地数据库（Room，阶段二）         │
│  └─ 网络请求封装                               ├─ 电量 / 网络状态监测               │
│                                               └─ 权限管理 / 系统通知              │
│  规则：依赖 Android 后台能力的定位逻辑一律放在 Kotlin，不放 JS                     │
└──────────────────────────────────────────────────────────────────────────────────┘
                     │  HTTPS（位置批量上传 / 查询，JWT 认证）
                     ▼
┌────────────────────────── 服务端（阶段三） ──────────────────────────────────────┐
│  Node.js + Express + TypeScript（模块化单体，不拆微服务）                          │
│  modules: auth / family / device / location / alert                              │
│  MySQL（位置记录与设备状态分表）  │  WebSocket（仅家人端状态推送，定位端不长连）      │
└──────────────────────────────────────────────────────────────────────────────────┘
```

## 2. 定位适配层（阶段一已实现）

### 2.1 设计

```
LocationProvider（接口）
├─ checkAvailability(): ProviderAvailability   // 权限 / 系统开关 / SDK 集成检测
├─ getLastLocation(cb)                         // 读缓存，零功耗
└─ getCurrentLocation(timeoutMs, cb)           // 单次主动定位，超时熔断

LocationProviderFactory
├─ create(type)            // 统一创建，业务代码禁止直接 new 厂商实现
├─ selectAvailable()       // 按优先级降级选择
└─ availabilitySnapshot()  // 状态展示用可用性快照

LocationResult（sealed class）
├─ Success(lat, lon, accuracy, recordedAt, provider, isCached, elapsed, source)
└─ Failure(reason: FailureReason, detail, elapsed, source)
```

实现：
| 实现 | 状态 | 说明 |
|---|---|---|
| `AndroidLocationProvider` | ✅ 已实现 | 系统 LocationManager，均衡精度，单次请求 + 30s 熔断 |
| `HmsLocationProvider` | ⛔ 占位 | 仅探测 HMS Core 是否安装；**未集成 HMS SDK，不调用任何 HMS API** |
| `GoogleLocationProvider` | ⛔ 占位 | 仅探测 Google Play services 是否安装；**未集成 GMS SDK** |

### 2.2 关键规则

1. **不凭品牌判断能力**：HMS/GMS 可用性一律用 `PackageManager` 实际探测；
2. **不虚构 API**：未集成的 SDK 一律返回 `PROVIDER_NOT_INTEGRATED`；
3. **降级顺序**（阶段一实际生效的是原生，因 HMS/GMS 未集成）：
   `ANDROID → HMS → GOOGLE`，全部不可用时兜底原生并上报具体原因；
4. **低功耗**：默认 `Criteria.ACCURACY_BALANCED`，禁止 GPS 高精度常驻；
   无 WakeLock、无轮询、超时即停、监听器必注销；
5. **缓存新鲜度**：`CachePolicy`（15 分钟 + 精度 ≤500m）判断是否可复用，
   缓存位置永远标记 `isCached=true`，**禁止伪装成新位置**。

### 2.3 坐标系（阶段四接入地图时执行）

- 高德地图使用 GCJ-02；
- 定位 SDK 返回坐标系需逐一确认（GPS 原始为 WGS-84，高德/国内 ROM 可能已转换）；
- **未经转换验证不得直接上图**，转换逻辑封装在地图模块内。

## 3. 后台与数据流（阶段二计划）

```
WorkManager 周期任务（约30分钟，非精确定时）
  → 读缓存新鲜度判断 → 必要时单次定位 → 写 Room（location_records）
  → 满足条件时批量上传（减少网络唤醒）→ 成功打标 / 失败留队列待补传
```

约束：
- Android 周期任务最短 15 分钟，系统可延迟，**不得向用户承诺准点**；
- 禁止：长期 WakeLock、无限重试、双进程拉活、绕过后台限制；
- 三个时间必须区分：最后有效定位时间 / 最后心跳时间 / 最后服务器接收时间。

## 4. 权限与隐私

- 定位设备使用者知情同意：支持暂停共享、解绑、删除历史位置（阶段四/五）；
- 所有后端权限校验在服务端进行，客户端隐藏按钮不作数（阶段三）；
- 密码安全哈希存储；客户端不硬编码任何服务端密钥。

## 5. 消息推送（阶段五计划）

独立推送适配层，先做 App 内告警 + 状态刷新，再接 HMS Push / FCM。
推送不可用不得影响定位、上传、查询核心功能。
