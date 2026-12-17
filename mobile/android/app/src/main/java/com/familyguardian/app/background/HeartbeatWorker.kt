package com.familyguardian.app.background

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.familyguardian.app.data.DeviceStatusEntity
import com.familyguardian.app.data.GuardianDatabase

/**
 * 心跳任务（WorkManager 周期任务，约 60 分钟一次）。
 *
 * 心跳只记录"设备还活着 + 电量"，不代表定位成功（需求 §4.4 禁止混淆两者）。
 * 阶段三接入后端后，心跳会 POST 到 /api/devices/:id/heartbeat。
 */
class HeartbeatWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        // 进程内互斥：并发心跳只写同一份状态，跳过多余实例
        if (!runningMutex.tryLock()) {
            android.util.Log.i("FamilyGuardian", "[$TASK_NAME] 已有实例在运行，跳过本次")
            return Result.success()
        }
        try {
            return doWorkLocked()
        } finally {
            runningMutex.unlock()
        }
    }

    private suspend fun doWorkLocked(): Result {
        val db = GuardianDatabase.get(applicationContext)
        val logger = TaskLogger(db.taskLogDao())
        val logId = logger.start(TASK_NAME)

        return try {
            val now = System.currentTimeMillis()
            val battery = BatteryMonitor.read(applicationContext)
            val deviceId = DeviceIdentity.getDeviceId(applicationContext)

            val dao = db.deviceStatusDao()
            val current = dao.get(deviceId) ?: DeviceStatusEntity(deviceId = deviceId)
            dao.upsert(
                current.copy(
                    batteryLevel = battery.level,
                    isCharging = battery.isCharging,
                    lastHeartbeatAt = now,
                    updatedAt = now
                )
            )

            logger.success(
                TASK_NAME, logId,
                "心跳已记录 电量=${battery.level}% 充电中=${battery.isCharging}"
            )
            logger.prune()
            Result.success()
        } catch (e: Exception) {
            logger.failed(TASK_NAME, logId, "异常：${e.javaClass.simpleName}: ${e.message}")
            logger.prune()
            Result.success()
        }
    }

    companion object {
        const val TASK_NAME = "heartbeat"

        /** 进程内互斥 */
        private val runningMutex = kotlinx.coroutines.sync.Mutex()
    }
}
