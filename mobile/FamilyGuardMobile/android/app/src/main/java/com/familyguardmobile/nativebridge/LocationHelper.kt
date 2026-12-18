package com.familyguardmobile.nativebridge

import android.content.Context
import com.familyguardmobile.location.CachePolicy
import com.familyguardmobile.location.LocationProvider
import com.familyguardmobile.location.LocationProviderFactory
import com.familyguardmobile.location.LocationResult
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 阻塞式单次定位（复用阶段一定位适配层与阶段二缓存策略）：
 * 1) 先读系统缓存（零功耗），缓存 15 分钟内且精度 ≤500m 直接复用；
 * 2) 缓存过期/缺失 → 主动定位一次，严格 timeoutMs 熔断，不重试；
 * 3) 结果统一转为 [FixOutcome]，不向调用方抛异常。
 *
 * 仅允许在非主线程调用（内部用 CountDownLatch 等待主线程回调）。
 */
object LocationHelper {

    const val DEFAULT_TIMEOUT_MS = 30_000L

    sealed class FixOutcome {
        data class Ok(val fix: NativeFix) : FixOutcome()
        data class Err(val code: String, val message: String) : FixOutcome()
    }

    data class NativeFix(
        val latitude: Double,
        val longitude: Double,
        val accuracyMeters: Double?,
        val recordedAt: Long,
        val isCached: Boolean,
        val provider: String,
        val source: String,
    )

    fun acquireBlocking(context: Context, timeoutMs: Long = DEFAULT_TIMEOUT_MS): FixOutcome {
        val appContext = context.applicationContext
        val provider = LocationProviderFactory.selectAvailable(appContext)
        val availability = provider.checkAvailability()
        if (!availability.available) {
            return FixOutcome.Err("E_AVAIL", availability.reason ?: "没有可用的定位通道")
        }

        // 1) 缓存读取（回调统一切主线程，短暂等待即可）
        val cached = awaitLastLocation(provider)
        if (cached is LocationResult.Success &&
            CachePolicy.isFresh(cached.recordedAtMs, cached.accuracyMeters)
        ) {
            return FixOutcome.Ok(cached.toFix(isCached = true))
        }

        // 2) 主动定位（单次，超时熔断）
        val active = awaitCurrentLocation(provider, timeoutMs)
        return when (active) {
            is LocationResult.Success -> FixOutcome.Ok(active.toFix(isCached = false))
            is LocationResult.Failure -> FixOutcome.Err(
                "E_LOC",
                "${active.reason.userMessage}（${active.detail}）",
            )
            null -> FixOutcome.Err("E_TIMEOUT", "定位超时，未在限定时间内返回结果")
        }
    }

    private fun awaitLastLocation(provider: LocationProvider): LocationResult? {
        val latch = CountDownLatch(1)
        var out: LocationResult? = null
        provider.getLastLocation { r ->
            out = r
            latch.countDown()
        }
        latch.await(5, TimeUnit.SECONDS)
        return out
    }

    private fun awaitCurrentLocation(
        provider: LocationProvider,
        timeoutMs: Long,
    ): LocationResult? {
        val latch = CountDownLatch(1)
        var out: LocationResult? = null
        provider.getCurrentLocation(timeoutMs) { r ->
            out = r
            latch.countDown()
        }
        // 比定位超时多留 5 秒余量，避免回调与超时竞争
        if (!latch.await(timeoutMs + 5_000, TimeUnit.MILLISECONDS)) {
            return null
        }
        return out
    }

    private fun LocationResult.Success.toFix(isCached: Boolean) = NativeFix(
        latitude = latitude,
        longitude = longitude,
        accuracyMeters = accuracyMeters.toDouble().takeIf { accuracyMeters > 0f },
        recordedAt = recordedAtMs,
        isCached = isCached,
        provider = provider,
        source = source.label,
    )
}
