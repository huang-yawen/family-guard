# Family Guardian（家庭守护）

面向家庭成员的位置守护应用：被监护人的手机作为定位设备（守护模式），家人手机查看位置、电量与状态（查看模式）。

**核心设计目标：低功耗、低发热、低资源占用、稳定运行。** 不追求实时追踪，允许位置更新延迟。

> 当前进度：**阶段四（React Native App）已完成（2026-12-18，模拟器端到端跑通 + 构建成功）**，下一阶段：阶段五 完善与优化。

---

## 项目结构

```
family-guardian/
├── mobile/                  # 手机端（阶段一/二 原生工程 + 阶段四 React Native）
│   ├── android/             # Android Gradle 工程（阶段一/二）
│       ├── app/src/main/java/com/familyguardian/app/
│       │   ├── MainActivity.kt              # UI（阶段一验证 + 阶段二状态/触发）
│       │   ├── location/                    # 定位适配层（可替换 Provider 架构）
│       │   │   ├── LocationProvider.kt      # 统一接口 + 缓存新鲜度策略
│       │   │   ├── LocationResult.kt        # 统一结果/错误模型
│       │   │   ├── LocationProviderFactory.kt  # 工厂 + 降级选择
│       │   │   ├── AndroidLocationProvider.kt  # 原生 LocationManager（阶段一基线）
│       │   │   ├── HmsLocationProvider.kt      # HMS 占位（仅能力探测，未集成 SDK）
│       │   │   └── GoogleLocationProvider.kt   # GMS 占位（仅能力探测，未集成 SDK）
│       │   ├── background/                  # 阶段二：WorkManager 后台任务
│       │   │   ├── WorkScheduler.kt         # 统一调度（唯一任务/网络约束/指数退避）
│       │   │   ├── LocationCheckWorker.kt   # 周期位置检查（缓存优先，单次定位 30s 熔断）
│       │   │   ├── UploadWorker.kt          # 待上传队列批量上传
│       │   │   ├── HeartbeatWorker.kt       # 心跳（电量/充电状态）
│       │   │   ├── BatteryMonitor.kt        # 电量监测
│       │   │   ├── TaskLogger.kt            # 后台任务日志（写 Room）
│       │   │   ├── DeviceIdentity.kt        # 设备标识（本地生成，无硬编码密钥）
│       │   │   └── BootReceiver.kt          # 开机重新调度任务
│       │   ├── data/                        # 阶段二：Room 数据库
│       │   │   ├── GuardianDatabase.kt      # DB 定义（location_records / device_status / task_logs）
│       │   │   ├── LocationDao.kt           # 含 insertIfNewer 原子去重插入
│       │   │   └── entities/ + dao/         # 实体与 DAO
│       │   └── upload/                      # 阶段二：上传客户端
│       │       ├── HttpLocationUploader.kt  # 批量上传（event_id 幂等）
│       │       ├── UploadConfig.kt          # URL 配置（debug 才有测试地址）
│       │       └── LocationUploader.kt      # 接口抽象
│       └── ...                             # Gradle 构建文件
│   └── FamilyGuardMobile/   # 阶段四：React Native App（RN 0.89.1 + TS strict）
│       ├── App.tsx · src/    # 入口/导航/会话/api 客户端/五个界面/原生桥接封装
│       └── android/app/src/main/java/com/familyguardmobile/
│           ├── nativebridge/ # GuardianNativeModule（设备/定位/电量/存储/守护调度）
│           ├── guard/        # GuardScheduler + GuardWorker（WorkManager 周期守护）
│           └── location/     # 阶段一定位适配层复制（能力探测，不伪造 SDK）
├── server/                  # 后端（阶段三）：Express + TypeScript + MySQL + JWT
│   ├── src/
│   │   ├── index.ts         # 入口（路由挂载、统一错误处理、fail-fast 启动）
│   │   ├── config.ts        # 环境变量集中管理（零硬编码密钥）
│   │   ├── db.ts            # mysql2 连接池（全参数化查询）
│   │   ├── http.ts          # 统一响应 {code,message,data} + HttpError
│   │   ├── middleware/auth.ts  # JWT 鉴权 + 家庭角色守卫（服务端强制）
│   │   └── routes/          # auth / families / devices / locations
│   ├── tests/api.test.mjs   # 39 项集成测试
│   ├── sql/schema.sql       # 建表脚本（8 张表）
│   └── .env.example         # 环境变量模板（.env 不入库）
├── tools/
│   └── test_upload_server.py  # 阶段二测试用上传服务（仅测试，非生产后端）
├── docs/                    # 项目文档
│   ├── architecture.md      # 架构说明
│   ├── development-plan.md  # 分阶段开发计划与验收标准
│   ├── api.md               # 后端 API 文档（阶段三）
│   ├── database.md          # 数据库设计文档（阶段三）
│   └── screenshots/         # 阶段一/二界面截图
└── README.md
```

---

## 阶段一：构建与运行

### 环境要求（本项目在以下环境实测）

| 组件 | 版本/路径 |
|---|---|
| JDK | 25（`JAVA_HOME=D:\JDK`） |
| Gradle | 9.9.4（Wrapper 自动下载，镜像地址见 `gradle-wrapper.properties`） |
| Android SDK | `C:\Users\lenovo\AppData\Local\Android\Sdk`（Platform 36.1、Build-tools 36.1/37.0） |
| AGP | 9.5.3 |
| Kotlin | 2.4.21 |
| compileSdk / targetSdk | 36 |
| minSdk | 24（Android 7.0） |

> 若系统环境变量 `GRADLE_USER_HOME` 的值包含多余双引号，会导致 Gradle 启动报
> `IOException: 文件名、目录名或卷标语法不正确`。需将其修正为合法路径，例如
> `D:\devcache\gradle`（本机已发现该问题，会话内已修正，系统级环境变量请自行确认）。

### 构建

```powershell
cd E:\CodeSet\FamilyGuard\mobile\android
.\gradlew.bat assembleDebug
```

产物：`app/build/outputs/apk/debug/app-debug.apk`

> 依赖仓库已配置阿里云镜像（google/central）+ 官方源回退；Gradle Wrapper
> 分发包使用腾讯镜像并带官方 SHA256 校验。

### 运行（模拟器）

本机已有 Android SDK Emulator 与系统镜像（android-37.0 google_apis x86_64）：

```powershell
# 启动模拟器（列出可用 AVD 后选择）
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -list-avds
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd <AVD名称> &
# 安装并启动
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" shell am start -n com.familyguardian.app/.MainActivity
```

### 运行（真机）

1. 手机开启「开发者选项 → USB 调试」；
2. `adb devices` 确认设备已连接；
3. `adb install -r app-debug.apk`。

### 手动测试步骤与预期结果

| # | 操作 | 预期结果 |
|---|---|---|
| 1 | 启动 App | 显示状态区、三个按钮、结果区、日志区 |
| 2 | 点击「申请定位权限」 | 弹出系统权限对话框；允许后状态变为「已授权」 |
| 3 | 拒绝权限后点「读取缓存位置」 | Toast 提示先申请权限，日志记录「操作被拦截」 |
| 4 | 授予权限后点「读取缓存位置」（全新安装通常无缓存） | 失败：`NO_CACHED_LOCATION（暂无缓存位置）`，界面明确展示失败原因 |
| 5 | 在系统设置关闭定位后点「读取缓存位置」 | 失败：`LOCATION_DISABLED`，状态区显示「定位服务：已关闭」 |
| 6 | 开启定位、点「获取一次新位置」 | 成功：显示经纬度、精度、定位时间、位置年龄、来源（gps/network）、耗时；或超时 `TIMEOUT`（30s 熔断，不重试） |
| 7 | 模拟器注入位置：`adb emu geo fix 116.397 39.909` 后再点两个按钮 | 读取到缓存/新位置，经纬度与注入值一致 |
| 8 | 观察状态区 | 三个 Provider（ANDROID/HMS/GOOGLE）均列出可用性；HMS/GMS 显示「不可用（未集成）」为预期行为 |

验证方式区分：
- **模拟器验证**：可完成权限、缓存读取、单次定位、失败路径的全部验证；
- **真机验证**（必须补做）：真实 GPS 精度、华为机型兼容、后台限制、功耗数据。

### 阶段一验收清单（2026-12-17 模拟器实测）

- [x] Android 项目能够成功构建（`assembleDebug` → **BUILD SUCCESSFUL**）
- [x] 能够申请必要的定位权限（真实系统弹窗 fine + coarse，授予成功）
- [x] 能够读取系统缓存位置（有缓存时 `cached=true` 耗时 27ms；无缓存如实报 `NO_CACHED_LOCATION`）
- [x] 能够尝试获取一次新位置（注入坐标 116.397/39.909 → gps 通道，精度 5.0m，耗时 3.9~4.4s）
- [x] 能够展示定位结果和精度（经纬度/精度/定位时间/位置年龄/来源/缓存标记/耗时，截图见 `docs/screenshots/phase1-demo.png`）
- [x] 能够正确处理权限拒绝和定位失败（未授权点读取 → 拦截+Toast；关定位 → `LOCATION_DISABLED`；无缓存 → `NO_CACHED_LOCATION`）
- [x] 不存在高频后台定位（无后台服务、无 WakeLock、无轮询，单次请求 30s 熔断）
- [x] 代码结构允许后续增加 HMS 和 GMS Provider（统一接口 + 工厂 + 占位实现，状态区真实展示探测结果）

### 阶段一实测记录（模拟器 Medium_Phone / android-37.0 / API 37）

| 测试 | 操作 | 结果 |
|---|---|---|
| 1 权限拒绝 | 未授权点「读取缓存位置」 | ✅ 拦截 + Toast，日志「操作被拦截」 |
| 2 权限申请 | 点「申请定位权限」→ 系统弹窗 → While using the app | ✅ 状态变「已授权」，日志「已授予」 |
| 3 无缓存读取 | 授权后直接读缓存 | ✅ `NO_CACHED_LOCATION`，耗时 35ms |
| 4 主动定位 | `adb emu geo fix 116.397 39.909` 后点「获取一次新位置」 | ✅ lat=39.908998 lon=116.397000 acc=5.0m provider=gps cached=false elapsed≈3.9~4.4s |
| 5 缓存读取 | 定位成功后点「读取缓存位置」 | ✅ 同坐标 `cached=true` 耗时 27ms |
| 6 定位关闭 | `cmd location set-location-enabled false` 后读缓存 | ✅ `LOCATION_DISABLED`（0ms 快速失败） |
| 7 定位恢复 | 重新开启后读缓存 | ✅ 如实返回「无缓存」（系统已清缓存，不伪装新位置） |
| 8 Provider 探测 | 状态区展示三个 Provider | ✅ ANDROID=可用；HMS=无 HMS Core；GOOGLE=GMS 存在但 SDK 未集成 |

> 测试中发现并处理：关闭定位时 GMS 弹出 `LocationOffWarningActivity` 遮挡界面（模拟器行为，按 BACK 关闭即可，已在测试流程中处理）。
> 截图存档：`docs/screenshots/phase1-demo.png`

---

## 阶段二：后台任务与本地存储 ✅ 已完成（2026-12-17 模拟器实测）

### 依赖与版本

| 组件 | 版本 |
|---|---|
| WorkManager | 2.12.0 |
| Room（runtime/ktx） | 2.8.5 |
| KSP | 2.3.16 |
| Kotlin | 内置（AGP 9.5.3） |

构建：`.\gradlew.bat assembleDebug` → **BUILD SUCCESSFUL**，已安装至模拟器并运行。

### 功能清单

1. **周期位置检查**（约 30 分钟，WorkManager 周期任务，明确非精确定时）：
   缓存新鲜（15 分钟内且精度 ≤500m）→ 零功耗复用；过期 → 单次主动定位（30s 熔断、不重试）；
2. **Room 本地存储**：`location_records` / `device_status` / `task_logs`，`insertIfNewer` 原子 SQL 去重；
3. **上传队列**：仅 `PENDING` 记录批量上传，`event_id` 幂等；网络约束 + 30s 起指数退避，无无限重试；
4. **心跳与电量**：电量、充电状态、设备标识（本地生成 UUID，无硬编码密钥）；
5. **任务日志**：每个任务 start/success/failed 写 Room，可事后取证；
6. **开机重调度**（BootReceiver）、进程被杀后任务持久（JobScheduler 层面）；
7. **并发防护**：进程级 `Mutex`（tryLock 失败即跳过本轮），避免重复定位/重复上传。

### 测试结果（模拟器 android-37.0 / API 37，全部通过）

| # | 测试 | 结果与证据 |
|---|---|---|
| A | 心跳 + 电量监测 | ✅ `heartbeat success 电量=100% 充电中=false` |
| B | 网络 VALIDATED 时位置检查 | ✅ 周期任务按 ~30min 执行，写入 Room |
| C | 批量上传成功 | ✅ 服务端收到 `event_ids=[...]`，记录标记 UPLOADED |
| D | 服务端不可达 | ✅ `SocketTimeoutException 10000ms` → Retryable + 指数退避 41s→70s→130s |
| E | 飞行模式排队 → 网络恢复自动补传 | ✅ 断网期间记录保持 PENDING，恢复后自动上传 |
| F | **锁屏期间执行任务** | ✅ 11:37:25 点击上传 → `[upload] start` 11:37:26 → SLEEP → `mWakefulness=Asleep` 于 11:37:30/36/37 三次确认 → 11:37:36.363 `failed: SocketTimeout…10000ms` 任务完成全程锁屏 |
| G | **进程被杀 + 数据完整性** | ✅ 11:47:23 `am kill` 后 `pidof` 为空；kill 前后 JobScheduler 作业一致（52 Heartbeat / 54 Upload / 60 LocationCheck / 61 Upload）；11:48 重启后新 pid 10387，DB 记录与 task_logs 无丢失 |
| H | 周期任务 + 重试链取证 | ✅ task_logs 完整记录 57→62 连续退避失败，服务端重启后 63 号 `upload success 上传成功 5 条，剩余待上传 0 条`（11:54:05） |
| I | 并发竞态修复复验 | ✅ Mutex + insertIfNewer 后重复执行不再产生重复行 |

- UI 截图：`docs/screenshots/phase2-ui.png`
- 测试上传服务：`tools/test_upload_server.py`（仅测试用途，端口 8080；正式后端见阶段三）

### 阶段二遗留问题（诚实声明）

- **未在真实华为手机上验证**：EMUI/HarmonyOS 后台限制、进程回收策略、HMS Location Kit 实际可用性；
- 周期任务实际间隔受系统 Doze/配额影响（实测出现过延迟执行），UI 文案已明确「非精确定时」；
- 模拟器存在 qemu 时钟漂移（`recorded_at` 与真实墙钟偏差），属环境问题，代码时间戳取自 `System.currentTimeMillis()` 正常；
- 模拟器网络 VALIDATED 约 1 分钟周期性抖动，上传任务会短暂推迟（约束满足后自动执行），真机待观察；
- 上传接口 URL 仅 debug 构建指向 `http://10.0.2.2:8080`，release 构建为空字符串（由阶段三配置）。

---

## 阶段三：后端服务 ✅ 已完成（2026-12-17）

### 技术栈与结构

Node.js **v25.9** + Express **5.1** + TypeScript **5.9**（strict）+ MySQL **9.4** + JWT（jsonwebtoken）+ bcryptjs + mysql2 连接池。

```
server/
├── src/index.ts · config.ts · db.ts · http.ts
├── src/middleware/auth.ts     # JWT 鉴权 + 家庭角色守卫（admin/member/viewer 服务端强制）
├── src/routes/                # auth · families · devices · locations
├── tests/api.test.mjs         # 39 项集成测试
└── sql/schema.sql             # 8 张表
```

### 功能清单

1. **用户认证**：注册/登录（bcrypt 存哈希）、JWT（7 天）、`/auth/me`；
2. **家庭与三角色**：创建家庭（创建者=admin）、成员管理（仅 admin）、**只读 viewer 一切写操作服务端 403**；
3. **设备绑定**：deviceId 幂等绑定、跨家庭冲突 409；
4. **位置批量上传**：**双层幂等**（batchId 整批去重 + eventId 唯一索引单条去重）；
5. **位置游标分页**：`before`/`limit`，按 recorded_at 倒序；
6. **设备状态心跳**：电量/充电上报与历史查询；设备列表含最新状态；
7. **告警**：落库 + 按家庭查询（生成策略阶段五实现）；
8. **统一响应结构与全局错误处理**，全 SQL 参数化，密钥全在 `.env`（gitignore）。

### 测试结果（`node tests/api.test.mjs`）

**39 项全部通过**，覆盖：注册/登录/伪令牌 401、角色矩阵（viewer/member/非成员的 403）、设备绑定冲突、
**batchId 幂等 → duplicated、eventId 幂等 → inserted=0**、分页翻页无重叠、状态上报越界 400、
未知路由 404 统一结构、坏 JSON 400。

- `npm run typecheck` ✅、`npm run build` ✅、生产 `node dist/index.js` 启动 + health ✅
- 文档：`docs/api.md`、`docs/database.md`

### 阶段三遗留问题
- 未做压力/并发测试与慢查询优化（数据量小时无感）；
- 告警仅提供存储与查询，**生成规则（低电量/失联/围栏）在阶段五**；
- HTTPS、限流、refresh token 未实现（开发环境明文 HTTP + 单 token）；
- Android 端仍指向测试服务 `tools/test_upload_server.py`，**真实接入（改 URL + 登录取 token）在阶段四 RN 接入时统一切换**。

---

## 阶段四：React Native App ✅ 已完成（2026-12-18）

### 技术栈与结构

React Native **0.89.1** + React **19.3** + TypeScript（strict）+ Hermes + new architecture；
Android 侧 Gradle **9.4.1** / AGP **9** / Kotlin **2.3.21** / compileSdk **37** / WorkManager **2.12.0**。

```
mobile/FamilyGuardMobile/
├── App.tsx                    # 入口：极简栈导航 + 冷启动会话恢复
├── src/
│   ├── config.ts              # API 基址（__DEV__ → 10.0.2.2:8080）
│   ├── api/types.ts · client.ts  # 类型 + 统一请求封装（Bearer、{code,message,data}）
│   ├── session.ts             # 登录会话（token 经原生模块存 SharedPreferences）
│   ├── nav.ts                 # 手写极简导航（不引 react-navigation）
│   ├── components/            # ui.tsx 基础控件 · MapPlaceholder 地图占位
│   ├── native/GuardianNative.ts  # 原生桥接 TS 封装（未链接时降级不崩）
│   └── screens/               # Auth · Home · Family · View · Guard
└── android/app/src/main/java/com/familyguardmobile/
    ├── nativebridge/          # GuardianNativeModule（设备/定位/电量/存储/守护）
    │   ├── GuardianNativeModule.kt · GuardianPackage.kt
    │   ├── LocationHelper.kt  # 缓存优先单次定位（15min/≤500m 复用，30s 熔断）
    │   └── DeviceIdentity.kt  # 本地设备标识（无硬编码密钥）
    ├── guard/                 # GuardScheduler（唯一周期任务 fg_guard）+ GuardWorker
    └── location/              # 阶段一定位适配层复制（改包名，能力探测不伪造）
```

### 功能清单

1. **登录/注册**：调用阶段三后端，token 持久化，冷启动 `/auth/me` 恢复会话；
2. **家庭管理**：创建家庭、成员增删与三角色展示（写操作由服务端强制校验）；
3. **守护模式**：绑定本机设备 → 缓存优先定位 → 单条上传（`event_id` 幂等）→ 启动/停止周期守护；
4. **查看模式**：设备选择、最新位置（地图占位）、电量状态、位置历史、告警列表；
5. **周期守护**：WorkManager 唯一任务 `fg_guard`（15 分钟下限、网络约束、指数退避 30s 起、UPDATE 策略）；
6. **原生桥接**：经典 NativeModule 在 RN 0.89 bridgeless 下实测可用（无需 TurboModule 迁移）。

### 测试结果（模拟器 Medium_Phone / android-37.0）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | ✅ 0 错误 |
| `gradlew assembleDebug` | ✅ BUILD SUCCESSFUL（9m20s / 93 tasks） |
| 注册 → 登录 → 会话恢复 | ✅ 截图 phase4-05 |
| 创建家庭（创建者=admin） | ✅ `rn_family_1`，截图 phase4-06 |
| 绑定设备 + 电量读取 | ✅ `local-437a594611e0fc66` / 100%，截图 phase4-07 |
| 定位：首次主动 / 再次缓存 | ✅ 39.939998,116.430000 ±5m；第二次标注"缓存"（零功耗复用），截图 phase4-09/10 |
| 上传入库 | ✅ `event_id` 唯一、`recorded_at`≠`received_at`、`is_cached=1`（直接查库核验） |
| 查看模式回显 | ✅ 9 条历史 + 地图占位 + 状态卡，截图 phase4-26 |
| 周期守护调度 + Worker 实跑 | ✅ "1 个已调度 · 上次 位置上传成功；状态已上报"，logcat `GuardWorker` 取证 |

### 阶段四遗留问题
- **高德地图 Key 未申请** → `MapPlaceholder` 诚实占位（不伪造 Key），接入时补 GCJ-02 纠偏并单测；
- 后台定位权限未声明（与阶段一/二一致，仅前台定位），真机需按产品决策补齐；
- debug APK 985MB（全 ABI + 符号），发布前需 ABI 拆分与混淆；
- RN 端守护 Worker **有意不用 Room**（避免 RN 引入 KSP/Schema）：单轮失败靠下一周期自然重试，仍无无限快速重试；
- 未在真实华为手机上验证（EMUI 后台限制、HMS Location Kit）。

---

## 待真机验证事项（模拟器无法替代）

1. **真实 GPS 精度与首次定位耗时**（模拟器位置为注入的虚拟坐标）；
2. **华为 EMUI / HarmonyOS** 机型：
   - `getLastKnownLocation` 缓存保留策略与后台清理行为；
   - 后台定位限制（对阶段二 WorkManager 的影响）；
   - 是否预装 HMS Core、HMS Location Kit 实际可用性；
3. **5000mAh 手机每日额外耗电 ≤2%** 的目标需 72 小时实测（阶段五），目前**未测量、未达成声明**；
4. Google Play services 存在性与 Fused Location 在国内机型上的可用性；
5. minSdk 24 老设备上的 `requestSingleUpdate` 兼容路径。

## 尚未实现（按计划推进）

- 高德地图真实接入（Key 申请后）—— 阶段四占位已就绪
- 低电量/失联告警、电子围栏、HMS/GMS SDK 真实集成、推送、功耗实测 —— **阶段五（进行中）**
