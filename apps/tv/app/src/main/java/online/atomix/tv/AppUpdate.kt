package online.atomix.tv

import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Atualização via GitHub Releases (tags tv-*).
 * O corpo do release precisa ter a linha: versionCode: N
 */
object AppUpdate {
    data class Remote(
        val versionCode: Int,
        val versionName: String,
        val apkUrl: String,
        val tag: String,
    )

    private val executor = Executors.newSingleThreadExecutor()

    fun checkAsync(
        context: Context,
        onResult: (Result<Remote?>) -> Unit,
    ) {
        executor.execute {
            val result = runCatching { fetchLatestNewerThan(BuildConfig.VERSION_CODE) }
            (context as? Activity)?.runOnUiThread {
                onResult(result)
            } ?: onResult(result)
        }
    }

    fun fetchLatestNewerThan(currentCode: Int): Remote? {
        val conn = (URL(BuildConfig.UPDATE_CHECK_URL).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 20_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "AtomixTV/${BuildConfig.VERSION_NAME}")
        }
        try {
            if (conn.responseCode !in 200..299) {
                error("GitHub HTTP ${conn.responseCode}")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val releases = JSONArray(body)
            for (i in 0 until releases.length()) {
                val rel = releases.getJSONObject(i)
                val tag = rel.optString("tag_name")
                if (!tag.startsWith("tv-")) continue
                val releaseBody = rel.optString("body")
                val code = parseVersionCode(releaseBody) ?: continue
                if (code <= currentCode) continue
                val assets = rel.optJSONArray("assets") ?: continue
                var apkUrl: String? = null
                for (a in 0 until assets.length()) {
                    val asset = assets.getJSONObject(a)
                    val name = asset.optString("name")
                    if (name.endsWith(".apk", ignoreCase = true)) {
                        apkUrl = asset.optString("browser_download_url")
                        break
                    }
                }
                if (apkUrl.isNullOrBlank()) continue
                val name = parseVersionName(releaseBody) ?: tag
                return Remote(code, name, apkUrl, tag)
            }
            return null
        } finally {
            conn.disconnect()
        }
    }

    fun parseVersionCode(body: String): Int? {
        val match = Regex("""versionCode\s*[:=]\s*(\d+)""", RegexOption.IGNORE_CASE)
            .find(body)
        return match?.groupValues?.getOrNull(1)?.toIntOrNull()
    }

    fun parseVersionName(body: String): String? {
        val match = Regex("""versionName\s*[:=]\s*([^\s\n]+)""", RegexOption.IGNORE_CASE)
            .find(body)
        return match?.groupValues?.getOrNull(1)
    }

    fun downloadAndInstall(activity: Activity, remote: Remote) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            Toast.makeText(
                activity,
                activity.getString(R.string.update_allow_unknown),
                Toast.LENGTH_LONG,
            ).show()
            try {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}"),
                    ),
                )
            } catch (_: Exception) {
                // Fire TV às vezes só tem a tela geral
                try {
                    activity.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS))
                } catch (_: Exception) {
                }
            }
            return
        }

        Toast.makeText(activity, activity.getString(R.string.update_downloading), Toast.LENGTH_SHORT)
            .show()

        val dm = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val destName = "atomix-tv-${remote.versionCode}.apk"
        // Limpa APK antigo
        activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?.listFiles()
            ?.filter { it.name.startsWith("atomix-tv-") && it.name.endsWith(".apk") }
            ?.forEach { it.delete() }

        val request = DownloadManager.Request(Uri.parse(remote.apkUrl))
            .setTitle(activity.getString(R.string.app_name))
            .setDescription(
                activity.getString(R.string.update_downloading_desc, remote.versionName),
            )
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(
                activity,
                Environment.DIRECTORY_DOWNLOADS,
                destName,
            )
            .setMimeType("application/vnd.android.package-archive")
            .addRequestHeader("User-Agent", "AtomixTV/${BuildConfig.VERSION_NAME}")

        val downloadId = dm.enqueue(request)

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) ?: return
                if (id != downloadId) return
                try {
                    activity.unregisterReceiver(this)
                } catch (_: Exception) {
                }
                val query = DownloadManager.Query().setFilterById(downloadId)
                dm.query(query).use { cursor ->
                    if (!cursor.moveToFirst()) {
                        toastFail(activity)
                        return
                    }
                    val statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS)
                    val status = cursor.getInt(statusIdx)
                    if (status != DownloadManager.STATUS_SUCCESSFUL) {
                        toastFail(activity)
                        return
                    }
                    val file = File(
                        activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        destName,
                    )
                    if (!file.exists()) {
                        toastFail(activity)
                        return
                    }
                    installApk(activity, file)
                }
            }
        }

        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            activity.registerReceiver(receiver, filter)
        }
    }

    private fun toastFail(activity: Activity) {
        Toast.makeText(activity, activity.getString(R.string.update_failed), Toast.LENGTH_LONG)
            .show()
    }

    private fun installApk(activity: Activity, file: File) {
        val uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            file,
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(intent)
            Toast.makeText(activity, activity.getString(R.string.update_install_prompt), Toast.LENGTH_LONG)
                .show()
        } catch (_: Exception) {
            toastFail(activity)
        }
    }
}
