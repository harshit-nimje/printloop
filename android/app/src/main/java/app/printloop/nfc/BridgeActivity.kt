package app.printloop.nfc

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.nfc.NfcAdapter
import android.os.Bundle
import android.widget.Toast

/**
 * The module has no icon and no screen, and this activity is why it can still be driven.
 *
 * A web page cannot start a service, cannot bind to one, and cannot emulate a tag — but it can hand an intent to an
 * app. So the page owns the UI and this activity owns the four lines in between:
 *
 *   printloopnfc://on?link=<the share link>&exp=<when the code dies>   arm the tag
 *   printloopnfc://off                                                clear it
 *   printloopnfc://ping                                               "are you there?" — nothing else happens
 *
 * It finishes in onCreate, before anything is drawn: Theme.NoDisplay requires that, and a flash of white over the
 * browser is the one thing a headless helper must never do.
 */
class BridgeActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        try { handle(intent) } catch (_: Exception) { } finally { finish() }
    }

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        try { handle(i) } catch (_: Exception) { } finally { finish() }
    }

    private fun handle(i: Intent?) {
        val u = i?.data ?: return
        if (u.scheme != SCHEME) return
        when (u.host) {
            "on" -> {
                val link = u.getQueryParameter("link") ?: return
                val until = u.getQueryParameter("exp")?.toLongOrNull() ?: 0L
                if (!ours(link)) return
                if (until in 1..System.currentTimeMillis()) return   // a dead code is not worth broadcasting
                NdefHostApduService.arm(this, link, until)
                // Armed, and it can never be read: with NFC off a phone presents nothing and the other phone just
                // sits there. There is no other sign, so this is the only place the nudge can come from.
                if (NfcAdapter.getDefaultAdapter(this)?.isEnabled != true)
                    Toast.makeText(this, "Turn NFC on to tap \u2014 Settings \u203a Connected devices \u203a NFC", Toast.LENGTH_LONG).show()
            }
            "off" -> NdefHostApduService.disarm(this)
            "ping" -> Unit                                       // the page only needs to know it launched
        }
    }

    // only our own share link: any app on the phone can send an intent to this scheme, and a tag that answers with
    // someone else's URL is a redirect the person never asked for
    private fun ours(link: String): Boolean = try {
        val p = Uri.parse(link)
        val site = Uri.parse(BuildConfig.SITE_URL)
        p.scheme == "https" && p.host == site.host && (p.fragment ?: "").contains("share=")
    } catch (_: Exception) { false }

    private companion object { const val SCHEME = "printloopnfc" }
}
