package com.familyguardian.app.background

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * WorkManager 统一调度入口（阶段二）。
 *
 * 约束与诚实性声明：
 * - 周期任务最短间隔 15 分钟，系统允许延迟执行；
 *   30/60 分钟是目标间隔，**不是精确闹钟，不得向用户承诺准点**；
 * - 上传任务带网络约束：断网时排队，网络恢复自动补传；
 * - 重试使用指数退避（30s 起），不无限快速重试；
 * - 所有任务均为唯一任务（KEEP），重复调度不会叠加执行。
 */
object WorkScheduler {

    const val PERIODIC_LOCATION_CHECK = "periodic_location_check"
    const val PERIODIC_HEARTBEAT = "periodic_heartbeat"
    const val UPLOAD_WORK = "upload_pending"
    const val MANUAL_LOCATION_CHECK = "manual_location_check"
    const val MANUAL_HEARTBEAT = "manual_heartbeat"
    const val MANUAL_UPLOAD = "manual_upload"

    /** 位置检查目标间隔：30 分钟（实际执行由系统调度，可能延迟） */
    val LOCATION_CHECK_INTERVAL_MINUTES = 30L

    /** 心跳目标间隔：60 分钟 */
    val HEARTBEAT_INTERVAL_MINUTES = 60L

    /** 应用启动/开机后调用：注册周期任务（已存在则保留，不重复叠加） */
    fun scheduleAll(context: Context) {
        scheduleLocationCheck(context)
        scheduleHeartbeat(context)
    }

    fun scheduleLocationCheck(context: Context) {
        val request = PeriodicWorkRequestBuilder<LocationCheckWorker>(
            LOCATION_CHECK_INTERVAL_MINUTES, TimeUnit.MINUTES
        ).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            PERIODIC_LOCATION_CHECK,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        )
    }

    fun scheduleHeartbeat(context: Context) {
        val request = PeriodicWorkRequestBuilder<HeartbeatWorker>(
            HEARTBEAT_INTERVAL_MINUTES, TimeUnit.MINUTES
        ).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            PERIODIC_HEARTBEAT,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        )
    }

    /**
     * 调度一次批量上传：必须有网络才执行（断网补传的核心机制）。
     * 已有排队中的上传任务时保留（KEEP），避免重复入队。
     */
    fun scheduleUpload(context: Context) {
        val request = OneTimeWorkRequestBuilder<UploadWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
            )
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            UPLOAD_WORK,
            ExistingWorkPolicy.KEEP,
            request
        )
    }

    // ------------------------------------------------------------------
    // 立即执行（阶段一/二验证用：通过界面按钮触发，便于测试无需等待周期）
    // ------------------------------------------------------------------

    fun runLocationCheckNow(context: Context) {
        val request = OneTimeWorkRequestBuilder<LocationCheckWorker>()
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            MANUAL_LOCATION_CHECK,
            ExistingWorkPolicy.KEEP,
            request
        )
    }

    fun runHeartbeatNow(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            MANUAL_HEARTBEAT,
            ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<HeartbeatWorker>().build()
        )
    }

    fun runUploadNow(context: Context) {
        // 手动触发也带网络约束：无网络时排队等待，验证补传行为
        val request = OneTimeWorkRequestBuilder<UploadWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
            )
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            MANUAL_UPLOAD,
            ExistingWorkPolicy.KEEP,
            request
        )
    }
}
