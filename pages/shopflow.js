// shopflow.js — the student's side of the counter.
//
// 7.18.0 — this was the last feature still living inside app.js (3,042 lines): the shop sheet, the payment that
// survives a trip to a UPI app, the four card states, and the handlers behind them. The desk side got its own module
// (`desk-pdf.js`, pure and tested as a document); the student side never did, so every shop change edited the
// biggest file in the repo. It is a factory rather than a module of free functions because it needs the app's own
// machinery — the sheet, the API, the feed, the price list — and passing those in is cheaper to read than importing
// them and hoping nothing cycles.
//
// What it does NOT do: price anything itself. `billed`, `amtOf` and the amount row all come from the app, which
// comes from core.js. A shop that quoted its own numbers would drift from the desk's within a release.
import { pickupCode } from "./core.js";

export function createShop({ h, api, toast, open, close, refresh, paint, pl, T, billed, amtOf, amountRow, upiPay, state }) {
  // state: { jobs: () => jobs, sheetOpen: () => sh.open, pay: () => pay, setPay: v => pay = v }
  const PEND = "pl-shop-pend";
  const PEND_MS = 45 * 60000;   // long enough for a UPI app, its OTP and a phone call; short enough to expire
  let lastPay = null;           // what ask() is asking about, for the reply that arrives after the sheet is gone

  const save = o => { try { localStorage.setItem(PEND, JSON.stringify(o)) } catch (_) { } };
  const read = () => { try { return JSON.parse(localStorage.getItem(PEND) || "null") } catch (_) { return null } };
  const clear = () => { try { localStorage.removeItem(PEND) } catch (_) { } };

  /* The card, one entry per state in pages/rules.js SHOP. Nodes only: no state is invented here that the worker
     would refuse. A state with no entry ("collected") is settled and falls through to the normal card. */
  const CARD = {
    // legacy rows: queued before the student paid up front
    q: (j, mine, id) => {
      const amt = "Rs " + billed(j);
      return mine
        ? [h("span", { class: "status" }, "At the shop \u00b7 " + amt),
          h("button", { class: "act ghost danger", "data-act": "wd", "data-id": id }, "Withdraw"),
          h("span", { class: "status" }, "Pay cash at the counter")]
        : [h("span", { class: "status" }, "Sent to the shop \u00b7 " + amt)];
    },
    paid: () => [h("span", { class: "status" }, "Accepted by the shop \u00b7 queued to print")],
    // the pile on the counter is silent; this is what turns a printed order into somebody standing at the window
    printed: (j, mine, id) => [h("span", { class: "status" }, "Printed \u00b7 "),
      h("button", { class: "act green", "data-act": "shophere", "data-id": id }, "I\u2019m here")],
    // at the window: the four digits the counter asks for, from the same function the desk uses
    collecting: (j, mine, id) => [h("span", { class: "status" }, "At the counter \u00b7 show code "),
      h("b", { class: "pcode" }, pickupCode(id))],
  };
  /* 8.1.1 — the runner's card. A file a runner carried to the counter is not a receipt: it is a job with four
     states of its own, and the two that matter are "printed" (tap I'm here) and "collected" (hand the sheets
     back, then swipe to finish). The owner-side states above are for a print nobody carried. */
  const RUNNER = {
    paid: () => [h("span", { class: "status" }, "At the shop \u00b7 queued to print")],
    printed: (j, mine, id) => [h("span", { class: "status" }, "Printed at the shop \u00b7 "),
      h("button", { class: "act green", "data-act": "shophere", "data-id": id }, "I\u2019m at the counter")],
    collecting: (j, mine, id) => [h("span", { class: "status" }, "At the counter \u00b7 show code "),
      h("b", { class: "pcode" }, pickupCode(id))],
    collected: () => [h("span", { class: "status" }, "Collected \u00b7 hand the sheets back, then swipe to finish")],
  };
  const card = (j, mine, id) => !j.shop ? null
    : j.runner ? (j.runner === state.me()?.id && RUNNER[j.shop] ? RUNNER[j.shop](j, mine, id) : null)
    : (j.status !== "taken" && CARD[j.shop] ? CARD[j.shop](j, mine, id) : null);

  /* The sheet. The student pays first and the file is sent on their word, so the bill, the editable amount and the
     UPI link are the whole screen.
     8.1.1 — the same screen now takes a whole run: `pay.ids` is every file the runner is handing over, one bill, one
     payment. Sending to the shop is prepaid, so this is the only way in — there is no "pay at the counter". */
  function sheet() {
    const p = state.pay();
    const list = p?.ids ? state.jobs().filter(x => p.ids.includes(x.id)) : [state.jobs().find(x => x.id === p?.id)].filter(Boolean);
    if (!list.length) { state.setPay(null); return close() }
    const total = list.reduce((s, j) => s + billed(j), 0), T$ = "Rs " + amtOf(p);
    open([
      h("h2", null, "Send to the shop"),
      h("div", { class: "sub" }, `${T$} to ${p.upi} \u00b7 pay first, the counter prints it`),
      h("div", { class: "bill" },
        ...list.map(j => h("div", { class: "bl" },
          h("span", null, j.file, h("small", null, `${j.pages} pages \u00b7 ${pl(T(j), "copy")} \u00b7 ${j.two ? "2-sided" : "1-sided"} \u00b7 ${j.colour ? "colour" : "B&W"}`)),
          h("b", null, "Rs " + billed(j)))),
        h("div", { class: "bl tot" }, h("span", null, list.length > 1 ? `${list.length} files` : "To pay"), h("b", null, "Rs " + total))),
      amountRow(p),
      amtOf(p) === total ? null : h("div", { class: "sub" }, `Bill is Rs ${total} \u00b7 the UPI note tells the shop this is an edited amount.`),
      h("div", { class: "two" },
        upiPay(p, T$, "shoppay"),
        h("button", { class: "big ghost narrow", "data-act": "close" }, "Not yet")),
      h("div", { class: "sub", style: "margin-top:12px" }, "After paying, come back and confirm \u2014 nothing is sent until you do."),
    ]);
  }

  /* Opening it: the shop's UPI comes from the server, because it is printed on the counter and not baked in here. */
  async function start(id) {
    const j = state.jobs().find(x => x.id === id);
    if (!j) return;
    let info;
    try { info = await api("/api/shop/info") } catch (e) { return toast(e.message || "Couldn\u2019t reach the shop") }
    if (!info || !info.upi) return toast("The shop has no UPI set up yet");
    const total = billed(j);
    state.setPay({ kind: "shop", id, who: info.name || "Xerox", upi: info.upi, b: { total }, amtx: String(total), tn: "PrintLoop " + String(j.file || "").slice(0, 24) });
    sheet();
  }

  /* 8.1.1 — the run's own bill: every file the runner is carrying, one amount, one UPI note. */
  async function startRun(ids) {
    const list = state.jobs().filter(x => ids.includes(x.id));
    if (!list.length) return toast("Nothing left to send");
    let info;
    try { info = await api("/api/shop/info") } catch (e) { return toast(e.message || "Couldn\u2019t reach the shop") }
    if (!info || !info.upi) return toast("The shop has no UPI set up yet");
    const total = list.reduce((s, j) => s + billed(j), 0);
    state.setPay({ kind: "shop", ids: list.map(j => j.id), who: info.name || "Xerox", upi: info.upi, b: { total }, amtx: String(total), tn: "PrintLoop \u00b7 " + (list.length === 1 ? String(list[0].file || "").slice(0, 24) : list.length + " files") });
    sheet();
  }

  async function send() {
    // the sheet's payment, or the one ask() is still asking about: a phone that came back from a UPI app has no
    // sheet on screen and the pending record is the only thing that remembers what it was for
    const p = state.pay() || lastPay;
    if (!p) return;
    const run = !!p.ids, n = run ? p.ids.length : 1;
    try {
      if (run) {
        await api("/api/shop/run", { method: "POST", json: {} });
        /* 8.1.7 — the run bar moves here, on the answer, not after the round trip that follows it. `refresh()` is a
           reconcile. Waiting for it left the bar collapsed for as long as /api/state took, and looking dead when it
           failed — which is exactly "I sent it and nothing happened, then I reloaded and it said the server was
           busy". The rows are already the server's: it just answered `sent: n`. */
        for (const j of state.jobs()) if ((p.ids || []).includes(j.id) && !j.shop) j.shop = "paid";
      } else {
        await api("/api/shop/send", { method: "POST", json: { id: p.id } });
        const j = state.jobs().find(x => x.id === p.id); if (j && !j.shop) j.shop = "paid";
      }
      paint();   // the bar, the cards and the strip, now
      clear(); state.setPay(null); close();
      await refresh();
      toast(run ? `Sent \u00b7 the shop has ${pl(n, "file")}` : "Sent \u00b7 the shop has it");
    } catch (e) { toast(e.message || "Couldn\u2019t send it to the shop") }
  }

  /* Asked on the way back from the UPI app, and once at boot for the case where the tab did not survive the trip. */
  function ask() {
    const p = read(); if (!p) return;
    if (Date.now() - (p.at || 0) > PEND_MS) return clear();
    if (state.sheetOpen() && state.pay()?.kind !== "shop") return;   // something else is on screen
    const list = (p.ids || [p.id]).map(i => state.jobs().find(x => x.id === i)).filter(Boolean);
    if (!list.length || list.every(j => j.shop)) return clear();     // already sent, or gone
    const one = list.length === 1;
    lastPay = { kind: "shop", id: p.id, ids: p.ids || null };
    open([
      h("h2", null, "Did the payment go through?"),
      h("div", { class: "sub" }, `Rs ${p.amt} to the shop, for ${one ? list[0].file : pl(list.length, "file")}.`),
      h("div", { class: "two" },
        h("button", { class: "big", "data-act": "shopyes", "data-id": one ? list[0].id : "" }, "Yes, paid"),
        h("button", { class: "big ghost", "data-act": "shopno" }, "Not yet")),
      h("div", { class: "sub", style: "margin-top:12px" }, "Nothing has been sent to the shop yet."),
    ]);
  }

  // the tap on Pay: remembered before the phone leaves this page, because Android may not give the tab back
  function remember() { const p = state.pay(); if (p?.kind === "shop") save({ id: p.id, ids: p.ids || null, amt: amtOf(p), at: Date.now() }) }

  return {
    card, sheet, start, startRun, send, ask, remember, clear,
    // the card's own buttons: the owner says "I'm here" for a print nobody carried, the runner for the ones they did
    here: id => api("/api/shop/collect", { method: "POST", json: { id } })
      .then(() => refresh()).then(() => toast("The counter knows you\u2019re here"))
      .catch(e => toast(e.message || "Couldn\u2019t tell the counter")),
    notYet: () => { clear(); close(); toast("Nothing sent \u00b7 the print is still yours") },
  };
}
