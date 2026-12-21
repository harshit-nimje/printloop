// The live room: one Durable Object per class ("g:<gid>"), per shop pair ("d:<code>"), per share ("s:<code>") and
// one for the desk ("g:desk"). It holds sockets and fans a message out; it stores nothing.
export class Hub {
  constructor(state) {
    this.s = state;
    /* 8.1.4 — the other half of the client's heartbeat (pages/app.js, ws.onopen). Set on the state, so the runtime
       answers a "pl-ping" with "pl-pong" itself instead of waking the Durable Object: sixty phones asking every 20 s
       costs nothing, and a phone whose socket died in a wifi/cellular handover now learns it in 45 s instead of never
       hearing from a connection it thinks is open. Try/catch because a Node test harness has neither the pair nor
       the method. */
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("pl-ping", "pl-pong")) } catch (_) { }
  }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/count") return new Response(String(this.s.getWebSockets("d").length)); // sockets in this room, PC included
    // a batch-only print is news for that batch alone: its sockets carry a "b<n>" tag
    // a private print is news for its owner and runner alone: every class socket also carries a "u<id>" tag
    if (u.pathname === "/ping") {
      const m = await req.text();
      // 8.1.6 — `many`: a list of events in one call, each carrying its own audience (ev.u / ev.b, as hubPing reads
      // them). A batch of 30 files used to be 30 calls into this object from one request.
      if (u.searchParams.get("many")) { for (const ev of JSON.parse(m)) this.fan(JSON.stringify(ev), ev.b, ev.u && ev.u.join(",")); return new Response("ok") }
      this.fan(m, u.searchParams.get("b"), u.searchParams.get("u"));
      return new Response("ok");
    }
    if (req.headers.get("Upgrade") !== "websocket") return new Response("ws only", { status: 426 });
    const k = u.searchParams.get("k") === "d" ? "d" : "g";
    if (k === "d" && this.s.getWebSockets("d").length >= 2) return new Response("room full", { status: 409 });
    if (k === "g" && this.s.getWebSockets("g").length >= 500) return new Response("too many", { status: 503 });
    const [c, sv] = Object.values(new WebSocketPair());
    const others = this.s.getWebSockets("d");
    this.s.acceptWebSocket(sv, k === "g" ? ["g", "b" + (u.searchParams.get("b") | 0), "u" + (u.searchParams.get("u") || "")] : [k]);
    if (k === "d" && others.length) { sv.send('{"t":"peer"}'); for (const w of others) try { w.send('{"t":"peer"}') } catch { } }
    return new Response(null, { status: 101, webSocket: c });
  }
  fan(m, b, us) {
    const ws = us != null ? us.split(",").filter(Boolean).flatMap(id => this.s.getWebSockets("u" + id)) : this.s.getWebSockets(b ? "b" + b : undefined);
    for (const w of ws) try { w.send(m) } catch { }
  }
  webSocketMessage(ws, m) {
    if (!this.s.getTags(ws).includes("d")) return; // group sockets are server-push only
    for (const w of this.s.getWebSockets("d")) if (w !== ws) try { w.send(m) } catch { }
  }
  webSocketClose(ws) {
    if (!this.s.getTags(ws).includes("d")) return;
    for (const w of this.s.getWebSockets("d")) if (w !== ws) try { w.send('{"t":"left"}') } catch { }
  }
  webSocketError(ws) { try { this.webSocketClose(ws) } catch { } }
}

// tell a class's room about an event: a private print reaches its owner and runner ("u"), a batch print its batch
// every event a request raised for one class, in one call (see /ping?many)
export const hubPingMany = (env, gid, evs) => env.HUB.get(env.HUB.idFromName("g:" + gid)).fetch("https://h/ping?many=1", { method: "POST", body: JSON.stringify(evs) });
export const hubPing = (env, gid, ev) => env.HUB.get(env.HUB.idFromName("g:" + gid)).fetch("https://h/ping" + (ev.u ? "?u=" + ev.u.map(encodeURIComponent).join(",") : ev.b ? "?b=" + ev.b : ""), { method: "POST", body: JSON.stringify(ev) });
