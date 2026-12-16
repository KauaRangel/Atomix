package online.atomix.tv

import android.content.Context

object Prefs {
    private const val NAME = "atomix_tv"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_CONFIGURED = "configured"

    /** Placeholder — no Fire TV use o IP do PC na rede. */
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

    fun normalizeUrl(input: String): String {
        var value = input.trim()
        if (value.isEmpty()) {
            return DEFAULT_URL
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://$value"
        }
        return value.trimEnd('/')
    }

    /** Sempre abre em modo TV (sem Admin). */
    fun browseUrl(base: String): String = "${normalizeUrl(base)}/?client=tv"
}
