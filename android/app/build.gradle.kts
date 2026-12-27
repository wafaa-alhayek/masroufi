// «مصروفي» as one APK: the Python backend runs on the phone and the screens
// show in a WebView pointed at it. No server, no sign-in; the data stays here.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

android {
    namespace = "ps.masroufi"
    compileSdk = 34

    defaultConfig {
        applicationId = "ps.masroufi"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "0.1-trial"
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/bundle"))
}

chaquopy {
    defaultConfig {
        version = "3.12"
        pip {
            // pydantic-core is built for Android by build-pydantic-core.sh,
            // into android/wheels; nobody else publishes an Android build.
            options("--find-links", rootDir.resolve("wheels").path)
            install("pydantic==2.13.5")
            install("pydantic-core==2.46.5")
            // The repo's requirements.txt, minus uvicorn's native extras
            // (uvloop, httptools), which have no Android build.
            install("fastapi==0.115.6")
            install("uvicorn==0.34.0")
            install("sqlmodel==0.0.22")
            install("httpx==0.28.1")
            install("pydantic-settings==2.7.0")
            install("python-multipart==0.0.20")
            install("openpyxl==3.1.5")
            install("xlrd==2.0.2")
            install("pypdf==7.4.2")
        }
    }
}

// app/, web/ and data/ are zipped into the APK as they are in the repo, and
// unpacked on the phone, so every Path(__file__) lookup finds a real folder.
val zipBackend by tasks.registering(Zip::class) {
    from(rootDir.parentFile) {
        include("app/**", "web/**", "data/**")
        exclude("**/__pycache__/**", "**/*.db")
    }
    archiveFileName.set("bundle.zip")
    destinationDirectory.set(layout.buildDirectory.dir("generated/bundle"))
}
tasks.named("preBuild") { dependsOn(zipBackend) }

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
}
