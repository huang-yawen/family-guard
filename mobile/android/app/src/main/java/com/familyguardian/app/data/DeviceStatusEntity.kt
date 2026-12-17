package com.familyguardian.app.data

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * 设备最新状态（与历史位置分表管理，对应后端 device_status）。
 * 只保存"最新一份"，每次心跳/定位/上传后覆盖更新。
 */
@Entity(tableName = "device_status")
data class DeviceStatusEntity(
    /** 设备标识（阶段二为本机伪设备 ID） */
    @PrimaryKey
    @ColumnInfo(name = "device_id")
    val deviceId: String,

    /** 电量百分比 0~100，未知为 -1 */
    @ColumnInfo(name = "battery_level")
    val batteryLevel: Int = -1,

    /** 是否正在充电 */
    @ColumnInfo(name = "is_charging")
    val isCharging: Boolean = false,

    /** 最后心跳时间（毫秒时间戳，0 表示尚无心跳） */
    @ColumnInfo(name = "last_heartbeat_at")
    val lastHeartbeatAt: Long = 0,

    /** 最后有效定位时间（毫秒时间戳，0 表示尚无定位） */
    @ColumnInfo(name = "last_location_at")
    val lastLocationAt: Long = 0,

    /** 最后一次成功上传时间 */
    @ColumnInfo(name = "last_upload_at")
    val lastUploadAt: Long = 0,

    /** 本行最后更新时间 */
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = 0
)
