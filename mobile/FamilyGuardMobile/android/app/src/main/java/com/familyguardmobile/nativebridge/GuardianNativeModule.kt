package com.familyguardmobile.nativebridge

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.familyguardmobile.guard.GuardScheduler
import java.util.concurrent.Executors

/**
 * JS ↔ 原生桥接模块（阶段四）。
 *
 * 暴露能力：设备标识 / 单次定位（缓存优先）/ 电量 / 键值存储 / 周期守护调度。
 * 所有方法异步返回 Promise，不阻塞 RN JS 线程；异常一律走 promise.reject。
 */
class GuardianNativeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    /** 定位等阻塞操作放到独立单线程，避免占用原生模块线程 */
    private val executor = Executors.newSingleThreadExecutor()

    override fun getName(): String = NAME

    private fun prefs() =
        reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    // ---------- 设备与状态 ----------

    @ReactMethod
    fun getDeviceId(promise: Promise) {
        try {
            promise.resolve(DeviceIdentity.getDeviceId(reactContext))
        } catch (e: Throwable) {
            promise.reject("E_DEVICE", e.message, e)
        }
    }

    @ReactMethod
    fun getBattery(promise: Promise) {
        try {
            val intent: Intent? = reactContext.registerReceiver(
                null,
                IntentFilter(Intent.ACTION_BATTERY_CHANGED),
            )
            val map = Arguments.createMap()
            if (intent == null) {
                map.putInt("level", -1)
                map.putBoolean("isCharging", false)
            } else {
                val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
                val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
                val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                    status == BatteryManager.BATTERY_STATUS_FULL
                map.putInt(
                    "level",
                    if (level >= 0 && scale > 0) ((level * 100f) / scale).toInt() else -1,
                )
                map.putBoolean("isCharging", charging)
            }
            promise.resolve(map)
        } catch (e: Throwable) {
            promise.reject("E_BATTERY", e.message, e)
        }
    }

    // ---------- 定位 ----------

    @ReactMethod
    fun getLocationOnce(timeoutMs: Double, promise: Promise) {
        val timeout = timeoutMs.toLong().coerceIn(1_000L, 60_000L)
        executor.execute {
            try {
                when (val outcome = LocationHelper.acquireBlocking(reactContext, timeout)) {
                    is LocationHelper.FixOutcome.Ok -> promise.resolve(outcome.fix.toMap())
                    is LocationHelper.FixOutcome.Err -> promise.reject(outcome.code, outcome.message)
                }
            } catch (e: Throwable) {
                promise.reject("E_LOC", e.message, e)
            }
        }
    }

    // ---------- 键值存储（SharedPreferences，用于 token 等会话数据） ----------

    @ReactMethod
    fun getStorage(key: String, promise: Promise) {
        try {
            val v = prefs().getString(key, null)
            if (v == null) promise.resolve(null) else promise.resolve(v)
        } catch (e: Throwable) {
            promise.reject("E_STORAGE", e.message, e)
        }
    }

    @ReactMethod
    fun setStorage(key: String, value: String, promise: Promise) {
        try {
            prefs().edit().putString(key, value).apply()
            promise.resolve(null)
        } catch (e: Throwable) {
            promise.reject("E_STORAGE", e.message, e)
        }
    }

    // ---------- 周期守护（WorkManager） ----------

    @ReactMethod
    fun startGuard(intervalMinutes: Double, promise: Promise) {
        executor.execute {
            try {
                val minutes = intervalMinutes.toLong().coerceIn(15L, 24 * 60L)
                GuardScheduler.schedule(reactContext, minutes)
                val map = Arguments.createMap()
                map.putBoolean("scheduled", true)
                map.putString("message", "守护已启动：约每 $minutes 分钟一轮（受系统调度影响，非精确定时）")
                promise.resolve(map)
            } catch (e: Throwable) {
                promise.reject("E_GUARD", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopGuard(promise: Promise) {
        executor.execute {
            try {
                val cancelled = GuardScheduler.cancel(reactContext)
                val map = Arguments.createMap()
                map.putInt("cancelled", cancelled)
                promise.resolve(map)
            } catch (e: Throwable) {
                promise.reject("E_GUARD", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getGuardStatus(promise: Promise) {
        executor.execute {
            try {
                val p = prefs()
                val map = Arguments.createMap()
                map.putInt("scheduled", GuardScheduler.scheduledCount(reactContext))
                val lastRun = p.getLong(KEY_GUARD_LAST_RUN, 0L)
                map.putDouble("lastRunAt", if (lastRun > 0) lastRun.toDouble() else 0.0)
                val lastStatus = p.getString(KEY_GUARD_LAST_STATUS, null)
                if (lastStatus == null) map.putNull("lastStatus") else map.putString("lastStatus", lastStatus)
                promise.resolve(map)
            } catch (e: Throwable) {
                promise.reject("E_GUARD", e.message, e)
            }
        }
    }

    private fun LocationHelper.NativeFix.toMap(): WritableMap = Arguments.createMap().apply {
        putDouble("latitude", latitude)
        putDouble("longitude", longitude)
        if (accuracyMeters != null) putDouble("accuracyMeters", accuracyMeters) else putNull("accuracyMeters")
        // 毫秒时间戳 < 2^53，double 精确无损
        putDouble("recordedAt", recordedAt.toDouble())
        putBoolean("isCached", isCached)
        putString("provider", provider)
        putString("source", source)
    }

    companion object {
        const val NAME = "GuardianNative"
        const val PREFS_NAME = "fg_native"

        // 与 GuardWorker 共享的存储 key
        const val KEY_TOKEN = "fg_token"
        const val KEY_USERNAME = "fg_username"
        const val KEY_API_BASE = "fg_api_base"
        const val KEY_GUARD_LAST_RUN = "fg_guard_last_run"
        const val KEY_GUARD_LAST_STATUS = "fg_guard_last_status"
    }
}
