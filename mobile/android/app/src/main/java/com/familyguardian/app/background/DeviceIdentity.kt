package com.familyguardian.app.background

import android.content.Context
import android.provider.Settings

/**
 * 本地设备标识。
 * 阶段二使用 ANDROID_ID 生成稳定的本机伪设备 ID（阶段四绑定服务端设备后改用服务端 ID）。
 * 不引入任何需要额外权限的标识方案。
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
            ) ?: "unknown"
            // ANDROID_ID 可能为 null/全0，兜底使用随机 ID（仅本地使用）
            val id = if (androidId.isNullOrBlank() || androidId == "9774d56d682e549c") {
                "local-${java.util.UUID.randomUUID()}"
            } else {
                "local-$androidId"
            }
            cached = id
            return id
        }
    }
}
