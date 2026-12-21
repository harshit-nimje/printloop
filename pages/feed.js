// feed.js — the card in the class chat, and the four rows it is built from.
//
// 7.26.0 — this was the middle of pages/app.js (3,062 lines): the timeline, the action row, the chips, the
// copies line and the card that stacks them. Nothing here decides anything or talks to the server — a button
// carries `data-act` and `data-id`, and app.js's one click listener does the rest — so the whole block is a pure
// function of (job, viewer) and can be tested without a DOM. That is the same seam shopflow.js took for the
// student's side of the counter in 7.18.0, and the reason to take it here is the same: every feed change used to
// edit the biggest file in the repo.
//
// What it does NOT own: the upload block that sits in the chat before the server has the file (it has a lifecycle
// and an IntersectionObserver), "who has seen this" (it reads /api/state), and the click handler. Those stay in
// app.js, which is what draws the feed, not what a card is.

import { h, fileIco, stepperV } from "./ui.js";
import { T, bill, billed, cost, due, goneAt, isOrder, left, pl, ppOf, stale } from "./core.js";

/* `state` is four getters and one Set, because the app reassigns them:
     me     — who is looking (reassigned on sign-in)
     flash  — the id of the card that just moved, for the one-frame highlight
     runs   — the open runs, which a chip names
     sel    — the selection Set (mutated in place, never replaced, and declared later in the module)
   `shop` is the counter's card dispatcher (pages/shopflow.js), read at paint time: the shop sheet is created
   later in the module than this factory, and a card must not be built before it exists. */
export function createFeed({ name, av, eye, state, shop }) {
  const me = () => state.me();
  const runs = () => state.runs();

  // the four steps of a print, and where this one is on them
  function timeline(j) {
    const i = { open: 0, taken: 1, printed: 2, paid: 3 }[j.status] ?? 0;
    // 7.26.0 — the printed step used to read "Printed · collect from <runner>", and action() renders "Collect from
    // <runner>" with the Received button forty pixels below it: the same sentence twice, one line apart, with the
    // name as the only thing that varies. The timeline says where the print is; the action row says what to do.
    const l = ["Waiting for a runner", j.sent ? ["Printing \u00b7 ", h("b", null, name(j.runner))] : ["Accepted by ", h("b", null, name(j.runner))], "Printed", `Paid \u00b7 Rs ${cost(j)}`][i];
    return h("div", { class: "tl" },
      h("div", { class: "status" }, ...(Array.isArray(l) ? l : [l])),
      h("div", { class: "bars" + (i === 3 ? " paid" : "") }, ...[0, 1, 2, 3].map(n => h("i", { class: n <= i ? "on" : "" }))));
  }

  /* What the person can do about this print, in their own words. Every branch is a status the server also knows
     (pages/rules.js), so the card never offers an act the worker would refuse. */
  function action(j) {
    const mine = j.owner === me().id, id = j.id;
    /* 7.0.0 — a print handed to the shop instead of to a classmate (src/routes/desk.js). There is no runner and no
       run: the card is the receipt. Money goes straight to the shop's own UPI before the paper exists, and the card
       only ever says where the order stands — sent, paid, printed, collect. */
    // 7.7.0 — a shop order's card is a dispatcher over the states pages/rules.js declares, not a chain of ifs here.
    // A state with no entry ("collected") is a settled print and falls through to the normal card below. 7.18.0 — the
    // dispatcher itself lives in pages/shopflow.js with the rest of the student's side of the counter.
    { const shopCard = shop().card(j, mine, id); if (shopCard) return shopCard }
    if (j.status === "open" && mine && stale(j)) {
      const hrs = Math.max(1, Math.round((goneAt(j) - Date.now()) / 36e5));
      // the chip on the same card already says Overdue: this line is only the clock
      return [h("span", { class: "status" }, `${hrs < 48 ? hrs + "h" : Math.round(hrs / 24) + "d"} left`),
        h("button", { class: "act ghost danger", "data-act": "wd", "data-id": id }, "Remove"),
        h("button", { class: "act", "data-act": "renew", "data-id": id }, "Renew")];
      // a stale print keeps its two actions: Carry it lives on a live print and in "+ Add jobs", which lists
      // every open print including this one
    }
    if (isOrder(j) && j.status !== "printed") {
      // you buy the whole cart or nothing: no +1 copies, no page stepper. A printed order falls through
      // to the shared printed block, because that is where the pay button lives.
      if (j.status === "open") return mine
        ? [h("span", { class: "status" }, "Waiting for a classmate"), h("button", { class: "act ghost danger", "data-act": "wd", "data-id": id }, "Withdraw")]
        : [h("span", { class: "status" }, "Rs " + cost(j) + " to buy \u00b7 pick it up in your run")];
      if (j.status === "taken") return j.runner === me().id
        ? [h("span", { class: "status" }, "In your run"), h("button", { class: "act ghost", "data-act": "run" }, "Open run")]
        : [h("span", { class: "status" }, "Being brought by " + name(j.runner))];
    }
    if (j.status === "open") {
      if (mine) return [h("span", { class: "status" }, "Copies"), stepperV(j.copies, "mc", id),
        h("button", { class: "act ghost danger", "data-act": "wd", "data-id": id }, "Withdraw"),
        h("button", { class: "act", "data-act": "take1", "data-id": id, title: "Carry this to the xerox yourself" }, "Carry it")];
      const w = j.wants?.[me().id];
      if (w) return [h("span", { class: "status" }, "Your copies \u00b7 ", h("b", null, "Rs " + bill(j, me().id).total)), stepperV(w, "wc", id)];
      return [h("span", { class: "status" }, "Need a copy too?"), h("button", { class: "act", "data-act": "wc+", "data-id": id }, "+ 1 copy \u00b7 Rs " + ppOf(j))];
    }
    // 8.1.1 — a file a runner carried to the counter is not "in your run" on anyone else's card: it says where the
    // paper is, and that the runner is the one to ask for it.
    if (j.shop && j.status === "taken") {
      const w = j.shop === "paid" ? "At the shop \u00b7 queued to print"
        : j.shop === "collected" ? "Collected \u00b7 collect it from " + name(j.runner)
        : "Printed at the shop \u00b7 collect it from " + name(j.runner);
      return [h("span", { class: "status" }, w)];
    }
    if (j.status === "taken") return j.runner === me().id
      ? [h("span", { class: "status" }, "In your run"), h("button", { class: "act ghost", "data-act": "run" }, "Open run")]
      : [h("span", { class: "status" }, `${pl(T(j), "copy")} \u00b7 ${j.pages * T(j)} pages`)];
    if (j.status === "printed") {
      // carrying covers your own print as well: a self-carried job settles itself on print, so this is only the
      // case where classmates joined it and you are the one collecting from them
      const p = j.pays?.[me().id], carrying = j.runner === me().id;
      // carrying it means you already handed the xerox the money for your own copies: no bill, no "Received"
      if (carrying) {
        const got = Object.values(j.pays || {}).reduce((s, x) => s + ((x && x.a) || 0), 0);
        // carrying your own print: nothing changes hands, but the xerox still wants its money, so say how much
        if (!got && j.owner === me().id) return [h("span", { class: "status" }, `Billed Rs ${billed(j)} \u00b7 you pay the xerox`)];
        return [h("span", { class: "status" }, got ? `Collected Rs ${got} of ${cost(j)}` : `You carried this \u00b7 Rs ${cost(j)} to collect`)];
      }
      if (mine || j.wants?.[me().id]) return p
        ? [h("span", { class: "status" }, `You paid Rs ${p.a} \u00b7 ${p.m === "cash" ? "cash" : "UPI"} \u2713`)]
        : [h("span", { class: "status" }, "Collect from ", h("b", null, name(j.runner))), h("button", { class: "act green", "data-act": "pay", "data-id": id }, "\u2713 Received")];
      return [h("span", { class: "status" }, "Waiting for " + name(j.owner))];
    }
    return [h("span", { class: "status" }, isOrder(j) ? "Rs " + cost(j) : `${pl(j.pages * T(j), "page")}`)];
  }

  const plus = j => { const e = Object.entries(j.wants || {}); return e.length ? h("div", { class: "sub" }, "+1 copies \u00b7 " + e.map(([u, n]) => `${u === me().id ? (j.runner === me().id ? "You (carrying, free)" : "You") : name(u)} \u00d7${n}`).join(", ")) : null };
  const clearsIn = d => { const l = d + 864e5 - Date.now(); return "Removed in " + Math.max(1, Math.round(l / 36e5)) + "h" };
  // a claim has a clock, and showing it is what makes it real: "24m left" on the runner's own card
  // 8.1.1 — not once the file is at the shop. That clock is the counter's, not the runner's: all the runner has left
  // to do is collect, so a countdown there was counting down to nothing. Past it the card says Late, which is the one
  // thing the class still needs to know.
  const leaseChip = j => {
    if (j.status !== "taken") return null;
    const m = left(j);
    if (j.shop) return m != null && m <= 0 ? h("span", { class: "chip urgent" }, "Late") : null;
    return m == null ? null : h("span", { class: "chip " + (m <= 5 ? "urgent" : "") }, m <= 0 ? "expiring" : m + "m left");
  };

  function chips(j) {
    const [dt, dc] = due(j);
    const head = j.status === "paid" && j.done ? h("span", { class: "chip done" }, clearsIn(j.done)) : h("span", { class: "chip " + dc }, dt);
    if (isOrder(j)) return h("div", { class: "chips" }, head, h("span", { class: "chip" }, "Shop \u00b7 Rs " + cost(j)), leaseChip(j));
    // only state stays a pill: deadline, the runner's clock, how long until it clears. Specs are one muted line.
    return h("div", { class: "chips" },
      head,
      leaseChip(j),
      j.vis === "self" ? h("span", { class: "chip acc" }, "Only you") : j.batch ? h("span", { class: "chip acc" }, "Batch " + j.batch) : null,
      j.run && runs().some(x => x.id === j.run) ? h("span", { class: "chip" }, "In " + name((runs().find(x => x.id === j.run) || {}).runner) + "\u2019s run") : null,
      h("span", { class: "spec" }, `${j.colour ? "Colour" : "B&W"} \u00b7 ${j.two ? "2-sided" : "1-sided"}${j.size === "A3" ? " \u00b7 A3" : ""} \u00b7 ${pl(T(j), "copy")}`));
  }

  function card(j) {
    const mine = j.owner === me().id;
    return h("div", { class: "line1" + (mine ? " me" : "") + (state.sel().has(j.id) ? " sel" : ""), "data-id": j.id, "data-jid": mine ? null : j.id },
      mine ? null : av(j.owner, "sm"),
      h("div", { class: "col" },
        mine ? null : h("div", { class: "who" }, name(j.owner)),
        h("div", { class: "card" + (state.flash() === j.id ? " flash" : "") },
          h("div", { class: "file" },
            fileIco(isOrder(j) ? "Shop order" : j.file),
            h("div", { class: "grow" }, h("div", { class: "fn one", title: j.file }, j.file, j.edited ? h("span", { class: "edt" }, " \u00b7 edited") : null), h("div", { class: "sub" }, isOrder(j) ? "Rs " + cost(j) + (j.status === "paid" ? " \u00b7 paid" : " \u00b7 to buy") : pl(j.pages, "page"))),
            j.hasfile ? h("button", { class: "ib", "data-act": "pv", "data-id": j.id, "aria-label": "Preview " + j.file, title: "Preview" }, eye) : null),
          chips(j), plus(j),
          j.note ? h("div", { class: "note" }, j.note) : null,
          timeline(j),
          row(action(j)))));
  }

  /* 6.7.4 — the action row is two groups, not four items laid out by space-between. "Copies" and its stepper are one
     control and travel together on the left; the buttons are one block and travel together on the right, or wrap as
     a pair. Before this the label was pinned to the left edge, the stepper floated in the middle of the card and the
     two buttons split across two lines with Carry it under the label — three different alignments in one row. */
  function row(a) {
    const cut = a.findIndex(x => x && x.props && /(^|\s)act(\s|$)/.test(x.props.class || ""));
    const lead = cut < 0 ? a : a.slice(0, cut), acts = cut < 0 ? [] : a.slice(cut);
    return h("div", { class: "row" }, h("div", { class: "lead" }, ...lead), acts.length ? h("div", { class: "acts" }, ...acts) : null);
  }

  return { card, row, action, timeline, chips, plus, leaseChip, clearsIn };
}
