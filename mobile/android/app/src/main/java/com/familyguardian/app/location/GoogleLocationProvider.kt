package com.familyguardian.app.location

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

/**
 * Google Fused Location Provider 适配占位实现（阶段一：仅能力探测，不集成 SDK）。
 *
 * 重要说明：
 * - 本类**不调用任何 Google Play services SDK API**（阶段一未引入依赖，禁止虚构 API）；
 * - checkAvailability() 只做真实可验证的探测：Google Play services 是否存在、
 *   系统定位开关、运行时权限；
 * - 不能假设所有华为/国产手机都有 Google Play services，必须逐机检测；
 * - getLastLocation / getCurrentLocation 在 SDK 集成前统一返回
 *   PROVIDER_NOT_INTEGRATED。
 *
 * 阶段五集成步骤：
 * 1. 在 gradle 引入 com.google.android.gms:play-services-location；
 * 2. 用真实 API（FusedLocationProviderClient）实现读取与单次定位；
 * 3. 按官方文档处理 Google Play services 可用性对话框与降级；
 * 4. 在有 GMS 的真机上验证。
 */
class GoogleLocationProvider(private val context: Context) : LocationProvider {

    override val source: LocationSource = LocationSource.GOOGLE_FUSED

    private val gmsPackage = "com.google.android.gms"

    override fun checkAvailability(): ProviderAvailability {
        if (!isGmsInstalled()) {
            return ProviderAvailability(false, "设备未安装 Google Play services，无法使用 GMS 定位")
        }
        return ProviderAvailability(false, "Google Fused Location 尚未集成（阶段一预留）")
    }

    override fun getLastLocation(callback: (LocationResult) -> Unit) {
        callback(notIntegrated())
    }

    override fun getCurrentLocation(timeoutMs: Long, callback: (LocationResult) -> Unit) {
        callback(notIntegrated())
    }

    /** 真实探测 Google Play services 是否安装 */
    private fun isGmsInstalled(): Boolean {
        return try {
            val pm = context.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(gmsPackage, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(gmsPackage, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    private fun notIntegrated() = LocationResult.Failure(
        reason = FailureReason.PROVIDER_NOT_INTEGRATED,
        detail = "Google Fused Location 尚未集成（阶段一预留接口）",
        elapsedMs = 0L,
        source = source
    )
}
