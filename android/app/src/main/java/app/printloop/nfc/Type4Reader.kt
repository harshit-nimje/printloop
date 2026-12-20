package app.printloop.nfc

import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.nfc.tech.Ndef

/**
 * Read the session link off the other phone.
 *
 * A phone emulating a tag (HCE) is an ISO-DEP card, not an NDEF tag: `Ndef.get()` returns null for it, so the
 * in-app receiver never saw an Android → Android tap and fell through to "nothing happened". The Type 4 Tag
 * sequence is therefore spoken by hand here — SELECT the NDEF app, the capability container, the NDEF file,
 * read NLEN, read the message — and the platform NDEF reader stays as the fallback for real sticker tags, where
 * it is cheaper and already right.
 */
object Type4Reader {
    private val AID = byteArrayOf(0xD2.toByte(), 0x76, 0x00, 0x00, 0x85.toByte(), 0x01, 0x01)
    private const val CC_FILE = 0xE103
    private const val NDEF_FILE = 0xE104
    private const val CHUNK = 0xF0          // one short-APDU response, well under the 256 the Le byte allows
    private const val MAX_NDEF = 8192
    // NdefRecord's TNF constants are Shorts; an Int comparison against them does not compile in Kotlin.
    private val TNF_WELL_KNOWN = NdefRecord.TNF_WELL_KNOWN.toInt()
    private val TNF_ABSOLUTE_URI = NdefRecord.TNF_ABSOLUTE_URI.toInt()

    private val URI_PREFIX = arrayOf(
        "", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:",
        "ftp://anonymous:anonymous@", "ftp://ftp.", "ftps://", "sftp://", "smb://", "nfs://", "ftp://",
        "dav://", "news:", "telnet://", "imap:", "rtsp://", "urn:", "pop:", "sip:", "sips:", "tftp:",
        "btspp://", "btl2cap://", "btgoep://", "tcpobex://", "irdaobex://", "file://", "urn:epc:id:",
        "urn:epc:tag:", "urn:epc:pat:", "urn:epc:raw:", "urn:epc:", "urn:nfc:"
    )

    fun read(tag: Tag): String? = try { fromIsoDep(tag) ?: fromNdef(tag) } catch (_: Exception) { null }

    /* ---------- Type 4 Tag over ISO-DEP ---------- */

    private fun fromIsoDep(tag: Tag): String? {
        val c = IsoDep.get(tag) ?: return null
        try {
            c.connect()
            c.timeout = 2000
            if (!ok(c.transceive(selectAid()))) return null
            if (!ok(c.transceive(selectFile(CC_FILE)))) return null
            if (!ok(c.transceive(selectFile(NDEF_FILE)))) return null
            val head = read(c, 0, 2) ?: return null
            val nlen = ((head[0].toInt() and 0xFF) shl 8) or (head[1].toInt() and 0xFF)
            if (nlen <= 0 || nlen > MAX_NDEF) return null
            val message = read(c, 2, nlen) ?: return null
            return uriOf(message)
        } finally { try { c.close() } catch (_: Exception) { } }
    }

    private fun selectAid(): ByteArray =
        byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, AID.size.toByte()) + AID + byteArrayOf(0x00)

    private fun selectFile(fid: Int): ByteArray =
        byteArrayOf(0x00, 0xA4.toByte(), 0x00, 0x0C, 0x02, (fid shr 8).toByte(), fid.toByte())

    private fun readCmd(offset: Int, len: Int): ByteArray =
        byteArrayOf(0x00, 0xB0.toByte(), (offset shr 8).toByte(), offset.toByte(), len.toByte())

    /** READ BINARY in CHUNK-sized pieces; a Type 4 tag answers at most 256 bytes and a long NDEF needs several. */
    private fun read(c: IsoDep, offset: Int, len: Int): ByteArray? {
        val out = ByteArray(len)
        var at = 0
        while (at < len) {
            val n = minOf(len - at, CHUNK)
            val r = c.transceive(readCmd(offset + at, n)) ?: return null
            if (!ok(r) || r.size < n + 2) return null
            System.arraycopy(r, 0, out, at, n)
            at += n
        }
        return out
    }

    private fun ok(r: ByteArray?): Boolean =
        r != null && r.size >= 2 && r[r.size - 2] == 0x90.toByte() && r[r.size - 1] == 0x00.toByte()

    /* ---------- NDEF message → the first URI record ---------- */

    private fun uriOf(m: ByteArray): String? {
        var i = 0
        while (i + 2 < m.size) {
            val head = m[i].toInt() and 0xFF
            val tnf = head and 0x07
            val short = head and 0x10 != 0
            val hasId = head and 0x08 != 0
            i++
            val typeLen = m[i].toInt() and 0xFF; i++
            val payloadLen = if (short) {
                m[i].toInt() and 0xFF
            } else {
                if (i + 4 > m.size) return null
                ((m[i].toInt() and 0xFF) shl 24) or ((m[i + 1].toInt() and 0xFF) shl 16) or
                    ((m[i + 2].toInt() and 0xFF) shl 8) or (m[i + 3].toInt() and 0xFF)
            }
            if (!short) i += 4
            val idLen = if (hasId) { val v = m[i].toInt() and 0xFF; i++; v } else 0
            if (payloadLen < 0 || i + typeLen + idLen + payloadLen > m.size) return null
            val type = String(m, i, typeLen, Charsets.US_ASCII); i += typeLen + idLen
            val payload = m.copyOfRange(i, i + payloadLen); i += payloadLen
            val url = when {
                tnf == TNF_WELL_KNOWN && type == "U" -> uriRecord(payload)
                tnf == TNF_ABSOLUTE_URI -> String(payload, Charsets.UTF_8)
                else -> null
            }
            if (!url.isNullOrEmpty()) return url
            if (head and 0x40 != 0) break   // ME: that was the last record
        }
        return null
    }

    private fun uriRecord(payload: ByteArray): String? {
        if (payload.isEmpty()) return null
        val code = payload[0].toInt() and 0xFF
        val prefix = if (code < URI_PREFIX.size) URI_PREFIX[code] else ""
        return prefix + String(payload, 1, payload.size - 1, Charsets.UTF_8)
    }

    /* ---------- a real NDEF tag: let the platform do it ---------- */

    private fun fromNdef(tag: Tag): String? {
        val n = Ndef.get(tag) ?: return null
        try {
            n.connect()
            val rec = n.ndefMessage?.records?.firstOrNull() ?: return null
            return try { rec.toUri()?.toString() } catch (_: Exception) { null }   // Uri, not String: the CI compile said so
        } finally { try { n.close() } catch (_: Exception) { } }
    }
}
