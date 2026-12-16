package online.atomix.tv

import android.content.Context
import android.net.Uri
import java.util.Locale

object Prefs {
    private const val NAME = "atomix_tv"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_CONFIGURED = "configured"

    /** Placeholder — no Fire TV use o IP do PC na rede ou o domínio HTTPS. */
    const val DEFAULT_URL = "http://192.168.0.10:3000"

    fun isConfigured(context: Context): Boolean {
        return context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_CONFIGURED, false)
    }

    fun getServerUrl(context: Context): String {
        val raw = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_URL, DEFAULT_URL)
            ?.trim()
            .orEmpty()
        return normalizeUrl(if (raw.isEmpty()) DEFAULT_URL else raw)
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

        // Remove espaços acidentais do controle remoto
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
        // Mantém query existente e garante client=tv
        val names = uri.queryParameterNames
        for (name in names) {
            if (name.equals("client", ignoreCase = true)) continue
            for (v in uri.getQueryParameters(name)) {
                builder.appendQueryParameter(name, v)
            }
        }
        builder.appendQueryParameter("client", "tv")
        // Se a URL era só host sem path, path fica "/"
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
        // IPv4 privado / loopback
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
