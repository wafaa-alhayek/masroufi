package ps.masroufi

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.util.zip.ZipInputStream

class MainActivity : AppCompatActivity() {
    private val port = 8765
    // A fresh secret each launch: without it the local backend answers 403,
    // so other apps on the phone cannot read or change the data.
    private val token = ByteArray(24).also { SecureRandom().nextBytes(it) }
        .joinToString("") { "%02x".format(it) }
    private val cookie get() = "masroufi_local=$token"

    private val home get() = "http://127.0.0.1:$port/app/money/"
    private var web: WebView? = null
    // An expense another app handed over before the screens were ready.
    private var pending: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "…"; textSize = 32f; textAlignment = TextView.TEXT_ALIGNMENT_CENTER })
        // Not when Android recreates the screen or reopens it from the recents
        // list: both carry the old link, and it was already shown once.
        val reopened = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !reopened) pending = handedOver(intent)
        Thread { startBackend() }.start()
        Thread { waitThenShow() }.start()
    }

    // singleTask: a link that arrives while the app is open comes here instead
    // of starting a second screen, which would start a second backend.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val url = handedOver(intent) ?: return
        val view = web
        if (view == null) pending = url else view.loadUrl(url)
    }

    // masroufi://add?amount=…&note=… as the address of the new expense screen,
    // which checks every field itself.
    private fun handedOver(intent: Intent): String? {
        val link = intent.data ?: return null
        if (intent.action != Intent.ACTION_VIEW || link.scheme != "masroufi" || link.host != "add") return null
        return "$home#/add?${link.encodedQuery.orEmpty()}"
    }

    private fun startBackend() {
        val bundleDir = unpackBundle()
        if (!Python.isStarted()) Python.start(AndroidPlatform(this))
        Python.getInstance().getModule("launcher")
            .callAttr("start", bundleDir.path, filesDir.path, port, token)
    }

    // Unpack app/, web/ and data/ once per installed version.
    private fun unpackBundle(): File {
        val dir = File(filesDir, "bundle")
        val stamp = File(dir, ".stamp")
        val version = packageManager.getPackageInfo(packageName, 0).lastUpdateTime.toString()
        if (stamp.exists() && stamp.readText() == version) return dir
        dir.deleteRecursively()
        ZipInputStream(assets.open("bundle.zip")).use { zip ->
            generateSequence { zip.nextEntry }.forEach { entry ->
                val out = File(dir, entry.name)
                if (!out.canonicalPath.startsWith(dir.canonicalPath)) return@forEach
                if (entry.isDirectory) out.mkdirs()
                else { out.parentFile?.mkdirs(); out.outputStream().use { zip.copyTo(it) } }
            }
        }
        stamp.writeText(version)
        return dir
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun waitThenShow() {
        while (true) {
            try {
                val c = URL(home).openConnection() as HttpURLConnection
                c.connectTimeout = 500
                c.setRequestProperty("Cookie", cookie)
                if (c.responseCode in 200..399) break
            } catch (_: Exception) { }
            Thread.sleep(200)
        }
        runOnUiThread {
            CookieManager.getInstance().setCookie("http://127.0.0.1:$port", "$cookie; Path=/")
            val web = WebView(this)
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.webViewClient = WebViewClient()
            web.loadUrl(pending ?: home)
            pending = null
            this.web = web
            setContentView(web)
        }
    }

    @Deprecated("Back goes back inside the app first")
    override fun onBackPressed() {
        val web = (window.decorView.findViewById<android.view.ViewGroup>(android.R.id.content)).getChildAt(0)
        if (web is WebView && web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
