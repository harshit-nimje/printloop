// ledger.js — the khatabook: who owes what, and why.
//
// Two lists, one row per person, never one row per print: the whole point of a ledger is that you look at it once
// and know who to chase and who to pay. Only money that has moved is in the number — a print still in a run is
// counted separately and said out loud underneath, because a total that includes work not done yet is a total
// nobody trusts.
//
// Nothing here touches the money: the app's one rule is that it never does. A row says who, how much and why, and
// the paying happens in the person's own UPI app.
//
// totals() is pure arithmetic over the feed, so it is the first screen that can be tested as a function of data
// rather than as a page in a browser. The two views take the handful of helpers app.js owns — h, mountAll, the
// avatar, the name, the back arrow, the sheet and the UPI link — as arguments, which is the same seam opt.js and
// net.js use.

import { bill, payers, party, pl, T } from "./core.js";

export function totals(jobs, meId) {
  const coll = new Map(), pay = new Map(), soonC = new Map(), soonP = new Map();
  const add = (m, u, j, amt) => {
    const e = m.get(u) || { u, total: 0, jobs: [] };
    e.total += amt; e.jobs.push({ j, amt }); m.set(u, e);
  };
  for (const j of jobs) {
    const carried = j.runner === meId, done = j.status === "printed";
    // to collect: every payer on a print I fronted, minus whoever has already settled
    if (carried) for (const u of payers(j)) {
      if (u === meId || j.pays?.[u]) continue;
      const amt = bill(j, u).total;
      if (amt) add(done ? coll : soonC, u, j, amt);
    }
    // to pay: my share of a print somebody else carried, owed to whoever carried it
    if (!carried && party(j, meId) && !j.pays?.[meId] && j.runner) {
      const amt = bill(j, meId).total;
      if (amt) add(done ? pay : soonP, j.runner, j, amt);
    }
  }
  const tot = m => [...m.values()].reduce((a, e) => a + e.total, 0);
  return { coll, pay, soonC, soonP, cTotal: tot(coll), pTotal: tot(pay), cSoon: tot(soonC), pSoon: tot(soonP) };
}
export function createLedger({ h, mountAll, av, name, back, open, upi: upiLink }) {
  let tab = "collect";
  const money = n => "Rs " + n;

  function view(jobs, meId) {
    const L = totals(jobs, meId), on = tab !== "pay", money = n => "Rs " + n;
    const map = on ? L.coll : L.pay, total = on ? L.cTotal : L.pTotal, soon = on ? L.cSoon : L.pSoon;
    const rows = [...map.values()].sort((a, b) => b.total - a.total);
    const tabBtn = (v, label, amt) => h("button", { class: "ledtab" + ((v === "collect") === on ? " on" : ""), role: "tab",
      "aria-selected": String((v === "collect") === on), "data-act": "ledtab", "data-v": v },
      h("span", null, label), h("b", null, money(amt)));
    return [
      h("header", { class: "top" },
        h("button", { class: "ib", "data-act": "ledback", "aria-label": "Back" }, back),
        h("div", null, h("h1", null, "Ledger"), h("p", null, "Who owes what, and why"))),
      h("div", { class: "ledbody" },
        h("div", { class: "ledtabs", role: "tablist", "aria-label": "Ledger" },
          tabBtn("collect", "To collect", L.cTotal), tabBtn("pay", "To pay", L.pTotal)),
        h("div", { class: "ledsum" },
          h("b", null, money(total)),
          h("span", null, rows.length
            ? (on ? `from ${rows.length} classmate${rows.length === 1 ? "" : "s"}` : `to ${rows.length} classmate${rows.length === 1 ? "" : "s"}`)
            : (on ? "nobody owes you" : "nothing to pay"))),
        ...rows.map(e => h("button", { class: "ledrow", "data-act": "ledopen", "data-id": e.u, "data-on": on ? "1" : "0" },
          av(e.u, "sm"),
          h("div", { class: "grow" },
            h("div", { class: "ledname" }, name(e.u)),
            h("div", { class: "sub" }, `${e.jobs.length} print${e.jobs.length === 1 ? "" : "s"} \u00b7 ${on ? "owes you" : "you owe"}`)),
          h("b", { class: "ledamt" }, money(e.total)),
          h("span", { class: "chev", "aria-hidden": "true" }, "\u203a"))),
        soon ? h("div", { class: "ledfoot" }, `${money(soon)} ${on ? "more to collect" : "more to pay"} once ${on ? "your" : "their"} run is finished.`) : null,
        h("div", { class: "ledfoot" }, "Money moves between you and them on UPI, in your own app. PrintLoop never holds it.")),
    ];
  }

  function person(u, on, jobs, meId) {
    const e = totals(jobs, meId)[on ? "coll" : "pay"].get(u); if (!e) return;
    const who = name(u), money = n => "Rs " + n, side = on ? u : meId;
    const how = j => (bill(j, side).ls || []).map(l => l.d ? `${l.t} \u00b7 ${l.d}` : l.t).join(" \u00b7 ");
    /* 6.6.0 — pay the person, not the print: one link for the whole debt, for the amount on the rows above. The
       UPI id is the one the server already sends on a printed print this person carried (j.upi) — the ledger adds
       no field and never sees an id it is not owed. Nothing is sent from here: the intent opens the phone's own
       UPI app, and the record still settles from the card, where the server prices it. */
    const upi = on ? "" : (e.jobs.map(x => x.j.upi).find(Boolean) || "");
    open([
      h("h2", null, who),
      h("div", { class: "sub" }, on ? `${who} owes you ${money(e.total)}` : `You owe ${who} ${money(e.total)}`),
      h("div", { class: "bill", style: "margin-top:12px" },
        ...e.jobs.map(({ j, amt }) => h("div", { class: "bl" },
          h("span", null, j.file, h("small", null, how(j) || pl(j.pages * T(j), "page"))),
          h("b", null, money(amt)))),
        h("div", { class: "bl tot" }, h("span", null, "Total"), h("b", null, money(e.total)))),
      h("div", { class: "sub", style: "margin-top:12px;line-height:1.5" }, on
        ? `That is what the xerox charged, split by who printed what. ${who} pays you on UPI, in their own app.`
        : `The lines above are what the machine charged for your share. Paying opens your UPI app with the amount filled in \u2014 nothing is sent from PrintLoop.`),
      // to collect: one way out. to pay: the way out and the way to actually pay it, in the row the sheet uses
      on
        ? h("button", { class: "big", style: "margin-top:14px", "data-act": "close" }, "Done")
        : h("div", { class: "two", style: "margin-top:14px" },
          upi
            ? h("a", { class: "big", rel: "noopener", href: upiLink({ upi, who, b: { total: e.total }, amtx: String(e.total), tn: `PrintLoop \u00b7 ${e.jobs.length} print${e.jobs.length === 1 ? "" : "s"}` }) }, `Pay ${money(e.total)} with UPI`)
            // no UPI id on any of the prints: say so instead of opening an intent with an empty payee
            : h("button", { class: "big", disabled: true, title: `${who} has not added a UPI ID` }, "No UPI ID to pay"),
          h("button", { class: "big ghost narrow", "data-act": "close" }, "Done")),
    ]);
  }


  return {
    totals, view, person,
    get tab() { return tab },
    set tab(v) { tab = v === "pay" ? "pay" : "collect" },
  };
}
