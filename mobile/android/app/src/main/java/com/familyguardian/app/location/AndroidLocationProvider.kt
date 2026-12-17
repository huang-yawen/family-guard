package com.familyguardian.app.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Android 原生 LocationManager 实现（阶段一基线 Provider）。
 *
 * 低功耗策略：
 * - getLastLocation()：只读系统缓存，不产生额外功耗；
 * - getCurrentLocation()：使用 Criteria.ACCURACY_BALANCED（均衡精度），
 *   由系统选择网络/融合通道，避免默认拉起 GPS 高精度；
 * - 单次请求 + 超时熔断，超时即返回，绝不重试轮询；
 * - 不持有 WakeLock，监听器用完即注销（含超时路径）。
 *
 * 已知限制（需真机验证，见 README「待真机验证」）：
 * - getCurrentLocation(CancellationSignal) 需 API 30+；API 24~29 走
 *   requestSingleUpdate 兼容路径（该 API 在 API 30+ 已废弃，仅作老设备回退）；
 * - 不同 ROM 对 getLastKnownLocation 的缓存保留时间不一致；
 * - 华为 EMUI/HarmonyOS 后台限制不同，阶段二接入 WorkManager 后需实测。
 */
class AndroidLocationProvider(context: Context) : LocationProvider {

    override val source: LocationSource = LocationSource.ANDROID_LOCATION_MANAGER

    private val appContext: Context = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun lm(): LocationManager =
        appContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager

    private fun hasLocationPermission(): Boolean {
        val fine = appContext.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = appContext.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun isProviderEnabledSafe(lm: LocationManager, provider: String): Boolean = try {
        lm.isProviderEnabled(provider)
    } catch (_: Exception) {
        false
    }

    private fun isLocationEnabled(): Boolean {
        val manager = lm()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            manager.isLocationEnabled
        } else {
            @Suppress("DEPRECATION")
            manager.allProviders.any { isProviderEnabledSafe(manager, it) }
        }
    }

    override fun checkAvailability(): ProviderAvailability {
        if (!hasLocationPermission()) return ProviderAvailability(false, "定位权限未授予")
        if (!isLocationEnabled()) return ProviderAvailability(false, "系统定位服务已关闭")
        val manager = lm()
        if (!manager.allProviders.any { isProviderEnabledSafe(manager, it) }) {
            return ProviderAvailability(false, "没有可用的定位通道")
        }
        return ProviderAvailability(true, null)
    }

    // ------------------------------------------------------------------
    // 缓存位置读取（零功耗）
    // ------------------------------------------------------------------

    @SuppressLint("MissingPermission") // 调用前已校验权限
    override fun getLastLocation(callback: (LocationResult) -> Unit) {
        val start = System.currentTimeMillis()
        if (!hasLocationPermission()) {
            callback(fail(FailureReason.PERMISSION_DENIED, "定位权限未授予", start))
            return
        }
        // 定位服务关闭时明确报告，避免与「无缓存」混淆
        if (!isLocationEnabled()) {
            callback(fail(FailureReason.LOCATION_DISABLED, "系统定位服务已关闭", start))
            return
        }

        val manager = lm()
        val candidates = mutableListOf<Location>()
        for (provider in manager.allProviders) {
            try {
                @Suppress("MissingPermission")
                val loc = manager.getLastKnownLocation(provider)
                if (loc != null) candidates.add(loc)
            } catch (_: SecurityException) {
                // 单个通道权限异常时跳过，不影响其他通道
            } catch (_: Exception) {
                // 某些 ROM 在 provider 不存在时抛异常，忽略
            }
        }

        val newest = candidates.maxByOrNull { it.time }
        if (newest == null) {
            callback(fail(FailureReason.NO_CACHED_LOCATION, "系统无任何缓存位置", start))
            return
        }
        callback(success(newest, isCached = true, start = start))
    }

    // ------------------------------------------------------------------
    // 单次主动定位（均衡精度 + 超时熔断）
    // ------------------------------------------------------------------

    @SuppressLint("MissingPermission")
    override fun getCurrentLocation(timeoutMs: Long, callback: (LocationResult) -> Unit) {
        val start = System.currentTimeMillis()
        val availability = checkAvailability()
        if (!availability.available) {
            val reason = when {
                availability.reason?.contains("权限") == true -> FailureReason.PERMISSION_DENIED
                availability.reason?.contains("关闭") == true -> FailureReason.LOCATION_DISABLED
                else -> FailureReason.PROVIDER_UNAVAILABLE
            }
            callback(fail(reason, availability.reason ?: "unavailable", start))
            return
        }

        val manager = lm()
        val delivered = AtomicBoolean(false)

        // 均衡精度候选顺序（低功耗优先）：
        // 1) fused / network 等低功耗通道优先；
        // 2) 其他已启用通道次之；
        // 3) GPS 仅作最后回退（单次请求，非常驻）；
        // 注：LocationManager.Criteria 没有 "BALANCED" 档位（那是 Fused Location 的概念），
        // 因此这里不使用 Criteria，改为显式排序，行为更可预期。
        // fused 通道名从 API 31 起有常量 LocationManager.FUSED_PROVIDER，
        // 为兼容 minSdk 24 使用字面量（部分 ROM 更早即提供 "fused"）
        val preferredFirst = listOf("fused", LocationManager.NETWORK_PROVIDER)
        val excluded = setOf(LocationManager.PASSIVE_PROVIDER) // passive 不会主动产生单次定位
        val enabled: List<String> = manager.allProviders.filter { isProviderEnabledSafe(manager, it) }
        val providerNames: List<String> = buildList {
            addAll(preferredFirst.filter { it in enabled })
            addAll(enabled.filter { it !in preferredFirst && it !in excluded && it != LocationManager.GPS_PROVIDER })
            // GPS 最后回退
            if (LocationManager.GPS_PROVIDER in enabled) add(LocationManager.GPS_PROVIDER)
        }.distinct()
        if (providerNames.isEmpty()) {
            callback(fail(FailureReason.PROVIDER_UNAVAILABLE, "无已启用的定位通道", start))
            return
        }

        // 当前活跃监听器：超时或成功后统一注销，避免残留回调造成持续耗电
        var activeListener: LocationListener? = null

        fun finish(result: LocationResult) {
            if (!delivered.compareAndSet(false, true)) return
            mainHandler.removeCallbacksAndMessages(null)
            activeListener?.let {
                try {
                    manager.removeUpdates(it)
                } catch (_: Exception) {
                }
            }
            activeListener = null
            callback(result)
        }

        fun finishWithLocation(location: Location) {
            finish(success(location, isCached = false, start = start))
        }

        val timeoutRunnable = Runnable {
            finish(fail(FailureReason.TIMEOUT, "超过 ${timeoutMs}ms 未返回", start))
        }
        mainHandler.postDelayed(timeoutRunnable, timeoutMs)

        // ---- API 30+：getCurrentLocation(CancellationSignal)，候选通道依次尝试 ----
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val cancellation = CancellationSignal()
            var pending = providerNames.size
            val fallbackStarted = AtomicBoolean(false)

            fun startListenerFallback() {
                if (fallbackStarted.getAndSet(true) || delivered.get()) return
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) = finishWithLocation(location)

                    @Deprecated("Deprecated in Java")
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                    override fun onProviderEnabled(provider: String) {}
                    override fun onProviderDisabled(provider: String) {}
                }
                activeListener = listener
                val name = providerNames.firstOrNull { isProviderEnabledSafe(manager, it) }
                if (name == null) {
                    finish(fail(FailureReason.PROVIDER_UNAVAILABLE, "回退路径无可用通道", start))
                    return
                }
                try {
                    manager.requestSingleUpdate(name, listener, Looper.getMainLooper())
                } catch (e: SecurityException) {
                    finish(fail(FailureReason.PERMISSION_DENIED, e.message ?: "SecurityException", start))
                } catch (e: Exception) {
                    finish(fail(FailureReason.UNKNOWN, e.message ?: e.javaClass.simpleName, start))
                }
            }

            for (name in providerNames) {
                try {
                    // API 30+ 签名需要 Executor；使用主线程 Executor 保证回调在主线程
                    manager.getCurrentLocation(name, cancellation, appContext.mainExecutor) { loc: Location? ->
                        if (loc != null) {
                            cancellation.cancel()
                            finishWithLocation(loc)
                        } else {
                            pending -= 1
                            // 所有通道都直接返回空：回退到监听器单次请求再试一次
                            if (pending <= 0 && !delivered.get()) startListenerFallback()
                        }
                    }
                } catch (_: SecurityException) {
                    pending -= 1
                    if (pending <= 0 && !delivered.get()) startListenerFallback()
                } catch (_: Exception) {
                    pending -= 1
                    if (pending <= 0 && !delivered.get()) startListenerFallback()
                }
            }
            return
        }

        // ---- API 24~29：requestSingleUpdate 兼容路径 ----
        val legacyListener = object : LocationListener {
            override fun onLocationChanged(location: Location) = finishWithLocation(location)

            @Deprecated("Deprecated in Java")
            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
        }
        activeListener = legacyListener
        try {
            manager.requestSingleUpdate(providerNames.first(), legacyListener, Looper.getMainLooper())
        } catch (e: SecurityException) {
            finish(fail(FailureReason.PERMISSION_DENIED, e.message ?: "SecurityException", start))
        } catch (e: Exception) {
            finish(fail(FailureReason.UNKNOWN, e.message ?: e.javaClass.simpleName, start))
        }
    }

    // ------------------------------------------------------------------
    // 结果封装
    // ------------------------------------------------------------------

    private fun success(location: Location, isCached: Boolean, start: Long): LocationResult.Success {
        return LocationResult.Success(
            latitude = location.latitude,
            longitude = location.longitude,
            accuracyMeters = location.accuracy,
            recordedAtMs = location.time,
            provider = location.provider ?: "unknown",
            isCached = isCached,
            elapsedMs = System.currentTimeMillis() - start,
            source = this.source
        )
    }

    private fun fail(reason: FailureReason, detail: String, start: Long): LocationResult.Failure {
        return LocationResult.Failure(
            reason = reason,
            detail = detail,
            elapsedMs = System.currentTimeMillis() - start,
            source = this.source
        )
    }
}
