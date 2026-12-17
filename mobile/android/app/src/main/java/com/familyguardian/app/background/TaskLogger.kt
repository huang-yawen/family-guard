package com.familyguardian.app.background

import android.util.Log
import com.familyguardian.app.data.TaskLogDao
import com.familyguardian.app.data.TaskLogEntity
import com.familyguardian.app.data.TaskStatus

/**
 * 后台任务日志（阶段二）：写入 Room（可在界面/数据库排查）+ 同步输出 Logcat。
 * 每个任务 start 一条、finish 一条；保留最近 200 条防止膨胀。
 */
class TaskLogger(private val dao: TaskLogDao) {

    /** 记录任务开始，返回日志 ID 供 [finish] 使用 */
    suspend fun start(taskName: String, detail: String = ""): Long {
        val id = dao.insert(
            TaskLogEntity(
                taskName = taskName,
                startedAt = System.currentTimeMillis(),
                status = TaskStatus.RUNNING,
                detail = detail
            )
        )
        Log.i(TAG, "[$taskName] start ${if (detail.isNotEmpty()) "($detail)" else ""}")
        return id
    }

    suspend fun success(taskName: String, logId: Long, detail: String) {
        dao.finish(logId, System.currentTimeMillis(), TaskStatus.SUCCESS, detail)
        Log.i(TAG, "[$taskName] success: $detail")
    }

    suspend fun failed(taskName: String, logId: Long, detail: String) {
        dao.finish(logId, System.currentTimeMillis(), TaskStatus.FAILED, detail)
        Log.w(TAG, "[$taskName] failed: $detail")
    }

    /** 清理旧日志（每次任务结束时调用） */
    suspend fun prune() {
        dao.prune(MAX_LOGS)
    }

    companion object {
        private const val TAG = "FamilyGuardian"
        private const val MAX_LOGS = 200
    }
}
