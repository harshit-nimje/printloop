package app.printloop.nfc

import android.content.Context
import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * NFC Forum Type 4 Tag (NDEF) emulation. Serves ONE URI record: the active https session link.
 * With no active link the service answers "not found" to SELECT AID, so a phone that taps this one sees nothing.
 */
class NdefHostApduService : HostApduService() {

    companion object {
        @Volatile private var ndefFile: ByteArray? = null   // NLEN (2 bytes) + NDEF message
        private const val MAX_NDEF = 250                     // matches the CC's max NDEF size (0x00FF)
        private const val PREFS = "pl-tag"

        /**
         * The tag outlives the app process: Android starts this service on its own when a reader is close, and by
         * then the page that armed it is long gone. The link is therefore written to disk, with the expiry it came
         * with, and restored in onCreate.
         */
        fun arm(ctx: Context, url: String, until: Long): Boolean {
            if (!setUrl(url)) return false
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("url", url).putLong("until", until).apply()
            return true
        }

        fun disarm(ctx: Context) {
            setUrl(null)
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        }

        /** Update the broadcast URL in memory. No service restart. Returns false if the URL is unusable. */
        fun setUrl(url: String?): Boolean {
            if (url == null) { ndefFile = null; return true }
            if (!url.startsWith("https://")) return false
            val body = url.removePrefix("https://").toByteArray(Charsets.UTF_8)
            val payload = byteArrayOf(0x04) + body                 // 0x04 = "https://"
            if (payload.size > 0xFF) return false
            val record = byteArrayOf(0xD1.toByte(), 0x01, payload.size.toByte(), 0x55) + payload // MB|ME|SR, TNF=well-known, type "U"
            if (record.size > MAX_NDEF) return false
            ndefFile = byteArrayOf((record.size shr 8).toByte(), record.size.toByte()) + record
            return true
        }

        private val CC = byteArrayOf(
            0x00, 0x0F,             // CCLEN
            0x20,                   // mapping version 2.0
            0x01, 0x00,             // MLe: 256, the most one short-APDU response can carry. It said 0x3B (59) and then
                                    // answered with up to 256 bytes, which is the card telling the reader a lie.
            0x00, 0x34,             // MLc
            0x04, 0x06,             // NDEF File Control TLV
            0xE1.toByte(), 0x04,    // NDEF file id
            0x00, 0xFF.toByte(),    // max NDEF file size
            0x00,                   // read access: open
            0xFF.toByte()           // write access: none
        )
        private val OK = byteArrayOf(0x90.toByte(), 0x00)
        private val NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())
        private val WRONG_PARAMS = byteArrayOf(0x6B, 0x00)
        private val AID = byteArrayOf(0xD2.toByte(), 0x76, 0x00, 0x00, 0x85.toByte(), 0x01, 0x01)
    }

    private var selected = 0   // 0 none, 1 CC (E103), 2 NDEF (E104)

    override fun onCreate() {
        super.onCreate()
        val p = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val url = p.getString("url", null) ?: return
        val until = p.getLong("until", 0L)
        if (until in 1..System.currentTimeMillis()) { p.edit().clear().apply(); return }   // the code expired while we were dead
        setUrl(url)
    }

    override fun processCommandApdu(c: ByteArray, extras: Bundle?): ByteArray {
        if (c.size < 4) return NOT_FOUND
        val ins = c[1].toInt() and 0xFF
        val p1 = c[2].toInt() and 0xFF
        when (ins) {
            0xA4 -> {                                            // SELECT
                val lc = if (c.size > 4) c[4].toInt() and 0xFF else 0
                if (p1 == 0x04) {                                // by name: the NDEF Tag Application
                    // A SELECT of four bytes with no Lc used to read past the end of the buffer and take the
                    // whole service down mid-tap. Every read below is bounds-checked for the same reason.
                    if (lc == 0 || c.size < 5 + lc) return WRONG_PARAMS
                    val aid = c.copyOfRange(5, 5 + lc)
                    return if (ndefFile != null && aid.contentEquals(AID)) { selected = 0; OK } else NOT_FOUND
                }
                if (p1 == 0x00) {                                // by file id
                    if (c.size < 7) return WRONG_PARAMS
                    val fid = ((c[5].toInt() and 0xFF) shl 8) or (c[6].toInt() and 0xFF)
                    return when {
                        fid == 0xE103 -> { selected = 1; OK }
                        fid == 0xE104 && ndefFile != null -> { selected = 2; OK }
                        else -> NOT_FOUND
                    }
                }
                return NOT_FOUND
            }
            0xB0 -> {                                            // READ BINARY
                val data = when (selected) { 1 -> CC; 2 -> ndefFile; else -> null } ?: return NOT_FOUND
                val off = (p1 shl 8) or (c[3].toInt() and 0xFF)
                val le = if (c.size > 4) (c[4].toInt() and 0xFF).let { if (it == 0) 256 else it } else 256
                if (off >= data.size) return WRONG_PARAMS
                return data.copyOfRange(off, minOf(data.size, off + le)) + OK
            }
        }
        return NOT_FOUND
    }

    override fun onDeactivated(reason: Int) { selected = 0 }
}
