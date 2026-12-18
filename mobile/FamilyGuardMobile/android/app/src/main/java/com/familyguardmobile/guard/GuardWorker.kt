package com.familyguardmobile.guard

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.familyguardmobile.nativebridge.DeviceIdentity
import com.familyguardmobile.nativebridge.GuardianNativeModule
import com.familyguardmobile.nativebridge.LocationHelper
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/**
 * 周期守护 Worker（阶段四 RN 端轻量实现）：
 * 定位（缓存优先 15min/≤500m，过期单次主动 30s 熔断）→ 批量上传（event_id 幂等）→ 状态上报。
 *
 * 与阶段二原生 App 的差异（如实说明）：
 * - 阶段二原生 App 用 Room 做待上传队列；本 Worker 无 Room（避免 RN 工程引入 KSP/Schema），
 *   单轮失败只记录状态，由下一周期自然重试（约 30 分钟），仍然没有无限快速重试；
 * - 网络约束已由 WorkManager 保证，离线时任务不会启动。
 */
class GuardWorker(appContext: Context, params: WorkerParameters) : Worker(appContext, params) {

    override fun doWork(): Result {
        val ctx = applicationContext
        val prefs = ctx.getSharedPreferences(GuardianNativeModule.PREFS_NAME, Context.MODE_PRIVATE)
        val token = prefs.getString(GuardianNativeModule.KEY_TOKEN, "") ?: ""
        val apiBase = (prefs.getString(GuardianNativeModule.KEY_API_BASE, "") ?: "")
            .ifBlank { DEFAULT_API_BASE }

        if (token.isBlank()) {
            record(prefs, "未登录，跳过本轮")
            return Result.success()
        }

        val deviceId = DeviceIdentity.getDeviceId(ctx)

        // 1) 定位（缓存优先，单次 30s 熔断）
        val outcome = LocationHelper.acquireBlocking(ctx, LocationHelper.DEFAULT_TIMEOUT_MS)
        val fix = when (outcome) {
            is LocationHelper.FixOutcome.Ok -> outcome.fix
            is LocationHelper.FixOutcome.Err -> {
                record(prefs, "定位失败：${outcome.message}")
                return Result.success()
            }
        }

        // 2) 上传位置（batchId + eventId 幂等）
        val uploadMsg = try {
            val (code, body) = postJson(
                "$apiBase/api/locations/batch",
                token,
                batchBody(deviceId, fix),
            )
            when (code) {
                200, 201 -> "位置上传成功"
                401 -> "位置上传失败：登录已过期"
                409 -> "位置上传失败：设备未绑定家庭"
                else -> "位置上传失败 HTTP $code ${body.take(80)}"
            }
        } catch (e: Exception) {
            "位置上传失败（网络）：${e.message?.take(60) ?: "unknown"}"
        }

        // 3) 上报设备状态（电量/充电）
        val statusMsg = try {
            val battery = readBattery(ctx)
            val (code, _) = postJson(
                "$apiBase/api/devices/$deviceId/status",
                token,
                statusBody(battery, fix.recordedAt),
            )
            if (code in 200..299) "状态已上报" else "状态上报失败 HTTP $code"
        } catch (e: Exception) {
            "状态上报失败（网络）：${e.message?.take(60) ?: "unknown"}"
        }

        record(prefs, "$uploadMsg；$statusMsg")
        return Result.success()
    }

    // ---------- 构造与 IO ----------

    private fun batchBody(deviceId: String, fix: LocationHelper.NativeFix): String {
        val record = JSONObject().apply {
            put("eventId", UUID.randomUUID().toString())
            put("latitude", fix.latitude)
            put("longitude", fix.longitude)
            put(
                "accuracyMeters",
                fix.accuracyMeters ?: JSONObject.NULL,
            )
            put("recordedAt", fix.recordedAt)
            put("isCached", fix.isCached)
            put("source", fix.provider)
        }
        return JSONObject().apply {
            put("deviceId", deviceId)
            put("batchId", UUID.randomUUID().toString())
            put("records", JSONArray().put(record))
        }.toString()
    }

    private fun statusBody(battery: Pair<Int, Boolean>, recordedAt: Long): String =
        JSONObject().apply {
            put("batteryLevel", battery.first)
            put("isCharging", battery.second)
            put("recordedAt", recordedAt)
        }.toString()

    private fun postJson(url: String, token: String, body: String): Pair<Int, String> {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return code to text
        } finally {
            conn.disconnect()
        }
    }

    private fun readBattery(ctx: Context): Pair<Int, Boolean> {
        val intent = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            ?: return -1 to false
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        val percent = if (level >= 0 && scale > 0) ((level * 100f) / scale).toInt() else -1
        return percent to charging
    }

    private fun record(prefs: android.content.SharedPreferences, message: String) {
        prefs.edit()
            .putLong(GuardianNativeModule.KEY_GUARD_LAST_RUN, System.currentTimeMillis())
            .putString(GuardianNativeModule.KEY_GUARD_LAST_STATUS, message)
            .apply()
        // 同时打进 logcat，便于 adb logcat 取证
        android.util.Log.i(TAG, "guard run: $message")
    }

    companion object {
        private const val TAG = "GuardWorker"
        /** JS 侧会用 config.API_BASE 覆盖；此处兜底与阶段二 debug 一致 */
        private const val DEFAULT_API_BASE = "http://10.0.2.2:8080"
    }
}
