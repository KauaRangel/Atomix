plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "online.atomix.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "online.atomix.tv"
        minSdk = 25
        targetSdk = 35
        versionCode = 4
        versionName = "0.2.1"

        buildConfigField(
            "String",
            "UPDATE_CHECK_URL",
            "\"https://api.github.com/repos/KauaRangel/Atomix/releases?per_page=10\"",
        )
    }

    signingConfigs {
        create("update") {
            // Keystore de sideload (Fire TV). Mesma chave em todo CI = atualização in-app funciona.
            val store = rootProject.file("keystore/atomix-tv.jks")
            if (store.exists()) {
                storeFile = store
                storePassword = "atomix-tv-update"
                keyAlias = "atomix-tv"
                keyPassword = "atomix-tv-update"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.getByName("update")
        }
        debug {
            // Mesmo applicationId e mesma assinatura do release → update sobrescreve o app instalado
            signingConfig = signingConfigs.getByName("update")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.leanback:leanback:1.0.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
