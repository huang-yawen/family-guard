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

## 阶段二：后台任务与本地存储

- WorkManager 周期位置检查（约 30 分钟，明确非精确定时）；
- Room 本地位置数据库 + 待上传队列；
- 网络恢复补传；电量监测；后台任务日志；
- 测试锁屏、切后台、进程被回收后的行为；
- 真机测试（重点：华为机型后台限制）。

## 阶段三：后端服务

- Node.js + Express + TypeScript + MySQL + JWT；
- 用户认证、家庭与成员管理（管理员/普通/只读三种角色，服务端校验）；
- 设备绑定、位置批量上传与分页查询、设备状态、告警；
- 幂等批次 ID 防重复；统一响应结构与错误处理；
- 输出 `docs/api.md`、`docs/database.md`。

## 阶段四：React Native App

- RN + TypeScript 初始化，接入现有 Kotlin 定位模块；
- 登录注册、家庭管理、守护模式、查看模式；
- 高德地图展示最新/历史位置（GCJ-02 坐标系验证）；
- 设备状态、告警展示。

## 阶段五：完善与优化

- 低电量提醒、长时间失联提醒、电子围栏、位置变化过滤；
- HMS/GMS 真实集成与多厂商兼容；HMS Push / FCM 推送；
- 72 小时功耗实测（5000mAh 额外耗电 ≤2% 工程目标，必须实测，不得宣称）；
- 安全与隐私检查。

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
