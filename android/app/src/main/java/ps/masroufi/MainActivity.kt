package ps.masroufi

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.util.Log
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.util.zip.ZipInputStream

class MainActivity : AppCompatActivity() {
    // The backend lives as long as the process, which outlasts this screen: on
    // Android 11 and older, Back closes the screen and leaves the process. So
    // the secret and «already started» belong to the process too, or opening
    // the app again would talk to a running backend with the wrong secret.
    private companion object {
        // Without it the local backend answers 403, so other apps on the
        // phone cannot read or change the data.
        val token = ByteArray(24).also { SecureRandom().nextBytes(it) }
            .joinToString("") { "%02x".format(it) }
        var started = false
    }

    private val port = 8765
    private val cookie get() = "masroufi_local=$token"

    private val home get() = "http://127.0.0.1:$port/app/money/"
    private var web: WebView? = null
    // An expense another app handed over before the screens were ready.
    private var pending: String? = null

    // A statement or a photo the page asked for.
    private var asking: ValueCallback<Array<Uri>>? = null
    private var photo: Uri? = null
    private val picked = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val files = when {
            result.resultCode != RESULT_OK -> null
            result.data?.data != null -> arrayOf(result.data!!.data!!)
            photo != null -> arrayOf(photo!!)
            else -> null
        }
        // Always answered, even with nothing, or the page can never ask again.
        asking?.onReceiveValue(files)
        asking = null
        photo = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "…"; textSize = 32f; textAlignment = TextView.TEXT_ALIGNMENT_CENTER })
        // Not when Android recreates the screen or reopens it from the recents
        // list: both carry the old link, and it was already shown once.
        val reopened = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !reopened) pending = handedOver(intent)
        if (!started) {
            started = true
            Thread { startBackend() }.start()
        }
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
            web.webViewClient = links
            web.webChromeClient = files
            web.loadUrl(pending ?: home)
            pending = null
            this.web = web
            setContentView(web)
            Log.i("masroufi", "screen shown")
        }
    }

    // Our own pages stay here; anything else (a WhatsApp reminder) opens in
    // the app it belongs to.
    private val links = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (url.host == "127.0.0.1" && url.port == port) return false
            try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (_: ActivityNotFoundException) { }
            return true
        }
    }

    // A WebView ignores <input type="file"> unless the app opens the picker.
    private val files = object : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
            asking?.onReceiveValue(null)
            asking = callback
            val camera = params.isCaptureEnabled && params.acceptTypes.any { it.startsWith("image/") }
            try {
                picked.launch(if (camera) takePhoto() else pickFile(params.acceptTypes))
            } catch (_: ActivityNotFoundException) {
                asking = null
                photo = null
                return false
            }
            return true
        }
    }

    private fun takePhoto(): Intent {
        val dir = File(cacheDir, "photos").apply { deleteRecursively(); mkdirs() } // only ever the latest
        val uri = FileProvider.getUriForFile(this, "$packageName.photos", File(dir, "receipt.jpg"))
        photo = uri
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    // Statements are offered as any file: phones often do not know that an
    // exported .xls or .csv is one, and would grey it out. The page checks it.
    private fun pickFile(accept: Array<String>): Intent {
        val images = accept.isNotEmpty() && accept.all { it.startsWith("image/") }
        return Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (images) "image/*" else "*/*")
    }

    @Deprecated("Back goes back inside the app first")
    override fun onBackPressed() {
        val web = web ?: return super.onBackPressed()
        // An open sheet closes first.
        web.evaluateJavascript("(()=>{const s=document.querySelector('.scrim');if(s)s.remove();return !!s})()") { closed ->
            if (closed == "true") return@evaluateJavascript
            if (web.canGoBack()) web.goBack() else super.onBackPressed()
        }
    }
}
