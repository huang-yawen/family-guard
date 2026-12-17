package com.familyguardian.app.background

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager

/**
 * 电量监测（阶段二）。
 * 读取系统粘性广播 ACTION_BATTERY_CHANGED：无需注册监听、无权限要求、零功耗，
 * 每次按需读取即可满足"记录电量 + 低电量告警（阶段五）"的需求。
 */
data class BatteryInfo(
    /** 电量百分比 0~100，未知为 -1 */
    val level: Int,
    val isCharging: Boolean
)

object BatteryMonitor {

    fun read(context: Context): BatteryInfo {
        // 粘性广播：registerReceiver(null, ...) 只读取当前值，不注册任何接收器
        val intent: Intent? = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        if (intent == null) return BatteryInfo(-1, false)

        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL

        val percent = if (level >= 0 && scale > 0) {
            ((level * 100f) / scale).toInt()
        } else {
            -1
        }
        return BatteryInfo(percent, charging)
    }
}
