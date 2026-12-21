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

export function createShop({ h, api, toast, open, close, refresh, pl, T, billed, amtOf, amountRow, upiPay, state }) {
  // state: { jobs: () => jobs, sheetOpen: () => sh.open, pay: () => pay, setPay: v => pay = v }
  const PEND = "pl-shop-pend";
  const PEND_MS = 45 * 60000;   // long enough for a UPI app, its OTP and a phone call; short enough to expire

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
  const card = (j, mine, id) => (CARD[j.shop] ? CARD[j.shop](j, mine, id) : null);

  /* The sheet. The student pays first and the file is sent on their word, so the bill, the editable amount and the
     UPI link are the whole screen. */
  function sheet() {
    const j = state.jobs().find(x => x.id === state.pay()?.id);
    if (!j) { state.setPay(null); return close() }
    const total = billed(j), T$ = "Rs " + amtOf(state.pay());
    open([
      h("h2", null, "Send to the shop"),
      h("div", { class: "sub" }, `${T$} to ${state.pay().upi} \u00b7 pay first, the counter prints it`),
      h("div", { class: "bill" },
        h("div", { class: "bl" },
          h("span", null, j.file, h("small", null, `${j.pages} pages \u00b7 ${pl(T(j), "copy")} \u00b7 ${j.two ? "2-sided" : "1-sided"} \u00b7 ${j.colour ? "colour" : "B&W"}`)),
          h("b", null, "Rs " + total)),
        h("div", { class: "bl tot" }, h("span", null, "To pay"), h("b", null, "Rs " + total))),
      amountRow(state.pay()),
      amtOf(state.pay()) === total ? null : h("div", { class: "sub" }, `Bill is Rs ${total} \u00b7 the UPI note tells the shop this is an edited amount.`),
      h("div", { class: "two" },
        upiPay(state.pay(), T$, "shoppay"),
        h("button", { class: "big ghost narrow", "data-act": "close" }, "Not yet")),
      h("div", { class: "sub", style: "margin-top:12px" }, "After paying, come back and confirm \u2014 nothing is sent until you do."),
    ]);
  }

  /* Opening it: the shop's UPI comes from the server, because it is printed on the counter and not baked in here. */
  async function start(id) {
    const j = state.jobs().find(x => x.id === id);
    if (!j) return;
    if (state.cash()) return open([
      h("h2", null, "Send to the shop"),
      h("div", { class: "sub" }, `${j.file} \u00b7 pay Rs ${billed(j)} in cash at the counter. It prints once they take it.`),
      h("button", { class: "big", style: "margin-top:16px", "data-act": "shopcash", "data-id": id }, "Send, pay cash"),
    ]);
    let info;
    try { info = await api("/api/shop/info") } catch (e) { return toast(e.message || "Couldn\u2019t reach the shop") }
    if (!info || !info.upi) return toast("The shop has no UPI set up yet");
    const total = billed(j);
    state.setPay({ kind: "shop", id, who: info.name || "Xerox", upi: info.upi, b: { total }, amtx: String(total), tn: "PrintLoop " + String(j.file || "").slice(0, 24) });
    sheet();
  }

  async function send(id, cash) {
    const j = state.jobs().find(x => x.id === id);
    try {
      await api("/api/shop/send", { method: "POST", json: { id, cash: !!cash } });
      clear(); state.setPay(null); close();
      await refresh();
      toast("Sent \u00b7 the shop has it" + (j ? " (" + j.file + ")" : ""));
    } catch (e) { toast(e.message || "Couldn\u2019t send it to the shop") }
  }

  /* Asked on the way back from the UPI app, and once at boot for the case where the tab did not survive the trip. */
  function ask() {
    const p = read(); if (!p) return;
    if (Date.now() - (p.at || 0) > PEND_MS) return clear();
    if (state.sheetOpen() && state.pay()?.kind !== "shop") return;   // something else is on screen
    const j = state.jobs().find(x => x.id === p.id);
    if (!j || j.shop) return clear();                                 // already sent, or gone
    open([
      h("h2", null, "Did the payment go through?"),
      h("div", { class: "sub" }, `Rs ${p.amt} to the shop, for ${j.file}.`),
      h("div", { class: "two" },
        h("button", { class: "big", "data-act": "shopyes", "data-id": j.id }, "Yes, paid"),
        h("button", { class: "big ghost", "data-act": "shopno" }, "Not yet")),
      h("div", { class: "sub", style: "margin-top:12px" }, "Nothing has been sent to the shop yet."),
    ]);
  }

  // the tap on Pay: remembered before the phone leaves this page, because Android may not give the tab back
  function remember() { if (state.pay()?.kind === "shop") save({ id: state.pay().id, amt: amtOf(state.pay()), at: Date.now() }) }

  return {
    card, sheet, start, send, ask, remember, clear,
    // the card's own buttons
    here: id => api("/api/shop/collect", { method: "POST", json: { id } })
      .then(() => refresh()).then(() => toast("The counter knows you\u2019re here"))
      .catch(e => toast(e.message || "Couldn\u2019t tell the counter")),
    notYet: () => { clear(); close(); toast("Nothing sent \u00b7 the print is still yours") },
  };
}
