package online.atomix.tv

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import org.json.JSONObject

/**
 * Shell da interface Atomix na TV.
 * Injeta navegação D-pad (prateleiras) para não depender do deploy da web.
 */
class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var lastUrl: String = ""
    private var tvNavScript: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        webView.setBackgroundColor(Color.BLACK)
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        webView.requestFocus()

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.userAgentString = "${settings.userAgentString} AtomixTV/0.3"
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        @Suppress("DEPRECATION")
        settings.setSupportMultipleWindows(false)
        // Evita o WebView “roubar” o 1º foco para links aleatórios
        settings.setNeedInitialFocus(false)

        WebView.setWebContentsDebuggingEnabled(true)

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?,
            ): Boolean = false

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                injectTvNavigation(view)
                view?.requestFocus(android.view.View.FOCUS_DOWN)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                if (request?.isForMainFrame != true) return
                val failing = request.url?.toString() ?: lastUrl
                val code = error?.errorCode ?: -1
                val desc = error?.description?.toString().orEmpty()
                showLoadError(failing, code, desc)
            }

            @Deprecated("Deprecated in Java")
            override fun onReceivedError(
                view: WebView?,
                errorCode: Int,
                description: String?,
                failingUrl: String?,
            ) {
                if (android.os.Build.VERSION.SDK_INT < 23) {
                    showLoadError(failingUrl ?: lastUrl, errorCode, description.orEmpty())
                }
            }
        }

        Prefs.ensureDefaultConfigured(this)
        val base = intent.getStringExtra(EXTRA_URL) ?: Prefs.getServerUrl(this)
        lastUrl = Prefs.browseUrl(base)
        webView.loadUrl(lastUrl)

        AppUpdate.checkAsync(this) { result ->
            val remote = result.getOrNull() ?: return@checkAsync
            Toast.makeText(
                this,
                getString(R.string.update_banner, remote.versionName),
                Toast.LENGTH_LONG,
            ).show()
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        openSetup()
                    }
                }
            },
        )
    }

    private fun loadTvNavScript(): String {
        tvNavScript?.let { return it }
        val script = assets.open("atomix-tv-nav.js").bufferedReader().use { it.readText() }
        tvNavScript = script
        return script
    }

    private fun injectTvNavigation(view: WebView?) {
        if (view == null) return
        try {
            val script = loadTvNavScript()
            // evaluateJavascript espera expressão; encapsula em IIFE já presente no arquivo
            val payload = JSONObject.quote(script)
            view.evaluateJavascript("(0,eval)($payload)", null)
            // Reinjeta um pouco depois — cards da home carregam async
            view.postDelayed({
                try {
                    view.evaluateJavascript("(0,eval)($payload)", null)
                } catch (_: Exception) {
                }
            }, 1200)
            view.postDelayed({
                try {
                    view.evaluateJavascript("(0,eval)($payload)", null)
                } catch (_: Exception) {
                }
            }, 3000)
        } catch (_: Exception) {
        }
    }

    private fun showLoadError(failingUrl: String, code: Int, description: String) {
        val safeUrl = failingUrl
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
        val html = """
            <!DOCTYPE html>
            <html><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
              body{margin:0;background:#050a12;color:#e8eef8;font-family:sans-serif;
                   display:flex;min-height:100vh;align-items:center;justify-content:center}
              .box{max-width:720px;padding:48px;text-align:center}
              h1{font-size:28px;margin:0 0 12px}
              p{font-size:18px;line-height:1.45;color:#a8b6c8}
              code{color:#9ec1ff;word-break:break-all}
              .meta{font-size:14px;color:#6b7c90;margin-top:20px}
            </style></head>
            <body><div class="box">
              <h1>Não foi possível abrir o Atomix</h1>
              <p>URL tentada:<br><code>$safeUrl</code></p>
              <p style="margin-top:24px">Padrão: <b>https://kauazinlab.online</b></p>
              <p class="meta">Código $code${if (description.isNotBlank()) " — $description" else ""}</p>
              <p class="meta">Pressione <b>Voltar</b> ou <b>Menu</b> para alterar o endereço.</p>
            </div></body></html>
        """.trimIndent()

        webView.loadDataWithBaseURL(
            failingUrl.ifBlank { "https://localhost/" },
            html,
            "text/html",
            "UTF-8",
            null,
        )
    }

    private fun openSetup() {
        startActivity(
            Intent(this, SetupActivity::class.java)
                .putExtra(SetupActivity.EXTRA_FORCE_SETUP, true),
        )
        finish()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_INFO) {
            openSetup()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URL = "server_url"
    }
}
