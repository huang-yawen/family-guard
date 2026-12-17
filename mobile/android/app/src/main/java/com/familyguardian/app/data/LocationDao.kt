package com.familyguardian.app.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query

@Dao
interface LocationDao {

    /** 插入一条位置记录，返回自增主键 */
    @Insert
    suspend fun insert(record: LocationRecordEntity): Long

    /**
     * 原子性"仅当比已有记录更新时才插入"（单条 SQL 在 SQLite 内串行执行）。
     * 解决周期任务与手动触发并发时的 check-then-insert 竞态（实测出现过重复行）。
     * @return 插入成功返回新行 id；未插入（不够新）返回 -1
     */
    @Query(
        """
        INSERT INTO location_records (
            event_id, device_id, latitude, longitude, accuracy_meters, recorded_at,
            received_at, source, provider, is_cached, upload_status, created_at
        ) SELECT :eventId, :deviceId, :latitude, :longitude, :accuracyMeters, :recordedAt,
            0, :source, :provider, :isCached, 0, :createdAt
        WHERE :recordedAt > COALESCE((SELECT MAX(recorded_at) FROM location_records), 0)
        """
    )
    suspend fun insertIfNewer(
        eventId: String,
        deviceId: String,
        latitude: Double,
        longitude: Double,
        accuracyMeters: Float,
        recordedAt: Long,
        source: String,
        provider: String,
        isCached: Boolean,
        createdAt: Long,
    ): Long

    /** 查询待上传记录（按采集时间升序，保证顺序），limit 控制批量大小 */
    @Query("SELECT * FROM location_records WHERE upload_status = :status ORDER BY recorded_at ASC LIMIT :limit")
    suspend fun getByStatus(status: Int, limit: Int): List<LocationRecordEntity>

    /** 待上传数量（界面展示用） */
    @Query("SELECT COUNT(*) FROM location_records WHERE upload_status = :status")
    suspend fun countByStatus(status: Int): Int

    /** 批量标记为已上传，并回填服务器接收时间 */
    @Query("UPDATE location_records SET upload_status = :status, received_at = :receivedAt WHERE id IN (:ids)")
    suspend fun markStatus(ids: List<Long>, status: Int, receivedAt: Long)

    /** 最后一次有效定位的采集时间（界面展示"最后定位时间"用） */
    @Query("SELECT MAX(recorded_at) FROM location_records")
    suspend fun latestRecordedAt(): Long?

    /** 总记录数（测试与排查用） */
    @Query("SELECT COUNT(*) FROM location_records")
    suspend fun countAll(): Int

    /** 清理过旧记录（阶段五可配置保留期；测试时用于验证删除能力） */
    @Query("DELETE FROM location_records WHERE created_at < :before")
    suspend fun deleteOlderThan(before: Long): Int
}
