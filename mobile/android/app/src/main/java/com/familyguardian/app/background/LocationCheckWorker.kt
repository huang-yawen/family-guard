package com.familyguardian.app.background

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.familyguardian.app.data.GuardianDatabase
import com.familyguardian.app.data.LocationRecordEntity
import com.familyguardian.app.data.DeviceStatusEntity
import com.familyguardian.app.location.CachePolicy
import com.familyguardian.app.location.LocationProviderFactory
import com.familyguardian.app.location.LocationResult
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import java.util.UUID
import kotlin.coroutines.resume

/**
 * 位置检查任务（阶段二核心，WorkManager 周期任务，约 30 分钟一次）。
 *
 * 低功耗流程（对应需求 §4.1）：
 * 1. 检测 Provider 可用性（权限/定位开关）；
 * 2. 读取缓存位置（零功耗）；
 * 3. 缓存新鲜（CachePolicy：15 分钟内且精度 ≤500m）→ 直接复用，不发起主动定位；
 * 4. 缓存过旧/不存在 → 发起一次均衡精度主动定位（30s 熔断，不重试）；
 * 5. 保存到 Room（仅在比已存记录更新时插入，避免重复）；
 * 6. 有待上传数据 → 调度带网络约束的上传任务。
 *
 * 注意：WorkManager 周期任务不精确（系统可延迟，最短 15 分钟），
 * 不得向用户承诺准点获取位置。
 */
class LocationCheckWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    private val mainHandler = Handler(Looper.getMainLooper())

    override suspend fun doWork(): Result = execute()

    private suspend fun execute(): Result {
        // 同一进程内互斥：周期任务与手动触发可能同时命中，避免并发重复插入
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
            val provider = LocationProviderFactory.selectAvailable(applicationContext)
            val availability = provider.checkAvailability()
            if (!availability.available) {
                // 权限拒绝/定位关闭：本周期不重试，等待用户处理或下个周期
                logger.failed(TASK_NAME, logId, "Provider不可用：${availability.reason}")
                logger.prune()
                return Result.success()
            }

            // 1) 读缓存
            val cached = awaitResult { provider.getLastLocation(it) }

            // 2) 判断新鲜度，必要时发起一次主动定位
            val effective: LocationResult.Success = when {
                cached is LocationResult.Success &&
                    CachePolicy.isFresh(cached.recordedAtMs, cached.accuracyMeters) -> {
                    // 缓存足够新鲜：复用，不消耗额外电量
                    cached
                }

                else -> {
                    val fresh = awaitResult { provider.getCurrentLocation(LOCATION_TIMEOUT_MS, it) }
                    when (fresh) {
                        is LocationResult.Success -> fresh
                        is LocationResult.Failure -> {
                            // 主动定位失败但有旧缓存：仍复用旧缓存（明确标记为缓存），
                            // 保证家人端能看到"最后已知位置"，同时不掩盖失败
                            if (cached is LocationResult.Success) {
                                cached
                            } else {
                                logger.failed(TASK_NAME, logId, "定位失败：${fresh.reason}（${fresh.detail}）")
                                logger.prune()
                                return Result.success()
                            }
                        }
                    }
                }
            }

            // 3) 原子入库：单条 SQL 保证"仅插入比已有记录更新的位置"（并发安全）
            val rowId = db.locationDao().insertIfNewer(
                eventId = UUID.randomUUID().toString(),
                deviceId = DeviceIdentity.getDeviceId(applicationContext),
                latitude = effective.latitude,
                longitude = effective.longitude,
                accuracyMeters = effective.accuracyMeters,
                recordedAt = effective.recordedAtMs,
                source = effective.source.name,
                provider = effective.provider,
                isCached = effective.isCached,
                createdAt = System.currentTimeMillis()
            )
            val inserted = if (rowId > 0) 1 else 0
            if (inserted > 0) {
                // 同步设备状态中的"最后有效定位时间"
                updateLastLocationAt(db, effective.recordedAtMs)
            }

            // 4) 有待上传数据时调度上传（网络约束，断网时排队等待网络恢复）
            if (inserted > 0) {
                WorkScheduler.scheduleUpload(applicationContext)
            }

            val pending = db.locationDao().countByStatus(com.familyguardian.app.data.UploadStatus.PENDING)
            logger.success(
                TASK_NAME, logId,
                "lat=%.6f lon=%.6f acc=%.0fm source=%s cached=%s elapsed=%dms 新插入=%d 待上传=%d"
                    .format(
                        effective.latitude, effective.longitude, effective.accuracyMeters,
                        effective.source.label, effective.isCached, effective.elapsedMs, inserted, pending
                    )
            )
            logger.prune()
            Result.success()
        } catch (e: Exception) {
            // 任何意外异常：记录日志后结束本周期（周期任务会自动再来，不做无限重试）
            logger.failed(TASK_NAME, logId, "异常：${e.javaClass.simpleName}: ${e.message}")
            logger.prune()
            Result.success()
        }
    }

    /** 将主线程回调的定位接口桥接为挂起函数 */
    private suspend fun awaitResult(block: ((LocationResult) -> Unit) -> Unit): LocationResult =
        suspendCancellableCoroutine { cont ->
            mainHandler.post {
                block { result ->
                    if (cont.isActive) cont.resume(result)
                }
            }
        }

    private suspend fun updateLastLocationAt(db: GuardianDatabase, recordedAt: Long) {
        val dao = db.deviceStatusDao()
        val deviceId = DeviceIdentity.getDeviceId(applicationContext)
        val current = dao.get(deviceId) ?: DeviceStatusEntity(deviceId = deviceId)
        dao.upsert(
            current.copy(
                lastLocationAt = recordedAt,
                updatedAt = System.currentTimeMillis()
            )
        )
    }

    companion object {
        const val TASK_NAME = "location_check"
        const val LOCATION_TIMEOUT_MS = 30_000L

        /** 进程内互斥：防止周期任务与手动触发并发执行 */
        private val runningMutex = Mutex()
    }
}
