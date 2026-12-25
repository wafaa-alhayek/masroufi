package ps.masroufi

import android.annotation.SuppressLint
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "…"; textSize = 32f; textAlignment = TextView.TEXT_ALIGNMENT_CENTER })
        Thread { startBackend() }.start()
        Thread { waitThenShow() }.start()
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
        val url = "http://127.0.0.1:$port/app/money/"
        while (true) {
            try {
                val c = URL(url).openConnection() as HttpURLConnection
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
            web.loadUrl(url)
            setContentView(web)
        }
    }

    @Deprecated("Back goes back inside the app first")
    override fun onBackPressed() {
        val web = (window.decorView.findViewById<android.view.ViewGroup>(android.R.id.content)).getChildAt(0)
        if (web is WebView && web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
