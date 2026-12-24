plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val releaseKeystorePath = System.getenv("TIDE_KEYSTORE_PATH") ?: ""
val releaseKeystorePass = System.getenv("TIDE_KEYSTORE_PASS") ?: ""
val releaseKeyAlias = System.getenv("TIDE_KEY_ALIAS") ?: "tide"
val releaseKeyPass = System.getenv("TIDE_KEY_PASS") ?: releaseKeystorePass

android {
    namespace = "com.tide.xhs"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.tide.xhs.runner"
        minSdk = 26
        targetSdk = 34
        versionCode = 10500
        versionName = "1.5.0"
    }

    signingConfigs {
        if (releaseKeystorePath.isNotEmpty() && file(releaseKeystorePath).exists()) {
            create("release") {
                storeFile = file(releaseKeystorePath)
                storePassword = releaseKeystorePass
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPass
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (releaseKeystorePath.isNotEmpty() && file(releaseKeystorePath).exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
