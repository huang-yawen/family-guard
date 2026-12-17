package com.familyguardian.app

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import com.familyguardian.app.background.BatteryMonitor
import com.familyguardian.app.background.DeviceIdentity
import com.familyguardian.app.background.WorkScheduler
import com.familyguardian.app.data.GuardianDatabase
import com.familyguardian.app.data.UploadStatus
import com.familyguardian.app.location.CachePolicy
import com.familyguardian.app.location.LocationProviderFactory
import com.familyguardian.app.location.LocationResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 阶段一验证页：定位能力 Demo。
 *
 * 职责（刻意保持轻量，业务逻辑全部在 location 包中）：
 * - 运行时申请定位权限；
 * - 展示权限/系统定位开关/三个 Provider 的可用性；
 * - 读取系统缓存位置、发起一次主动定位；
 * - 展示定位结果（经纬度、精度、时间、来源、缓存标记、耗时）与失败原因。
 *
 * 阶段一不包含：后台定位、WorkManager、Room、上传、React Native。
 */
class MainActivity : Activity() {

    private lateinit var tvStatusPermission: TextView
    private lateinit var tvStatusLocation: TextView
    private lateinit var tvStatusProviders: TextView
    private lateinit var tvResult: TextView
    private lateinit var tvLog: TextView
    private lateinit var tvPhase2Status: TextView

    /** 界面协程作用域（纯 Activity 无 lifecycleScope，自管并在 onDestroy 取消） */
    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    /** 单次主动定位超时：30 秒，超时即熔断，不重试 */
    private val locationTimeoutMs = 30_000L

    private val timeFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
    private val logLines = ArrayDeque<String>()

    private val requiredPermissions = arrayOf(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvStatusPermission = findViewById(R.id.tvStatusPermission)
        tvStatusLocation = findViewById(R.id.tvStatusLocation)
        tvStatusProviders = findViewById(R.id.tvStatusProviders)
        tvResult = findViewById(R.id.tvResult)
        tvLog = findViewById(R.id.tvLog)
        tvPhase2Status = findViewById(R.id.tvPhase2Status)

        findViewById<Button>(R.id.btnRequestPermission).setOnClickListener { requestLocationPermissions() }
        findViewById<Button>(R.id.btnReadCache).setOnClickListener { readCachedLocation() }
        findViewById<Button>(R.id.btnGetLocation).setOnClickListener { requestOneShotLocation() }

        // 阶段二：立即触发后台任务（验证用，周期任务本身由 WorkScheduler 调度）
        findViewById<Button>(R.id.btnRunLocationCheck).setOnClickListener {
            triggerPhase2Task("立即执行位置检查任务") { WorkScheduler.runLocationCheckNow(this) }
        }
        findViewById<Button>(R.id.btnRunHeartbeat).setOnClickListener {
            triggerPhase2Task("立即记录心跳任务") { WorkScheduler.runHeartbeatNow(this) }
        }
        findViewById<Button>(R.id.btnRunUpload).setOnClickListener {
            triggerPhase2Task("立即尝试批量上传（需网络）") { WorkScheduler.runUploadNow(this) }
        }

        appendLog("应用启动：minSdk=24 targetSdk=36，Provider=AndroidLocationManager 基线")
    }

    override fun onDestroy() {
        uiScope.cancel()
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
        refreshPhase2Status()
    }

    // ------------------------------------------------------------------
    // 阶段二状态（电量 / 心跳 / 最后定位 / 待上传队列）
    // ------------------------------------------------------------------

    private fun refreshPhase2Status() {
        val db = GuardianDatabase.get(this)
        val deviceId = DeviceIdentity.getDeviceId(this)
        uiScope.launch {
            try {
                val status = db.deviceStatusDao().get(deviceId)
                val pending = db.locationDao().countByStatus(UploadStatus.PENDING)
                val uploaded = db.locationDao().countByStatus(UploadStatus.UPLOADED)
                val failed = db.locationDao().countByStatus(UploadStatus.FAILED)
                val total = db.locationDao().countAll()
                val battery = BatteryMonitor.read(this@MainActivity)

                val lines = buildString {
                    appendLine("电量：${battery.level}%${if (battery.isCharging) "（充电中）" else ""}")
                    appendLine("最后心跳：${formatTime(status?.lastHeartbeatAt ?: 0L)}")
                    appendLine("最后定位：${formatTime(status?.lastLocationAt ?: 0L)}")
                    appendLine("最后上传：${formatTime(status?.lastUploadAt ?: 0L)}")
                    appendLine(
                        "位置队列：待上传 $pending / 已上传 $uploaded / 永久失败 $failed / 共 $total 条"
                    )
                    append("上传地址：${if (com.familyguardian.app.upload.UploadConfig.isConfigured()) "已配置" else "未配置"}")
                }
                tvPhase2Status.text = lines
            } catch (e: Exception) {
                tvPhase2Status.text = "后台状态读取失败：${e.message}"
            }
        }
    }

    private fun formatTime(ts: Long): String {
        if (ts <= 0L) return "无"
        return timeFormat.format(Date(ts))
    }

    /** 触发后台任务并延迟刷新状态（任务在 WorkManager 线程执行，完成后状态才会变化） */
    private fun triggerPhase2Task(label: String, work: () -> Unit) {
        appendLog("触发：$label")
        work()
        uiScope.launch {
            kotlinx.coroutines.delay(3_000)
            refreshPhase2Status()
        }
    }

    // ------------------------------------------------------------------
    // 权限
    // ------------------------------------------------------------------

    private fun hasLocationPermission(): Boolean {
        return requiredPermissions.any {
            checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun requestLocationPermissions() {
        if (hasLocationPermission()) {
            appendLog("权限已具备，无需重复申请")
            refreshStatus()
            return
        }
        appendLog("发起定位权限申请（fine + coarse）")
        requestPermissions(requiredPermissions, REQ_LOCATION_PERMISSIONS)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_LOCATION_PERMISSIONS) return

        val granted = hasLocationPermission()
        if (granted) {
            appendLog("权限申请结果：已授予")
            Toast.makeText(this, "定位权限已授予", Toast.LENGTH_SHORT).show()
        } else {
            // 权限被拒绝：明确展示，不静默失败，不重复弹窗打扰用户
            val deniedDetail = permissions.asList().zip(grantResults.asList()).joinToString { (p, r) ->
                "${p.substringAfterLast('.')}=${if (r == PackageManager.PERMISSION_GRANTED) "GRANTED" else "DENIED"}"
            }
            appendLog("权限申请结果：被拒绝（reason=$deniedDetail）")
            Toast.makeText(this, "未授予定位权限，无法获取位置", Toast.LENGTH_LONG).show()
        }
        refreshStatus()
    }

    // ------------------------------------------------------------------
    // 状态刷新
    // ------------------------------------------------------------------

    private fun refreshStatus() {
        tvStatusPermission.text = if (hasLocationPermission()) {
            getString(R.string.status_permission_granted)
        } else {
            getString(R.string.status_permission_denied)
        }

        val provider = LocationProviderFactory.selectAvailable(this)
        val availability = provider.checkAvailability()
        tvStatusLocation.text = if (availability.available) {
            getString(R.string.status_location_on)
        } else if (availability.reason?.contains("关闭") == true) {
            getString(R.string.status_location_off)
        } else {
            "定位服务：${availability.reason ?: "未知"}"
        }

        // 三个 Provider 的可用性快照（仅探测，不发起定位）
        val snapshot = LocationProviderFactory.availabilitySnapshot(this)
        tvStatusProviders.text = snapshot.joinToString("\n") { (type, avail) ->
            val mark = if (avail.available) "可用" else "不可用"
            "· $type：$mark${avail.reason?.let { "（$it）" } ?: ""}"
        }
    }

    // ------------------------------------------------------------------
    // 缓存位置读取
    // ------------------------------------------------------------------

    private fun readCachedLocation() {
        if (!ensurePermission()) return
        appendLog("读取系统缓存位置…")
        val provider = LocationProviderFactory.selectAvailable(this)
        provider.getLastLocation { result -> onLocationResult(result, "缓存读取") }
    }

    // ------------------------------------------------------------------
    // 单次主动定位
    // ------------------------------------------------------------------

    private fun requestOneShotLocation() {
        if (!ensurePermission()) return
        appendLog("发起一次主动定位（均衡精度，超时 ${locationTimeoutMs / 1000}s，不重试）…")
        val provider = LocationProviderFactory.selectAvailable(this)
        provider.getCurrentLocation(locationTimeoutMs) { result ->
            onLocationResult(result, "主动定位")
        }
    }

    private fun ensurePermission(): Boolean {
        if (hasLocationPermission()) return true
        appendLog("操作被拦截：定位权限未授予")
        Toast.makeText(this, "请先申请定位权限", Toast.LENGTH_SHORT).show()
        refreshStatus()
        return false
    }

    // ------------------------------------------------------------------
    // 结果渲染
    // ------------------------------------------------------------------

    /** 统一处理成功/失败结果：展示 + 日志 + Logcat，禁止静默吞掉失败 */
    private fun onLocationResult(result: LocationResult, action: String) {
        when (result) {
            is LocationResult.Success -> {
                val now = System.currentTimeMillis()
                val ageMs = now - result.recordedAtMs
                val fresh = CachePolicy.isFresh(result.recordedAtMs, result.accuracyMeters)
                val lines = buildString {
                    appendLine("${getString(R.string.label_longitude)}：%.6f".format(result.longitude))
                    appendLine("${getString(R.string.label_latitude)}：%.6f".format(result.latitude))
                    appendLine("${getString(R.string.label_accuracy)}：${result.accuracyMeters} m")
                    appendLine("${getString(R.string.label_recorded_at)}：${timeFormat.format(Date(result.recordedAtMs))}")
                    appendLine("${getString(R.string.label_age)}：${formatAge(ageMs)}（新鲜度=${if (fresh) "可复用" else "过旧/精度不足"}）")
                    appendLine("${getString(R.string.label_provider)}：${result.source.label} / ${result.provider}")
                    appendLine("${getString(R.string.label_cached)}：${if (result.isCached) "是（缓存）" else "否（新定位）"}")
                    appendLine("${getString(R.string.label_elapsed)}：${result.elapsedMs} ms")
                }
                tvResult.text = lines
                appendLog(
                    "$action 成功：lat=%.6f lon=%.6f acc=%.0fm cached=${result.isCached} elapsed=${result.elapsedMs}ms"
                        .format(result.latitude, result.longitude, result.accuracyMeters)
                )
                Log.i(TAG, "$action success: $result")
            }

            is LocationResult.Failure -> {
                tvResult.text = buildString {
                    appendLine("${getString(R.string.label_failure)}：${result.reason.userMessage}")
                    appendLine("原因详情：${result.reason} / ${result.detail}")
                    appendLine("${getString(R.string.label_provider)}：${result.source.label}")
                    appendLine("${getString(R.string.label_elapsed)}：${result.elapsedMs} ms")
                }
                appendLog("$action 失败：${result.reason}（${result.detail}）耗时=${result.elapsedMs}ms")
                Log.w(TAG, "$action failed: $result")
            }
        }
        refreshStatus()
    }

    private fun formatAge(ageMs: Long): String {
        val seconds = ageMs / 1000
        return when {
            seconds < 60 -> "${seconds}s"
            seconds < 3600 -> "${seconds / 60}m${seconds % 60}s"
            seconds < 86400 -> "${seconds / 3600}h${(seconds % 3600) / 60}m"
            else -> "${seconds / 86400}d${(seconds % 86400) / 3600}h"
        }
    }

    private fun appendLog(message: String) {
        val line = "[${timeFormat.format(Date())}] $message"
        Log.i(TAG, line)
        logLines.addLast(line)
        while (logLines.size > MAX_LOG_LINES) logLines.removeFirst()
        tvLog.text = logLines.joinToString("\n")
    }

    companion object {
        private const val TAG = "FamilyGuardian"
        private const val REQ_LOCATION_PERMISSIONS = 1001
        private const val MAX_LOG_LINES = 50
    }
}
