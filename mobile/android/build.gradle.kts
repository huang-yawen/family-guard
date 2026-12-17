// Family Guardian Android 根构建脚本
// 版本选择依据（2026-12 实测环境）：
// - 本机 JDK 25 -> 需要 Gradle 9.x（Gradle 8.x 不支持在 Java 25 上运行）
// - AGP 9.5.3 为当前 Maven 上的最新稳定版
// - AGP 9 起 Kotlin 改为内置支持，不再单独声明 kotlin-android 插件
plugins {
    id("com.android.application") version "9.5.3" apply false
    // KSP 2.x 起与 Kotlin 版本解耦（2.3.16 为 2026-12 最新稳定版），用于 Room 代码生成
    id("com.google.devtools.ksp") version "2.3.16" apply false
}
