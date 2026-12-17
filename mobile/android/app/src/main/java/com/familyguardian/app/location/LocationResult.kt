package com.familyguardian.app.location

/**
 * 定位结果模型。
 *
 * 阶段一即固定该数据结构，后续阶段（Room 上传、后端 location_records 表）
 * 直接复用字段语义，避免"缓存位置伪装成新位置"之类的语义混淆：
 * - recordedAtMs：位置实际产生时间（来自 Location.time，可能与当前时间不同）
 * - isCached：本次结果是否来自系统缓存（getLastKnownLocation）
 * - source：由哪个 Provider 实现产出
 */
sealed class LocationResult {

    data class Success(
        val latitude: Double,
        val longitude: Double,
        /** 系统报告的水平精度（米）；部分定位结果可能为 0 或缺失 */
        val accuracyMeters: Float,
        /** 位置实际采集时间（毫秒时间戳，来自 Location.time） */
        val recordedAtMs: Long,
        /** 底层定位通道，如 gps / network / passive / fused */
        val provider: String,
        /** 本次结果是否为缓存位置 */
        val isCached: Boolean,
        /** 由调用发起到拿到结果的耗时（毫秒） */
        val elapsedMs: Long,
        /** 产出该结果的 Provider 实现 */
        val source: LocationSource
    ) : LocationResult()

    data class Failure(
        val reason: FailureReason,
        /** 供开发人员排查的补充说明，UI 侧只展示本地化文案 */
        val detail: String,
        val elapsedMs: Long,
        val source: LocationSource
    ) : LocationResult()
}

/** 定位实现来源。任何新增定位 SDK 必须在此登记，禁止散落字符串。 */
enum class LocationSource(val label: String) {
    ANDROID_LOCATION_MANAGER("Android LocationManager"),
    HMS_LOCATION_KIT("Huawei HMS Location Kit"),
    GOOGLE_FUSED("Google Fused Location Provider"),
}

/** 失败原因枚举：用于统一错误处理与后续埋点，禁止直接抛裸异常给 UI。 */
enum class FailureReason(val userMessage: String) {
    PERMISSION_DENIED("定位权限未授予"),
    LOCATION_DISABLED("系统定位服务已关闭"),
    PROVIDER_UNAVAILABLE("没有可用的定位通道"),
    NO_CACHED_LOCATION("暂无缓存位置"),
    TIMEOUT("定位超时，未在限定时间内返回结果"),
    PROVIDER_NOT_INTEGRATED("该定位 SDK 尚未集成（预留接口）"),
    UNKNOWN("定位失败（未知原因）"),
}
