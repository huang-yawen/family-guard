package com.familyguardian.app.upload

import com.familyguardian.app.data.LocationRecordEntity

/** 上传结果分类：区分"可重试"与"永久失败"，避免无限重试 */
sealed class UploadOutcome {
    /** 全部成功，receivedAt 为服务器接收时间（解析失败时用本地时间兜底） */
    data class Success(val uploadedCount: Int, val receivedAt: Long) : UploadOutcome()

    /** 服务端明确拒绝（4xx）：标记永久失败，不自动重试 */
    data class Rejected(val httpCode: Int, val message: String) : UploadOutcome()

    /** 可重试失败（网络异常 / 5xx）：保留待上传，交给 WorkManager 退避重试 */
    data class Retryable(val reason: String) : UploadOutcome()

    /** 未配置上传地址：跳过，保持待上传 */
    object NotConfigured : UploadOutcome()
}

/**
 * 位置上传抽象接口（阶段三实现正式对接；阶段二用 HTTP 实现 + 测试服务验证）。
 * 业务代码只依赖本接口，便于替换传输方式与服务端协议。
 */
interface LocationUploader {
    fun upload(deviceId: String, records: List<LocationRecordEntity>): UploadOutcome
}
