package com.familyguardian.app.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query

@Dao
interface TaskLogDao {

    @Insert
    suspend fun insert(log: TaskLogEntity): Long

    /** 最近的日志（倒序） */
    @Query("SELECT * FROM task_logs ORDER BY started_at DESC LIMIT :limit")
    suspend fun recent(limit: Int): List<TaskLogEntity>

    /** 结束一条运行中的日志 */
    @Query("UPDATE task_logs SET finished_at = :finishedAt, status = :status, detail = :detail WHERE id = :id")
    suspend fun finish(id: Long, finishedAt: Long, status: String, detail: String)

    /** 只保留最近 keep 条，防止日志无限增长 */
    @Query("DELETE FROM task_logs WHERE id NOT IN (SELECT id FROM task_logs ORDER BY started_at DESC LIMIT :keep)")
    suspend fun prune(keep: Int)
}
