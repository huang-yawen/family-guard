package com.familyguardian.app.location

/**
 * 统一定位 Provider 接口（定位适配层核心）。
 *
 * 设计要求（见 docs/architecture.md）：
 * - 业务代码只依赖本接口，不直接依赖任何厂商 SDK；
 * - Context 通过构造注入（使用 ApplicationContext，避免泄漏 Activity）；
 * - 每个实现独立检测自身可用性（权限 / 系统开关 / SDK 是否集成）；
 * - 某个 Provider 不可用时由 LocationProviderFactory 负责降级选择；
 * - 回调统一回主线程，失败一律返回 [LocationResult.Failure]，不向 UI 抛异常。
 */
interface LocationProvider {

    /** 该实现的来源标识，用于日志与结果展示 */
    val source: LocationSource

    /**
     * 检测该 Provider 在当前设备上的可用性。
     * 必须检查：SDK 是否集成、系统定位开关、运行时权限。
     * 不允许仅凭手机品牌推断可用性。
     */
    fun checkAvailability(): ProviderAvailability

    /**
     * 读取系统缓存的最后位置（不发起新的定位请求，功耗≈0）。
     * 无缓存时回调 [LocationResult.Failure]（reason = NO_CACHED_LOCATION）。
     */
    fun getLastLocation(callback: (LocationResult) -> Unit)

    /**
     * 发起一次主动定位。实现必须：
     * - 使用低功耗/均衡精度模式（禁止默认 GPS 高精度常驻）；
     * - 严格遵守 timeoutMs，超时返回 TIMEOUT，禁止无限重试；
     * - 结束后释放监听器，不得残留 WakeLock。
     */
    fun getCurrentLocation(timeoutMs: Long, callback: (LocationResult) -> Unit)
}

/** Provider 可用性检测结果 */
data class ProviderAvailability(
    val available: Boolean,
    /** 不可用原因，available = true 时为 null */
    val reason: String? = null
)

/**
 * 缓存位置新鲜度策略。
 * 阶段一先用固定阈值验证，阶段二可按实测功耗调整。
 */
object CachePolicy {
    /** 缓存位置最大可复用年龄：超过该值才考虑发起主动定位（15 分钟） */
    const val MAX_CACHE_AGE_MS: Long = 15 * 60 * 1000L

    /** 缓存位置最大可接受精度：超过 500 米视为精度不足（仍会展示，但建议主动定位） */
    const val MAX_ACCEPTABLE_ACCURACY_M: Float = 500f

    fun isFresh(recordedAtMs: Long, accuracyMeters: Float, nowMs: Long = System.currentTimeMillis()): Boolean {
        val age = nowMs - recordedAtMs
        return age in 0..MAX_CACHE_AGE_MS && accuracyMeters in 0f..MAX_ACCEPTABLE_ACCURACY_M
    }
}
