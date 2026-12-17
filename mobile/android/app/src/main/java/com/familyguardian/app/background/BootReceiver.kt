package com.familyguardian.app.background

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * 开机完成后重新确认周期任务已注册。
 * （WorkManager 会自行持久化，但部分 ROM 清后台后可能丢失，这里做兜底。）
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        try {
            WorkScheduler.scheduleAll(context)
            Log.i("FamilyGuardian", "开机广播：周期任务已确认调度")
        } catch (e: Exception) {
            Log.e("FamilyGuardian", "开机调度失败: ${e.message}")
        }
    }
}
