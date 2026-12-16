package online.atomix.tv

import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.ComponentActivity

/**
 * Endereço do servidor Atomix + verificação de atualização do APK.
 * Na abertura normal já vai para kauazinlab.online — esta tela só com Menu.
 */
class SetupActivity : ComponentActivity() {
    private var pendingUpdate: AppUpdate.Remote? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val force = intent?.getBooleanExtra(EXTRA_FORCE_SETUP, false) == true
        Prefs.ensureDefaultConfigured(this)

        // Abre direto no site padrão — não pede digitação toda vez
        if (!force) {
            openMain(Prefs.getServerUrl(this))
            return
        }

        setContentView(R.layout.activity_setup)

        val input = findViewById<EditText>(R.id.serverUrlInput)
        val hint = findViewById<TextView>(R.id.setupHint)
        val openButton = findViewById<Button>(R.id.openButton)
        val updateButton = findViewById<Button>(R.id.updateButton)
        val updateStatus = findViewById<TextView>(R.id.updateStatus)

        input.setText(Prefs.getServerUrl(this))
        hint.text = getString(R.string.setup_hint)
        input.requestFocus()

        openButton.setOnClickListener {
            val url = Prefs.normalizeUrl(input.text?.toString().orEmpty())
            Prefs.setServerUrl(this, url)
            openMain(url)
        }

        updateButton.setOnClickListener {
            val pending = pendingUpdate
            if (pending != null) {
                AppUpdate.downloadAndInstall(this, pending)
                return@setOnClickListener
            }
            updateStatus.text = getString(R.string.update_checking)
            AppUpdate.checkAsync(this) { result ->
                result.fold(
                    onSuccess = { remote ->
                        if (remote == null) {
                            updateStatus.text = getString(
                                R.string.update_up_to_date,
                                BuildConfig.VERSION_NAME,
                            )
                        } else {
                            pendingUpdate = remote
                            updateStatus.text = getString(
                                R.string.update_available,
                                remote.versionName,
                            )
                            AppUpdate.downloadAndInstall(this, remote)
                        }
                    },
                    onFailure = { err ->
                        updateStatus.text = getString(
                            R.string.update_check_failed,
                            err.message ?: "erro",
                        )
                    },
                )
            }
        }

        AppUpdate.checkAsync(this) { result ->
            result.getOrNull()?.let { remote ->
                pendingUpdate = remote
                updateStatus.text = getString(R.string.update_available_ask, remote.versionName)
            }
        }
    }

    private fun openMain(url: String) {
        startActivity(
            Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_URL, url),
        )
        finish()
    }

    companion object {
        const val EXTRA_FORCE_SETUP = "force_setup"
    }
}
