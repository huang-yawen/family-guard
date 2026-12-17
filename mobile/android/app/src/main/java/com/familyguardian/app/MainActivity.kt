package com.familyguardian.app

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import com.familyguardian.app.location.CachePolicy
import com.familyguardian.app.location.LocationProviderFactory
import com.familyguardian.app.location.LocationResult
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

        findViewById<Button>(R.id.btnRequestPermission).setOnClickListener { requestLocationPermissions() }
        findViewById<Button>(R.id.btnReadCache).setOnClickListener { readCachedLocation() }
        findViewById<Button>(R.id.btnGetLocation).setOnClickListener { requestOneShotLocation() }

        appendLog("应用启动：minSdk=24 targetSdk=36，Provider=AndroidLocationManager 基线")
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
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
            appendLog("权限申请结果：被拒绝（reason=${
                permissions.zip(grantResults).joinToString { (p, r) ->
                    "${p.substringAfterLast('.')}=${if (r == PackageManager.PERMISSION_GRANTED) "GRANTED" else "DENIED"}"
                }
            }）")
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
