import { WSB, ice, kind } from "./core.js";
import { h, mount, list } from "./ui.js";
const $ = s => document.querySelector(s), AUTO_CLEAR = 10 * 60000;
const BACK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M15 5l-7 7 7 7" }));
const fileType = n => /\.pdf$/i.test(n) ? "application/pdf" : /\.(png|jpe?g)$/i.test(n) ? "image/" + n.split(".").pop().toLowerCase().replace("jpg", "jpeg") : "application/octet-stream";
let ws = null, raf = 0, clr = 0, got = 0, status = "", files = [];

export function shopView() {
  document.title = "PrintLoop \u00b7 Shop PC";
  const app = $("#app");
  app.innerHTML = "";
  let input = h("input", { type: "text", id: "sc", inputmode: "numeric", maxlength: "6", placeholder: "000000", style: "font-size:32px;height:72px;text-align:center;letter-spacing:10px", autocomplete: "off" });
  let go = h("button", { class: "big", id: "go" }, "Receive files");
  let res = h("div", { id: "sres", class: "sub", role: "status" });
  let fl = h("div", { id: "fl", style: "display:flex;flex-direction:column;gap:12px" });
  let nx = h("button", { class: "big ghost", id: "nx", hidden: true }, "Clear files \u00b7 next runner");
  mount(app, h("div", { style: "display:flex;flex-direction:column;height:100%" },
    h("header", { class: "top" }, h("div", { class: "av", style: "--c:var(--accent)" }, "P"),
      h("div", null, h("h1", null, "Shop PC"), h("p", null, "Type the code from the runner\u2019s phone"))),
    h("div", { id: "runbody" }, input, go, res, fl, nx)));
  [input, go, res, fl, nx] = ["#sc", "#go", "#sres", "#fl", "#nx"].map(s => $(s)); // h() gives vnodes; wire the real elements

  go.onclick = () => { const c = input.value.trim(); /^\d{6}$/.test(c) ? receive(c) : (res.textContent = "Enter the 6 digits") };
  input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go.click() } }; // must not return false: an on* handler that returns false cancels the keystroke
  nx.onclick = reset;
  input.focus();

  const syncFiles = () => {
    list(fl, files.map((f, i) => ({
      k: "f" + i, v: h("div", { class: "job" },
        h("div", { class: "file" },
          h("div", { class: "ico" }, kind(f.name) === "pdf" ? "PDF" : "IMG"),
          h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, `${f.owner} \u00b7 ${f.pages} pages`))),
        h("div", { class: "chips" }, h("span", { class: "chip" }, f.colour ? "Colour" : "B&W"), h("span", { class: "chip" }, f.two ? "2-sided" : "1-sided"), h("span", { class: "chip due" }, f.copies + "\u00d7 copy")),
        f.note ? h("div", { class: "note" }, f.note) : null,
        f.state === "recv" ? h("div", { class: "prog" }, h("i")) : null,
        f.state === "recv" ? h("div", { class: "sub" }, `Receiving\u2026 ${Math.round((f.bytes / Math.max(1, f.size)) * 100)}%`) : null,
        f.state === "ok" ? h("div", { class: "two" },
          h("a", { class: "big", href: f.url, target: "_blank", rel: "noopener" }, "Open & print"),
          h("a", { class: "big ghost", href: f.url, download: f.name }, "Save")) : null,
        f.state === "bad" ? h("div", { class: "warn" }, f.why) : null,
      )
    })));
  };

  function reset() {
    clearTimeout(clr); files.forEach(f => f.url && URL.revokeObjectURL(f.url)); files = []; got = 0; status = "";
    if (ws) { ws.onclose = null; ws.close(); ws = null }
    syncFiles(); res.textContent = ""; input.value = ""; nx.hidden = true; input.focus();
  }

  async function receive(code) {
    reset();
    status = "Connecting\u2026"; res.textContent = status;
    const servers = await ice(); let pc, cur = null;
    const w = ws = new WebSocket(WSB + `/ws/d?code=${code}&role=pc`);
    const fail = () => { res.textContent = "Invalid, expired or already-used code"; };
    w.onerror = fail;
    w.onclose = () => { if (!got && !pc) fail() };
    w.onmessage = async e => {
      const m = JSON.parse(e.data);
      if (m.t === "sdp") {
        if (pc) pc.close();
        pc = new RTCPeerConnection({ iceServers: servers });
        pc.onicecandidate = ev => ev.candidate && w.send(JSON.stringify({ t: "ice", c: ev.candidate }));
        pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && !got) res.textContent = "Couldn\u2019t connect to the phone. Put the phone on mobile data and try a new code." };
        pc.ondatachannel = ev => {
          const dc = ev.channel; dc.binaryType = "arraybuffer";
          res.textContent = "Connected \u00b7 receiving\u2026";
          let chunks = [];
          dc.onmessage = x => {
            if (typeof x.data !== "string") { chunks.push(x.data); if (cur) { cur.bytes += x.data.byteLength; if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncFiles() }) } return }
            const d = JSON.parse(x.data);
            if (d.t === "meta") {
              cur = { name: String(d.name || "file"), owner: String(d.owner || ""), pages: +d.pages | 0, colour: !!d.colour, two: !!d.two, copies: +d.copies | 0, note: String(d.note || ""), size: +d.size || 0, bytes: 0, state: "recv", url: "", why: "" };
              chunks = []; files.push(cur); syncFiles();
            } else if (d.t === "end" && cur) {
              if (!(cur.size > 0)) { cur.state = "bad"; cur.why = "File missing on the phone. Ask the owner to resend." }
              else if (cur.bytes !== cur.size) { cur.state = "bad"; cur.why = "Transfer incomplete. Run it again." }
              else { cur.url = URL.createObjectURL(new Blob(chunks, { type: fileType(cur.name) })); cur.state = "ok"; got++ }
              chunks = []; cur = null; syncFiles();
            } else if (d.t === "done") {
              status = `${got} file${got === 1 ? "" : "s"} received \u00b7 clears in 10 min`;
              res.textContent = status; nx.hidden = false; clr = setTimeout(reset, AUTO_CLEAR);
            }
          };
        };
        await pc.setRemoteDescription(m.d); await pc.setLocalDescription(await pc.createAnswer()); w.send(JSON.stringify({ t: "sdp", d: pc.localDescription }));
      } else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
      else if (m.t === "left" && !got) res.textContent = "Phone disconnected";
    };
  }
}
