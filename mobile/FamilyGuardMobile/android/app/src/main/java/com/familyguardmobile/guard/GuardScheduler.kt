package com.familyguardmobile.guard

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * 周期守护调度（复用阶段二 WorkManager 策略）：
 * - 唯一周期任务（UPDATE 语义：重复调用只更新，不叠加）；
 * - 网络约束 + 指数退避（30s 起），不做无限快速重试；
 * - 明确非精确定时：实际间隔受 Doze/配额影响。
 */
object GuardScheduler {

    const val UNIQUE_NAME = "fg_guard"
    private const val MIN_INTERVAL_MINUTES = 15L

    fun schedule(context: Context, intervalMinutes: Long) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<GuardWorker>(
            intervalMinutes.coerceAtLeast(MIN_INTERVAL_MINUTES),
            TimeUnit.MINUTES,
        )
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            UNIQUE_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request,
        )
    }

    /** 取消守护，返回取消前仍处于调度中的任务数 */
    fun cancel(context: Context): Int {
        val wm = WorkManager.getInstance(context)
        val infos = runCatching {
            wm.getWorkInfosForUniqueWork(UNIQUE_NAME).get()
        }.getOrDefault(emptyList())
        wm.cancelUniqueWork(UNIQUE_NAME)
        return infos.count { !it.state.isFinished }
    }

    /** 当前仍在调度中的守护任务数（0 = 未启动） */
    fun scheduledCount(context: Context): Int {
        val infos = runCatching {
            WorkManager.getInstance(context).getWorkInfosForUniqueWork(UNIQUE_NAME).get()
        }.getOrDefault(emptyList())
        return infos.count { !it.state.isFinished }
    }
}
