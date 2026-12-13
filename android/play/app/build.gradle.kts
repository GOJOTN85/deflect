import java.util.Properties

plugins {
    id("com.android.application")
}

/**
 * Play Store build. Reuses the same sources, resources, manifest and web bundle
 * as the Gradle-less APK script (../build-apk.sh) so there is exactly one copy of
 * each; this module only adds what the script cannot produce: an AAB, AGP's
 * manifest merging, and a signed release variant.
 */

val androidDir = rootProject.file("..")
val repoRoot = androidDir.parentFile ?: androidDir

// version + versionCode come from package.json, exactly like build-apk.sh
val pkgVersion: String = Regex("\"version\"\\s*:\\s*\"([0-9.]+)\"")
    .find(repoRoot.resolve("package.json").readText())?.groupValues?.get(1)
    ?: error("no version in package.json")
val (maj, min, pat) = (pkgVersion.split(".") + listOf("0", "0")).take(3)
val pkgCode = maj.toInt() * 10000 + min.toInt() * 100 + pat.toInt()

/**
 * AGP 8 rejects a `package=` attribute in the manifest, while the no-Gradle
 * aapt2 path requires one. Derive the Gradle manifest from the shared file
 * rather than committing a second copy that can drift (a stale versionCode in
 * a duplicate manifest is exactly the bug that cost an upload earlier).
 */
val genManifest = tasks.register<Sync>("genManifest") {
    from(androidDir.resolve("AndroidManifest.xml")) {
        filter { line: String ->
            line.replace(Regex("""\s*package="[^"]*""""), "")
                .replace(Regex("""\s*android:version(Code|Name)="[^"]*""""), "")
        }
        rename { "AndroidManifest.xml" }
    }
    into(layout.buildDirectory.dir("generated/manifest"))
}

// the portable web build the game is packaged from
val genWebAssets = tasks.register<Copy>("genWebAssets") {
    from(repoRoot.resolve("dist-portable"))
    into(layout.buildDirectory.dir("generated/webAssets"))
}

// upload key: android/upload.keystore + android/keystore.properties (gitignored),
// or -PuploadStorePassword= on the command line for CI
val keystoreProps = Properties().apply {
    val f = androidDir.resolve("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val storeFileName = keystoreProps.getProperty("storeFile") ?: "upload.keystore"
val hasUploadKey = androidDir.resolve(storeFileName).exists()

android {
    namespace = "ai.shogo.deflect"
    compileSdk = 36

    defaultConfig {
        applicationId = "ai.shogo.deflect"
        minSdk = 24
        targetSdk = 36
        versionCode = pkgCode
        versionName = pkgVersion
        resourceConfigurations += listOf("en")
    }

    sourceSets["main"].apply {
        manifest.srcFile(layout.buildDirectory.file("generated/manifest/AndroidManifest.xml"))
        java.srcDir(androidDir.resolve("java"))
        res.srcDir(androidDir.resolve("res"))
        assets.srcDir(layout.buildDirectory.dir("generated/webAssets"))
    }

    signingConfigs {
        if (hasUploadKey) {
            create("upload") {
                storeFile = androidDir.resolve(storeFileName)
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            if (hasUploadKey) signingConfig = signingConfigs.getByName("upload")
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/*.version", "kotlin/**")
    }

    bundle {
        language.enableSplit = false
        density.enableSplit = false
        abi.enableSplit = false
    }
}

// ordering: the generated manifest and web assets must exist before everything
// that reads them
tasks.matching { it.name.matches(Regex("process.*Manifest|merge.*Assets|preBuild")) }
    .configureEach {
        dependsOn(genManifest, genWebAssets)
        doFirst { }
    }
