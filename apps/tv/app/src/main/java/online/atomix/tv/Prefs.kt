package online.atomix.tv

import android.content.Context
import android.net.Uri
import java.util.Locale

object Prefs {
    private const val NAME = "atomix_tv"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_CONFIGURED = "configured"

    /** Servidor padrão — abre direto sem digitar. Menu no controle troca se precisar. */
    const val DEFAULT_URL = "https://kauazinlab.online"

    private val LEGACY_DEFAULTS = setOf(
        "http://192.168.0.10:3000",
        "https://192.168.0.10:3000",
        "http://192.168.0.10",
    )

    fun isConfigured(context: Context): Boolean {
        return context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_CONFIGURED, false)
    }

    /** Garante URL padrão salva para a próxima abertura. */
    fun ensureDefaultConfigured(context: Context) {
        val prefs = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_SERVER_URL, null)?.trim().orEmpty()
        if (raw.isEmpty() || LEGACY_DEFAULTS.contains(raw)) {
            prefs.edit()
                .putString(KEY_SERVER_URL, DEFAULT_URL)
                .putBoolean(KEY_CONFIGURED, true)
                .apply()
            return
        }
        if (!prefs.getBoolean(KEY_CONFIGURED, false)) {
            prefs.edit().putBoolean(KEY_CONFIGURED, true).apply()
        }
    }

    fun getServerUrl(context: Context): String {
        val raw = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_URL, DEFAULT_URL)
            ?.trim()
            .orEmpty()
        if (raw.isEmpty() || LEGACY_DEFAULTS.contains(raw)) {
            return DEFAULT_URL
        }
        return normalizeUrl(raw)
    }

    fun setServerUrl(context: Context, url: String) {
        context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, normalizeUrl(url))
            .putBoolean(KEY_CONFIGURED, true)
            .apply()
    }

    /**
     * Sem esquema: IP/localhost → http; domínio público → https.
     * Ex.: kauazinlab.online → https://kauazinlab.online
     */
    fun normalizeUrl(input: String): String {
        var value = input.trim()
        if (value.isEmpty()) {
            return DEFAULT_URL
        }

        value = value.replace("\\s+".toRegex(), "")

        val hasScheme =
            value.startsWith("http://", ignoreCase = true) ||
                value.startsWith("https://", ignoreCase = true)

        if (!hasScheme) {
            value = if (looksLikeLocalHost(value)) {
                "http://$value"
            } else {
                "https://$value"
            }
        }

        return value.trimEnd('/')
    }

    /** Sempre abre em modo TV (sem Admin). */
    fun browseUrl(base: String): String {
        val normalized = normalizeUrl(base)
        val uri = Uri.parse(normalized)
        val builder = uri.buildUpon().clearQuery()
        val names = uri.queryParameterNames
        for (name in names) {
            if (name.equals("client", ignoreCase = true)) continue
            for (v in uri.getQueryParameters(name)) {
                builder.appendQueryParameter(name, v)
            }
        }
        builder.appendQueryParameter("client", "tv")
        if (uri.path.isNullOrEmpty()) {
            builder.path("/")
        }
        return builder.build().toString()
    }

    private fun looksLikeLocalHost(raw: String): Boolean {
        val hostPart = raw.substringBefore('/').substringBefore('?').substringBefore(':')
            .lowercase(Locale.US)
        if (hostPart == "localhost" || hostPart.endsWith(".local")) {
            return true
        }
        val ipv4 = Regex("""^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$""")
        val match = ipv4.matchEntire(hostPart) ?: return false
        val a = match.groupValues[1].toIntOrNull() ?: return false
        val b = match.groupValues[2].toIntOrNull() ?: return false
        return when {
            a == 10 -> true
            a == 127 -> true
            a == 192 && b == 168 -> true
            a == 172 && b in 16..31 -> true
            else -> false
        }
    }
}
