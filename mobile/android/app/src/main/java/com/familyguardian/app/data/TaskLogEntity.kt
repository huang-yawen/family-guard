package com.familyguardian.app.data

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * 后台任务执行日志（阶段二要求：实现后台任务日志）。
 * 用于排查 WorkManager 在锁屏/进程回收后是否按预期执行。
 */
@Entity(
    tableName = "task_logs",
    indices = [Index(value = ["started_at"])]
)
data class TaskLogEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,

    /** 任务名：location_check / upload / heartbeat 等 */
    val taskName: String,

    /** 开始时间 */
    @ColumnInfo(name = "started_at")
    val startedAt: Long,

    /** 结束时间（运行中为 0） */
    @ColumnInfo(name = "finished_at")
    val finishedAt: Long = 0,

    /** 结果：running / success / failed */
    val status: String,

    /** 摘要信息（记录条数、失败原因等） */
    val detail: String = ""
)

object TaskStatus {
    const val RUNNING = "running"
    const val SUCCESS = "success"
    const val FAILED = "failed"
}
