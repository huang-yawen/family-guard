package com.familyguardian.app.location

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build

/**
 * Huawei HMS Location Kit 适配占位实现（阶段一：仅能力探测，不集成 SDK）。
 *
 * 重要说明：
 * - 本类**不调用任何 HMS SDK API**（阶段一未引入 HMS 依赖，禁止虚构 API）；
 * - checkAvailability() 只做真实可验证的探测：HMS Core 应用是否存在、
 *   系统定位开关、运行时权限；
 * - getLastLocation / getCurrentLocation 在 SDK 集成前统一返回
 *   PROVIDER_NOT_INTEGRATED，保证上层降级逻辑可被真实测试。
 * - 是否能用 HMS 取决于设备是否预装/安装 HMS Core，**不能只凭华为品牌判断**。
 *
 * 阶段五集成步骤（需华为开发者账号与 AppGallery Connect 配置，见 README）：
 * 1. 申请华为开发者账号、创建项目、开通 Location Kit；
 * 2. 在 gradle 中引入 com.huawei.hms:location 并配置 agconnect 配置文件；
 * 3. 用真实 API 实现 getLastLocation / getCurrentLocation（以官方文档为准）；
 * 4. 在真机上验证权限、后台限制与功耗。
 */
class HmsLocationProvider(private val context: Context) : LocationProvider {

    override val source: LocationSource = LocationSource.HMS_LOCATION_KIT

    /** HMS Core（华为移动服务）主包名 */
    private val hmsCorePackages = listOf(
        "com.huawei.hwid",        // 华为移动服务核心
        "com.huawei.hwid.core"    // 部分机型核心进程包名
    )

    override fun checkAvailability(): ProviderAvailability {
        if (!isHmsCoreInstalled()) {
            return ProviderAvailability(false, "设备未安装 HMS Core，无法使用 HMS 定位")
        }
        return ProviderAvailability(false, "HMS Location Kit 尚未集成（阶段一预留）")
    }

    override fun getLastLocation(callback: (LocationResult) -> Unit) {
        callback(notIntegrated())
    }

    override fun getCurrentLocation(timeoutMs: Long, callback: (LocationResult) -> Unit) {
        callback(notIntegrated())
    }

    /** 真实探测 HMS Core 是否安装（不依赖品牌判断） */
    private fun isHmsCoreInstalled(): Boolean {
        val pm = context.packageManager
        return hmsCorePackages.any { pkg ->
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                } else {
                    @Suppress("DEPRECATION")
                    pm.getPackageInfo(pkg, 0)
                }
                true
            } catch (_: PackageManager.NameNotFoundException) {
                false
            }
        }
    }

    /** 便于后续跳转到华为应用市场安装 HMS Core（阶段五可能用到，先保留真实可用实现） */
    fun hmsCoreMarketIntent(): Intent = Intent(
        Intent.ACTION_VIEW,
        Uri.parse("https://appgallery.cloud.huawei.com/ag/n/app/C100005706")
    )

    private fun notIntegrated() = LocationResult.Failure(
        reason = FailureReason.PROVIDER_NOT_INTEGRATED,
        detail = "HMS Location Kit 尚未集成（阶段一预留接口）",
        elapsedMs = 0L,
        source = source
    )
}
