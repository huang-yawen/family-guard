package com.familyguardmobile.nativebridge

import android.content.Context
import android.provider.Settings
import java.util.UUID

/**
 * 本地设备标识（与阶段二 DeviceIdentity 语义一致）：
 * 基于 ANDROID_ID 生成稳定本机 ID，不引入任何需要额外权限的标识方案，
 * 代码中不出现任何硬编码密钥。
 */
object DeviceIdentity {

    @Volatile
    private var cached: String? = null

    fun getDeviceId(context: Context): String {
        cached?.let { return it }
        synchronized(this) {
            cached?.let { return it }
            val androidId = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ANDROID_ID
            )
            val id = if (androidId.isNullOrBlank() || androidId == "9774d56d682e549c") {
                "local-${UUID.randomUUID()}"
            } else {
                "local-$androidId"
            }
            cached = id
            return id
        }
    }
}
