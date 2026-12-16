package online.atomix.tv

import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.ComponentActivity

/**
 * Endereço do servidor Atomix (PC na mesma rede Wi‑Fi).
 * Ex.: http://192.168.0.15:3000
 */
class SetupActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val force = intent?.getBooleanExtra(EXTRA_FORCE_SETUP, false) == true
        if (!force && Prefs.isConfigured(this)) {
            openMain(Prefs.getServerUrl(this))
            return
        }

        setContentView(R.layout.activity_setup)

        val input = findViewById<EditText>(R.id.serverUrlInput)
        val hint = findViewById<TextView>(R.id.setupHint)
        val openButton = findViewById<Button>(R.id.openButton)

        input.setText(Prefs.getServerUrl(this))
        hint.text = getString(R.string.setup_hint)
        input.requestFocus()

        openButton.setOnClickListener {
            val url = Prefs.normalizeUrl(input.text?.toString().orEmpty())
            Prefs.setServerUrl(this, url)
            openMain(url)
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
