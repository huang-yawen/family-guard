package com.familyguardian.app.data

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * 位置记录（本地 Room 表，对应后端 location_records 的客户端侧）。
 *
 * 设计要点（对应需求 §4.5 / §5）：
 * - recorded_at 与 received_at 分开：前者是实际采集时间，后者是服务器接收时间；
 * - event_id 全局唯一（UUID）：网络重试时服务端按此幂等去重，防止重复数据；
 * - upload_status 支持待上传队列与断网补传；
 * - 位置记录与设备状态分表（见 [DeviceStatusEntity]）。
 */
@Entity(
    tableName = "location_records",
    indices = [
        Index(value = ["event_id"], unique = true),
        Index(value = ["device_id", "recorded_at"]),
        Index(value = ["upload_status"]),
    ]
)
data class LocationRecordEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,

    /** 幂等事件 ID：一次采集生成一个 UUID，重试上传时保持不变 */
    @ColumnInfo(name = "event_id")
    val eventId: String,

    /** 守护设备标识（阶段二为本机伪设备 ID，阶段四绑定后使用服务端设备 ID） */
    @ColumnInfo(name = "device_id")
    val deviceId: String,

    val latitude: Double,
    val longitude: Double,

    /** 水平精度（米） */
    @ColumnInfo(name = "accuracy_meters")
    val accuracyMeters: Float,

    /** 位置实际采集时间（毫秒时间戳） */
    @ColumnInfo(name = "recorded_at")
    val recordedAt: Long,

    /** 服务器接收时间（毫秒时间戳）；本地未上传成功前为 0 */
    @ColumnInfo(name = "received_at")
    val receivedAt: Long = 0,

    /** 定位实现来源，如 ANDROID_LOCATION_MANAGER */
    val source: String,

    /** 底层通道，如 gps / network / fused */
    val provider: String,

    /** 是否缓存位置（缓存位置永远标记，禁止伪装成新位置） */
    @ColumnInfo(name = "is_cached")
    val isCached: Boolean,

    /** 上传状态，见 [UploadStatus] */
    @ColumnInfo(name = "upload_status")
    val uploadStatus: Int = UploadStatus.PENDING,

    /** 本地入库时间 */
    @ColumnInfo(name = "created_at")
    val createdAt: Long
)

/** 上传状态常量 */
object UploadStatus {
    const val PENDING = 0    // 待上传（含网络失败后的重试）
    const val UPLOADED = 1   // 上传成功
    const val FAILED = 2     // 永久失败（如服务端 4xx 拒绝，需人工排查）
}
