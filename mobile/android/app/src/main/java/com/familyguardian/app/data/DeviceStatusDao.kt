package com.familyguardian.app.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

@Dao
interface DeviceStatusDao {

    /** 不存在则插入，存在则整体覆盖（字段级更新由调用方读取-修改-写入） */
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(status: DeviceStatusEntity)

    @Query("SELECT * FROM device_status WHERE device_id = :deviceId LIMIT 1")
    suspend fun get(deviceId: String): DeviceStatusEntity?
}
