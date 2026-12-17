plugins {
    id("com.android.application")
    // AGP 9 内置 Kotlin 支持，无需（也不允许）再应用 kotlin-android 插件
    id("com.google.devtools.ksp")
}

android {
    namespace = "com.familyguardian.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.familyguardian.app"
        minSdk = 24        // 覆盖较老的华为机型；实际兼容性需真机验证
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0-phase2"

        // 默认不上传（空地址）；debug 包在下方覆盖为宿主机测试地址
        buildConfigField("String", "LOCATION_UPLOAD_URL", "\"\"")
    }

    buildTypes {
        debug {
            // 阶段二验证用：指向宿主机测试服务（10.0.2.2 = 模拟器访问宿主机）。
            // 阶段三接入正式后端后替换；release 保持空地址 = 不上传。
            buildConfigField(
                "String",
                "LOCATION_UPLOAD_URL",
                "\"http://10.0.2.2:8080/api/locations/batch\""
            )
        }
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        // AGP 9 默认关闭 BuildConfig，此处显式开启（上传地址等构建期配置）
        buildConfig = true
    }
}

dependencies {
    // 阶段二：后台任务
    implementation("androidx.work:work-runtime-ktx:2.12.0")

    // 阶段二：本地数据库（Room，KSP 代码生成）
    implementation("androidx.room:room-runtime:2.8.5")
    implementation("androidx.room:room-ktx:2.8.5")
    ksp("androidx.room:room-compiler:2.8.5")
}
