package com.familyguardian.app

import android.app.Application
import android.util.Log
import com.familyguardian.app.background.WorkScheduler
import com.familyguardian.app.upload.UploadConfig

/**
 * 应用入口：注册周期后台任务 + 初始化上传地址。
 * 周期任务在应用首次启动时入队，之后由 WorkManager 自身持久化调度
 * （开机后由 BootReceiver 再次调用 scheduleAll 兜底）。
 */
class GuardianApp : Application() {

    override fun onCreate() {
        super.onCreate()

        // 上传地址：来自 BuildConfig（debug 默认指向宿主机测试服务，release 为空=不上传）。
        // 阶段三接入登录后改为服务端下发；禁止在此硬编码任何密钥。
        UploadConfig.endpoint = BuildConfig.LOCATION_UPLOAD_URL

        try {
            WorkScheduler.scheduleAll(this)
            Log.i(TAG, "后台任务已调度：位置检查=${WorkScheduler.LOCATION_CHECK_INTERVAL_MINUTES}min 心跳=${WorkScheduler.HEARTBEAT_INTERVAL_MINUTES}min 上传地址=${if (UploadConfig.isConfigured()) "已配置" else "未配置"}")
        } catch (e: Exception) {
            // WorkManager 初始化失败不能导致 App 崩溃，记录后继续
            Log.e(TAG, "调度后台任务失败: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "FamilyGuardian"
    }
}
