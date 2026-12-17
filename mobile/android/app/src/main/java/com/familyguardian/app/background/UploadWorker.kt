package com.familyguardian.app.background

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.familyguardian.app.data.DeviceStatusEntity
import com.familyguardian.app.data.GuardianDatabase
import com.familyguardian.app.data.UploadStatus
import com.familyguardian.app.upload.HttpLocationUploader
import com.familyguardian.app.upload.UploadConfig
import com.familyguardian.app.upload.UploadOutcome
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * 批量上传任务（阶段二）。
 *
 * - 带 NetworkType.CONNECTED 约束：无网络时任务保持排队，网络恢复自动执行（断网补传）；
 * - 批量取待上传记录（最多 BATCH_LIMIT 条），成功后标记 UPLOADED 并回填服务器接收时间；
 * - 网络/5xx 失败 → 保留 PENDING 并 Result.retry()（指数退避，不无限速重试）；
 * - 4xx 拒绝 → 标记 FAILED（永久失败，不自动重试，避免毒数据死循环）；
 * - 未配置上传地址 → 跳过，数据保留（阶段三配置后自动开始上传）。
 */
class UploadWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        // 同一进程内互斥：手动触发与重试链可能同时命中，避免同一批数据重复 POST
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
            if (!UploadConfig.isConfigured()) {
                logger.success(TASK_NAME, logId, "跳过：未配置上传地址（数据保留在本地队列）")
                logger.prune()
                return Result.success()
            }

            val dao = db.locationDao()
            val pending = dao.getByStatus(UploadStatus.PENDING, UploadConfig.BATCH_LIMIT)
            if (pending.isEmpty()) {
                logger.success(TASK_NAME, logId, "无待上传数据")
                logger.prune()
                return Result.success()
            }

            val deviceId = DeviceIdentity.getDeviceId(applicationContext)
            val outcome = withContext(Dispatchers.IO) {
                HttpLocationUploader().upload(deviceId, pending)
            }
            val ids = pending.map { it.id }

            when (outcome) {
                is UploadOutcome.Success -> {
                    dao.markStatus(ids, UploadStatus.UPLOADED, outcome.receivedAt)
                    // 更新设备状态：最后上传时间 + 当前电量
                    val now = System.currentTimeMillis()
                    val battery = BatteryMonitor.read(applicationContext)
                    val statusDao = db.deviceStatusDao()
                    val current = statusDao.get(deviceId) ?: DeviceStatusEntity(deviceId = deviceId)
                    statusDao.upsert(
                        current.copy(
                            lastUploadAt = now,
                            batteryLevel = battery.level,
                            isCharging = battery.isCharging,
                            updatedAt = now
                        )
                    )
                    val remaining = dao.countByStatus(UploadStatus.PENDING)
                    logger.success(TASK_NAME, logId, "上传成功 ${outcome.uploadedCount} 条，剩余待上传 $remaining 条")
                    // 还有剩余（超出批量上限）→ 继续调度下一批
                    if (remaining > 0) WorkScheduler.scheduleUpload(applicationContext)
                    logger.prune()
                    Result.success()
                }

                is UploadOutcome.Rejected -> {
                    // 服务端明确拒绝：标记永久失败，不重试
                    dao.markStatus(ids, UploadStatus.FAILED, 0)
                    logger.failed(TASK_NAME, logId, "服务端拒绝 HTTP ${outcome.httpCode}：${outcome.message.take(200)}，${ids.size} 条标记为永久失败")
                    logger.prune()
                    Result.success()
                }

                is UploadOutcome.Retryable -> {
                    // 可重试失败：数据保持 PENDING，交给退避重试/下次网络恢复
                    logger.failed(TASK_NAME, logId, "上传失败（可重试）：${outcome.reason}，${ids.size} 条保持待上传")
                    logger.prune()
                    Result.retry()
                }

                UploadOutcome.NotConfigured -> {
                    logger.success(TASK_NAME, logId, "跳过：地址未配置")
                    logger.prune()
                    Result.success()
                }
            }
        } catch (e: Exception) {
            logger.failed(TASK_NAME, logId, "异常：${e.javaClass.simpleName}: ${e.message}")
            logger.prune()
            Result.success()
        }
    }

    companion object {
        const val TASK_NAME = "upload"

        /** 进程内互斥：防止并发重复上传同一批数据 */
        private val runningMutex = kotlinx.coroutines.sync.Mutex()
    }
}
