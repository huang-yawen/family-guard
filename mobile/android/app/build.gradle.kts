plugins {
    id("com.android.application")
    // AGP 9 内置 Kotlin 支持，无需（也不允许）再应用 kotlin-android 插件
}

android {
    namespace = "com.familyguardian.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.familyguardian.app"
        minSdk = 24        // 覆盖较老的华为机型；实际兼容性需真机验证
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0-phase1"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// 阶段一刻意不引入任何第三方依赖（无 appcompat / 地图 / 定位 SDK），
// 保证最小可构建、最小安装包，并验证纯原生 LocationManager 基线。
dependencies {
}
