// scan.js — camera -> the six digits on the shop PC's screen.
// Rule one: getUserMedia is CALLED first and explained afterwards. A guard in front of it means a browser that hides
// navigator.mediaDevices never prompts, and then site settings show no Camera entry at all.
import { vq } from "./version.js";
const IN_APP = /FBAN|FBAV|Instagram|WhatsApp|MicroMessenger|Snapchat|Line\/|GSA\/|; wv\)/i;

async function why(e) {
  const md = !!navigator.mediaDevices, name = e?.name || "Error";
  const perm = await (navigator.permissions?.query({ name: "camera" }).then(p => p.state, () => "?") ?? "?");
  const state = `https:${isSecureContext ? "yes" : "no"} \u00b7 camera API:${md ? "yes" : "no"} \u00b7 permission:${perm} \u00b7 error:${name}`;
  let msg;
  if (!md) msg = IN_APP.test(navigator.userAgent) ? "This in-app browser hides the camera. Open the PrintLoop link in Chrome or Safari." : isSecureContext ? "This browser doesn\u2019t give web pages a camera." : "The camera needs an https page.";
  else if (name === "NotAllowedError" || name === "SecurityError") msg = perm === "denied" ? "The camera is blocked for this site. Allow it in the browser\u2019s site settings, then scan again." : "Camera permission wasn\u2019t granted. Tap Scan again and choose Allow.";
  else if (name === "NotFoundError" || name === "OverconstrainedError") msg = "No camera found on this phone.";
  else if (name === "NotReadableError" || name === "AbortError") msg = "Another app is using the camera. Close it and scan again.";
  else msg = "The camera didn\u2019t start.";
  return { msg, state };
}

// Returns at once. stop() is safe at any moment, even before the permission prompt is answered.
// opts.raw hands back the whole decoded string instead of the six digits: the Share tab's QR carries the
// code and the encryption key in one link, so it needs the text, not just the number.
export function startScan(video, onCode, onFail, opts = {}) {
  let stopped = false, stream = null, timer = 0;
  const stop = () => { stopped = true; clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; try { video.srcObject = null } catch (_) { } };
  (async () => {
    try {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }) }
      catch (_) { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }) } // some Android builds reject the first shape with a denial-looking error
    } catch (e) { if (!stopped) onFail(await why(e)); return }
    if (stopped) return stop();
    video.srcObject = stream; video.muted = true; video.setAttribute("playsinline", "");
    try { await video.play() } catch (_) { }
    let det = null, jsqr = null;
    try { if ("BarcodeDetector" in self) det = new BarcodeDetector({ formats: ["qr_code"] }) } catch (_) { }
    if (!det) { try { jsqr = (await import(vq("./jsqr.js"))).default } catch (_) { stop(); return onFail({ msg: "Couldn\u2019t load the scanner. Type the code instead.", state: "decoder:missing" }) } } // iOS Safari has no BarcodeDetector
    if (stopped) return; // stopped while the decoder loaded: a timer started now would never be cleared
    const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
    let busy = false;
    timer = setInterval(async () => {
      if (stopped || busy || video.readyState < 2 || !video.videoWidth) return; busy = true;
      try {
        let text = "";
        if (det) text = (await det.detect(video))[0]?.rawValue || "";
        else { const w = Math.min(640, video.videoWidth), ht = Math.round(w * video.videoHeight / video.videoWidth); cv.width = w; cv.height = ht; cx.drawImage(video, 0, 0, w, ht); const im = cx.getImageData(0, 0, w, ht); text = jsqr(im.data, w, ht, { inversionAttempts: "dontInvert" })?.data || "" }
        if (opts.raw) { if (text && !stopped) { stop(); onCode(text) } }
        else { const m = text.match(/(?:^|\D)(\d{6})(?:\D|$)/); if (m && !stopped) { stop(); onCode(m[1]) } }
      } catch (_) { } finally { busy = false }
    }, 200);
  })();
  return { stop };
}
