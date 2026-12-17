package com.familyguardian.app.location

import android.content.Context

/**
 * 定位 Provider 工厂：统一创建与降级选择。
 *
 * 降级策略（阶段一已实现框架，实际降级在阶段五接入 HMS/GMS 后生效）：
 * 1. 按调用方指定的优先级顺序尝试；
 * 2. 逐个调用 checkAvailability()；
 * 3. 返回第一个可用的实现；全部不可用时回退到 AndroidLocationManager
 *    （系统原生定位几乎总是存在，最终兜底）。
 *
 * 禁止在业务代码中直接 new 某个厂商 Provider —— 必须经过本工厂，
 * 以便统一降级逻辑与后续可替换性。
 */
object LocationProviderFactory {

    /** 定位实现类型（新增实现必须在此登记） */
    enum class ProviderType { ANDROID, HMS, GOOGLE }

    /** 默认优先级：阶段一仅原生可用；阶段五可按设备能力调整为 HMS/GOOGLE 优先 */
    val DEFAULT_PRIORITY: List<ProviderType> = listOf(
        ProviderType.ANDROID,
        ProviderType.HMS,
        ProviderType.GOOGLE
    )

    /**
     * 创建指定类型的 Provider 实现。
     * @throws IllegalArgumentException 传入未登记的类型时抛出（编程错误，尽早暴露）
     */
    fun create(context: Context, type: ProviderType): LocationProvider {
        return when (type) {
            ProviderType.ANDROID -> AndroidLocationProvider(context)
            ProviderType.HMS -> HmsLocationProvider(context)
            ProviderType.GOOGLE -> GoogleLocationProvider(context)
        }
    }

    /**
     * 按优先级选择第一个真正可用的 Provider。
     * 注意：阶段一中 HMS/GMS 未集成，checkAvailability() 恒为 false，
     * 因此实际总会返回 AndroidLocationProvider —— 这是预期行为。
     */
    fun selectAvailable(context: Context, priority: List<ProviderType> = DEFAULT_PRIORITY): LocationProvider {
        val appContext = context.applicationContext
        for (type in priority) {
            val provider = create(appContext, type)
            if (provider.checkAvailability().available) return provider
        }
        // 兜底：原生 LocationManager（即使当前不可用也返回它，
        // 由其 checkAvailability() 向上层报告具体原因）
        return AndroidLocationProvider(appContext)
    }

    /** 获取所有实现的可用性快照，用于状态展示（不发起任何定位） */
    fun availabilitySnapshot(context: Context): List<Pair<ProviderType, ProviderAvailability>> {
        val appContext = context.applicationContext
        return ProviderType.entries.map { type ->
            type to create(appContext, type).checkAvailability()
        }
    }
}
