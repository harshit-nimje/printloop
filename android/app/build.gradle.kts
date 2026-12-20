// `java.net.URI(...)` inside a .kts script resolves `java` to the JavaPluginExtension and fails with
// "Unresolved reference: net" (the first CI run found this). Import it by name instead.
import java.net.URI

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

// THE ONE PLACE TO SET YOUR PRODUCTION URL. Must be https and end with a slash: the page builds every link as
// `${location.origin}${location.pathname}`, and the manifest's deep link takes its host from the same value.
val siteUrl = "https://printloop.pages.dev/"
val siteHost = URI(siteUrl).host

android {
    namespace = "app.printloop.nfc"
    compileSdk = 34
    defaultConfig {
        applicationId = "app.printloop.nfc"
        minSdk = 24
        targetSdk = 34
        versionCode = 2
        versionName = "1.1"
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")
        manifestPlaceholders["siteHost"] = siteHost
    }
    buildFeatures { buildConfig = true }
    buildTypes { release { isMinifyEnabled = false } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
// no dependencies on purpose: platform WebView + platform NFC only
