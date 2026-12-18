# 开发计划（分阶段）

> 原则：按阶段推进，每阶段完成后执行构建/测试、修复自身错误、更新文档，再进入下一阶段。

## 阶段一：项目基础设施与定位技术验证 ✅ 已完成（2026-12-17）

| 任务 | 状态 |
|---|---|
| 检查工作区（`E:\CodeSet\FamilyGuard`，初始为空） | ✅ |
| 初始化项目结构 + Gradle 工程（AGP 9.5.3 / Kotlin 内置 / Gradle 9.9.4） | ✅ |
| 最小 Kotlin 定位 Demo（单 Activity 验证页） | ✅ |
| Android 原生 LocationManager 实现（缓存读取 + 单次主动定位） | ✅ |
| 定位权限申请与定位服务检查（fine/coarse + 系统开关 + Provider 可用性） | ✅ |
| 记录精度、耗时、来源、失败原因（界面 + Logcat） | ✅ |
| 预留 HMS / GMS 适配接口（占位实现，仅能力探测，不调用未集成 SDK） | ✅ |
| 构建成功 + 模拟器运行测试（8 项测试全部通过） | ✅ |
| 测试说明与运行文档（README） | ✅ |

**验收标准**：见 README「阶段一验收清单」（已全部勾选，实测记录见 README）。

### 阶段一遗留问题
- 未在真实华为手机上验证（缓存策略、后台限制、HMS 实际可用性）；
- 30 秒超时熔断路径未在模拟器强制触发（代码路径存在，需弱信号环境验证）；
- 系统环境变量 `GRADLE_USER_HOME` 含多余双引号，仅会话内修正，需用户确认系统级配置。

## 阶段二：后台任务与本地存储 ✅ 已完成（2026-12-17）

| 任务 | 状态 |
|---|---|
| WorkManager 周期位置检查（约 30 分钟，明确非精确定时） | ✅ |
| Room 本地位置数据库 + 待上传队列（insertIfNewer 原子去重） | ✅ |
| 网络恢复补传（网络约束 + 指数退避）；电量监测；后台任务日志 | ✅ |
| 测试锁屏、切后台、进程被回收后的行为 | ✅ 测试 F（锁屏执行）+ 测试 G（am kill 后任务持久、数据完整）通过 |
| 真机测试（重点：华为机型后台限制） | ⏸ 未做——列入阶段三/五真机验证清单 |

**验收标准**：见 README「阶段二测试结果」（A–I 全部通过，截图 `docs/screenshots/phase2-ui.png`）。

### 阶段二遗留问题
- 未在真实华为手机上验证（EMUI/HarmonyOS 后台限制、进程回收、HMS Location Kit）；
- 周期任务实际间隔受 Doze/配额影响会延迟（系统设计使然，UI 已如实标注非精确定时）；
- 模拟器 qemu 时钟漂移导致 `recorded_at` 与墙钟偏差（环境故障，非代码问题）；
- 上传 URL 仅 debug 构建指向测试地址，release 为空——阶段三由后端配置补齐。

## 阶段三：后端服务 ✅ 已完成（2026-12-17）

| 任务 | 状态 |
|---|---|
| Node.js + Express + TypeScript + MySQL + JWT | ✅ Express 5.1 / TS 5.9 strict / MySQL 9.4 |
| 用户认证、家庭与成员管理（管理员/普通/只读三种角色，服务端校验） | ✅ 角色矩阵测试通过（viewer 一切写操作 403） |
| 设备绑定、位置批量上传与分页查询、设备状态、告警 | ✅ 游标分页 + 心跳历史 + 告警查询 |
| 幂等批次 ID 防重复 | ✅ batchId 主键 + eventId 唯一索引双层幂等，测试验证 |
| 统一响应结构与错误处理 | ✅ {code,message,data} + 全局错误处理器 |
| 输出 `docs/api.md`、`docs/database.md` | ✅ |

**验收标准**：`node tests/api.test.mjs` → **39 项全部通过**；`npm run typecheck`/`build` 通过；生产 `node dist/index.js` 可启动。

### 阶段三遗留问题
- 未做压力/并发测试与慢查询优化；
- 告警仅存储+查询，生成规则在阶段五；HTTPS/限流/refresh token 未做（开发环境）；
- Android 端仍指向阶段二测试服务，真实接入在阶段四统一切换。

## 阶段四：React Native App ✅ 已完成（2026-12-18）

| 任务 | 状态 |
|---|---|
| RN 0.89.1 + TypeScript 初始化（模板 Gradle 9.4.1 / AGP 9 / Kotlin 2.3.21 / compileSdk 37 / Hermes / newArch） | ✅ `assembleDebug` BUILD SUCCESSFUL（9m20s，93 tasks） |
| 接入现有 Kotlin 定位模块（复用阶段一定位适配层 + 缓存策略） | ✅ `location/` 6 文件复制改包名 `com.familyguardmobile.location` |
| 登录注册、家庭管理（三角色）、守护模式、查看模式 | ✅ 模拟器端到端跑通（注册→建家庭→绑定→定位→上传→查看） |
| 原生桥接（设备标识/定位/电量/键值存储/守护调度） | ✅ `GuardianNativeModule`（经典 NativeModule，RN 0.89 bridgeless 实测可用） |
| 周期守护（WorkManager，无 Room 轻量 Worker） | ✅ 调度成功 + GuardWorker 实跑一轮（定位→上传→状态上报） |
| 高德地图展示 | ⏸ **占位组件**——API Key 未申请，按规则不伪造 Key（见遗留问题） |
| 设备状态、告警展示 | ✅ 状态/历史/告警 UI 已接后端（告警生成规则在阶段五） |

**验收标准**：`npx tsc --noEmit` 通过；`assembleDebug` 构建成功；模拟器实测——注册登录、创建家庭、绑定设备、缓存优先定位（首次"主动定位"、15 分钟内再次"缓存"）、上传入库（`event_id` 幂等、`recorded_at`/`received_at` 分离）、查看模式回显 9 条历史、守护任务"1 个已调度 · 上次 位置上传成功"。

### 阶段四遗留问题
- **高德地图 Key 未申请**：MapPlaceholder 诚实占位，接入时申请 Key → 引入地图 SDK → WGS-84→GCJ-02 纠偏（纠偏算法届时实现并单测）；
- 未在真实华为手机上验证（EMUI 后台限制、HMS Location Kit 实际能力）；
- 后台定位权限（`ACCESS_BACKGROUND_LOCATION`）未声明——与阶段一/二一致，仅前台定位，真机需按产品决策补齐；
- RN 工程 debug APK 达 985MB（含全 ABI + 符号），发布前需按 ABI 拆分与混淆；
- RN 端守护 Worker 无 Room 阶段队列（**有意为之的偏差**，避免 RN 工程引入 KSP/Schema）：单轮失败只记录状态，靠下一周期（约 30 分钟）自然重试，仍无无限快速重试；文档已在 `GuardWorker.kt` 注释中说明；
- `am force-stop`/`pm clear` 在模拟器卡死的环境问题依旧，测试用 `am kill`。

## 阶段五：完善与优化（进行中）

- 低电量提醒、长时间失联提醒、电子围栏、位置变化过滤；
- HMS/GMS 真实集成与多厂商兼容；HMS Push / FCM 推送；
- 72 小时功耗实测（5000mAh 额外耗电 ≤2% 工程目标，必须实测，不得宣称）；
- 安全与隐私检查；
- 高德地图真实接入（Key 申请后）与坐标系纠偏验证。

---

## 环境风险与决策记录

| 日期 | 决策/发现 |
|---|---|
| 2026-12-17 | 本机 JDK 25 → 必须 Gradle 9.x（Gradle 8 不支持 Java 25），选 Gradle 9.9.4 + AGP 9.5.3 |
| 2026-12-17 | services.gradle.org 下载仅 ~15KB/s → Wrapper/依赖改用腾讯/阿里云镜像（SHA256 官方校验） |
| 2026-12-17 | 系统环境变量 `GRADLE_USER_HOME` 值含多余双引号导致 Gradle 启动失败（会话内已修正） |
| 2026-12-17 | SDK 仅安装 Platform 36.1，无 cmdline-tools → 保持 compileSdk 36，由 AGP 解析 |
| 2026-12-17 | 阶段一不引入任何第三方依赖（无 appcompat），最小化构建风险 |
| 2026-12-17 | AGP 9 内置 Kotlin：不能再应用 `org.jetbrains.kotlin.android` 插件（构建报错后按官方指引移除） |
| 2026-12-17 | SDK Platform 36 缺失，AGP 构建时自动下载安装（licenses 已接受） |
| 2026-12-17 | `LocationManager` 无 `ACCURACY_BALANCED`、`Location` 无 `isValid`、`getCurrentLocation` 需 Executor 参数——以编译器实际签名为准修正 |
| 2026-12-17 | 模拟器关闭定位时 GMS 弹 `LocationOffWarningActivity` 遮挡点击，测试时需处理 |
| 2026-12-17 | 阶段二依赖：WorkManager 2.12.0 + Room 2.8.5 + KSP 2.3.16（镜像可用，构建通过） |
| 2026-12-17 | WorkManager 周期任务 + 唯一任务(KEEP)：`am force-stop`/`pm clear` 在本模拟器卡死，改用 `am kill`（需应用先在后台） |
| 2026-12-17 | 上传失败重试采用 30s 起指数退避 + 网络约束，不做无限快速重试；eventId 幂等由客户端生成 UUID |
| 2026-12-17 | PowerShell `$PID` 是内置只读变量，检测进程勿用 `$pid/$PID` 命名 |
| 2026-12-17 | 模拟器 qemu 时钟漂移：`recorded_at` 与墙钟存在偏差，测试时间以设备 `date` 为准 |
| 2026-12-17 | 测试用上传服务 `tools/test_upload_server.py` 仅限测试，生产后端为阶段三 Node.js |
| 2026-12-17 | 后端技术选型：Express 5.1 + TS 5.9 strict + mysql2 连接池 + bcryptjs；依赖走 npmmirror |
| 2026-12-17 | MySQL 本机 root 密码已存在（MySQL94 服务）；应用专用账号 `family_guardian` 仅授本库权限 |
| 2026-12-17 | dotenv 需按模块路径显式加载 `.env`（tsx watch 子进程 cwd 不可靠）；密钥全走环境变量 |
| 2026-12-17 | 幂等双层设计：upload_batches.batch_id 主键整批去重 + location_records.event_id 唯一索引单条去重 |
| 2026-12-17 | 路由器级 `use(requireAuth)` 会把未知路由也拦成 401 → 改为逐路由鉴权，404 才能正确透出 |
| 2026-12-18 | RN 0.89.1 模板自带独立 `.git`（Initial commit 无 remote）→ 删除并入主仓库，否则整个 RN 工程不入库 |
| 2026-12-18 | RN gradle-plugin 是 included build（`jvmToolchain(17)`），读不到项目 gradle.properties → JDK 17 本地路径写入 `GRADLE_USER_HOME/gradle.properties`，并 `auto-download=false` 避免 Adoptium/GitHub 下载卡死 |
| 2026-12-18 | 从清华 Adoptium 镜像下载 Temurin JDK 17.0.21.1（182MB）解压到 `D:\devcache\jdk-17.0.21.1+2` |
| 2026-12-18 | 全局 `GRADLE_USER_HOME/init.d/mirror.gradle` 预置阿里云 google/central/public/gradle-plugin 镜像（included build 也生效）；Maven Central 直连 Cloudflare 慢速是卡顿根因 |
| 2026-12-18 | AGP 构建时自动下载 NDK 28.2.13676358（2.1GB）+ CMake 3.22.1 + SDK Platform 37.0（licenses 已接受） |
| 2026-12-18 | RN 0.89 经典 NativeModule（`ReactContextBaseJavaModule`）在 bridgeless 下实测可用，无需迁移 TurboModule/codegen |
| 2026-12-18 | RN 端守护 Worker **有意不用 Room**（避免 RN 工程引入 KSP/Schema）：失败只记录状态，靠下一周期自然重试，已在 `GuardWorker.kt` 注释与文档中说明偏差 |
| 2026-12-18 | RN 端不引入 react-navigation/AsyncStorage：手写极简栈导航 + token 走自建原生模块 SharedPreferences（减少原生依赖与构建风险） |
| 2026-12-18 | 高德地图 API Key 未申请 → `MapPlaceholder` 诚实占位，不伪造 Key；接入时补 WGS-84→GCJ-02 纠偏并单测 |
| 2026-12-18 | MySQL 服务重启后 caching_sha2 快速路径失效，非 TLS 连接需 RSA 公钥 → `allowPublicKeyRetrieval: true`（仅本地开发，生产应改 TLS，已注释说明） |
| 2026-12-18 | 模拟器 `pm grant` 可直接授予定位权限（跳过系统弹窗被 SystemUI ANR 遮挡的问题） |
