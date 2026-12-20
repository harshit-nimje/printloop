package app.printloop.nfc

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.provider.Settings
import android.webkit.*
import org.json.JSONObject

/**
 * PrintLoop in a WebView, plus the two halves of tap to share.
 *
 * Sender: the Share page calls `AndroidNFC.startBroadcast(link)` and this activity hands the link to the HCE service.
 * Receiver: the Share page calls `AndroidNFC.startListen()` while it waits for a code; a tap arrives as a URL and
 * goes back into the page as `window.__plNfc(url)`. The page owns the session either way — this class only moves
 * the link across the tap, and refuses to move anything that is not ours.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var picker: ValueCallback<Array<Uri>>? = null
    private var pendingGrant: PermissionRequest? = null
    private val site: Uri = Uri.parse(BuildConfig.SITE_URL)
    private var nfc: NfcAdapter? = null
    private var listening = false
    private var wantListen = false

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        nfc = NfcAdapter.getDefaultAdapter(this)
        web = WebView(this).also { setContentView(it) }
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false; allowContentAccess = false
        }
        web.addJavascriptInterface(Bridge(), "AndroidNFC")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (ours(r.url)) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } catch (_: ActivityNotFoundException) { }
                return true   // other sites (e.g. Google sign-in) open in the real browser
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            // WebRTC / camera: only for our own origin. Granting without the runtime permission throws, which is
            // why the QR scanner used to fail on the first try and work after a manual trip to Settings.
            override fun onPermissionRequest(r: PermissionRequest) {
                if (r.origin.host != site.host) { r.deny(); return }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { r.grant(r.resources); return }
                pendingGrant?.deny()
                pendingGrant = r
                try { requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAMERA) }
                catch (_: Exception) { pendingGrant = null; r.deny() }
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                picker?.onReceiveValue(null); picker = cb
                return try { startActivityForResult(p.createIntent(), REQ_PICK); true } catch (_: Exception) { picker = null; false }
            }
        }
        // a link opened from the OS (a tap on a phone without this app, or our own deep link) arrives as intent data
        web.loadUrl((firstLink() ?: site).toString())
    }

    private fun firstLink(): Uri? =
        intent?.data?.takeIf { ours(it) && SHARE_LINK.containsMatchIn(it.toString()) }

    private fun ours(u: Uri?): Boolean = u != null && u.scheme == "https" && u.host == site.host

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        setIntent(i)
        i.data?.takeIf { ours(it) }?.let { web.loadUrl(it.toString()) }
    }

    override fun onRequestPermissionsResult(req: Int, perms: Array<out String>, res: IntArray) {
        if (req != REQ_CAMERA) return super.onRequestPermissionsResult(req, perms, res)
        val r = pendingGrant ?: return
        pendingGrant = null
        if (res.isNotEmpty() && res[0] == PackageManager.PERMISSION_GRANTED) r.grant(r.resources) else r.deny()
    }

    @Deprecated("file chooser result")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        if (req == REQ_PICK) { picker?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); picker = null }
        else super.onActivityResult(req, res, data)
    }

    @Deprecated("the platform's own back handling needs AndroidX to hook")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }

    override fun onResume() { super.onResume(); if (wantListen) startListening() }

    // The WebView is deliberately NOT paused here. `WebView.onPause()` freezes JavaScript timers, and the Share
    // page drives its send loop with them: switching to another app mid-transfer would stall the file. Only the
    // tag reader is foreground-only, and it stops below.
    override fun onPause() { stopListening(); super.onPause() }

    override fun onDestroy() {
        NdefHostApduService.setUrl(null)   // never leave a session link broadcasting
        stopListening()
        pendingGrant?.deny(); pendingGrant = null
        if (::web.isInitialized) web.destroy()
        super.onDestroy()
    }

    /* ---------- receiving: read the link off the other phone, hand it to the page ---------- */

    private fun startListening() {
        val a = nfc ?: return
        if (listening || !a.isEnabled) return
        listening = true
        // SKIP_NDEF_CHECK: a phone emulating a tag is an ISO-DEP card with no platform NDEF, so the platform's own
        // probe is a wasted round trip that also makes the tap slower to land.
        val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
            NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
        try { a.enableReaderMode(this, { tag -> onTag(tag) }, flags, null) }
        catch (_: Exception) { listening = false }
    }

    private fun stopListening() {
        if (!listening) return
        listening = false
        try { nfc?.disableReaderMode(this) } catch (_: Exception) { }
    }

    private fun onTag(tag: Tag) {
        val url = Type4Reader.read(tag) ?: return
        val u = try { Uri.parse(url) } catch (_: Exception) { return }
        if (!ours(u) || !SHARE_LINK.containsMatchIn(url)) return
        runOnUiThread {
            if (::web.isInitialized) web.evaluateJavascript("window.__plNfc&&window.__plNfc(${JSONObject.quote(url)})", null)
        }
    }

    /* ---------- the page's handle on all of this ---------- */

    inner class Bridge {
        @JavascriptInterface fun isNfcSupported(): Boolean =
            nfc != null && packageManager.hasSystemFeature("android.hardware.nfc.hce")

        @JavascriptInterface fun isNfcEnabled(): Boolean = nfc?.isEnabled == true

        /** True only for our own share link: a tag that carries anything else is not ours to broadcast. */
        @JavascriptInterface fun startBroadcast(url: String): Boolean {
            val u = try { Uri.parse(url) } catch (_: Exception) { return false }
            if (!ours(u) || !SHARE_LINK.containsMatchIn(url)) return false
            return NdefHostApduService.setUrl(url)
        }

        @JavascriptInterface fun stopBroadcast() { NdefHostApduService.setUrl(null) }

        @JavascriptInterface fun startListen() { wantListen = true; runOnUiThread { startListening() } }

        @JavascriptInterface fun stopListen() { wantListen = false; runOnUiThread { stopListening() } }

        @JavascriptInterface fun openNfcSettings() {
            runOnUiThread {
                try { startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) } catch (_: Exception) { }
            }
        }
    }

    private companion object {
        const val REQ_CAMERA = 9
        const val REQ_PICK = 7
        // the same shape the QR carries: #share=<six digits>&k=<key>
        val SHARE_LINK = Regex("share=\\d{6}")
    }
}
