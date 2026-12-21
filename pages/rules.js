// rules.js — the job state machine: who may act on a print, and what the print becomes.
//
// It used to be written twice. The worker had it welded into `actOn`'s SQL, and the client had its own copy in
// `localAct` so the feed could move on the tap instead of on the reply. The two had to stay identical by hand:
// when they drifted, the app painted a state the server would refuse, and the correction only landed on the next
// `/api/state`.
//
// The pricing rules already work this way — `core.js` is imported by the worker, and `lib/price-sql.js` carries
// the SQL-side mirror. This is the same split for the transitions: one table, read by both sides.
//
// What stays in the worker: the compare-and-swap WHERE clauses. They are not duplication, they are the atomicity —
// `take` is one statement precisely so two runners cannot both slip under the Rs 200 cap.

import { L } from "./core.js";

const { CAP } = L;

// a claim is a loan, not a deed: the runner has this long to finish, and after that the job goes back to the group
export const LEASE_TAKE = 30 * 60000;
// once the file is at the shop PC the clock is the xerox queue, not the runner's reaction time
export const LEASE_SEND = 60 * 60000;

export const OVER = `That would put the print over the Rs ${CAP} a runner can front`;

export const ACTS = ["take", "release", "printed", "paid", "copies", "wants"];

/* The shop's lifecycle, beside the runner's.
   ---------------------------------------------------------------------------------------------
   7.7.0 — v7 shipped this as eighteen `WHERE shop=…` clauses across three server files and three `if (j.shop === …)`
   branches in the card, and no single file declared the states at all. This is that declaration. The worker derives
   its WHERE from it (`shopFrom`), the card derives its buttons from it, and a transition that is not written here
   does not exist anywhere. Data only: the worker imports this file, so it may not touch the DOM. */
export const SHOP = {
  "": ["paid"],                     // handed to the shop, once the student has paid
  q: ["paid", "cancel"],            // legacy: queued before the student paid up front
  paid: ["printed", "dispute"],
  // 7.16.0 — "paid" is reachable from printed: a batch that was cancelled at the printer, or jammed, goes back to
  // the queue instead of claiming paper that does not exist. The desk's dots offer it; the card says "queued" again.
  printed: ["collecting", "collected", "paid"],
  // 7.34.0 — a print already on the counter can go back to the queue too: the desk offers "Not printed · back to the
  // queue" on both states, and from collecting it used to match nothing, so the tap did nothing at all.
  collecting: ["collected", "paid"],
};
// the states a transition may start from. "" is not a shop order, so it can never match a row.
export const shopFrom = to => Object.keys(SHOP).filter(k => k && SHOP[k].includes(to));

/* The machine a print has to come out of. Colour and A3 cannot come out of the same run as black-and-white A4, so
   this label is the bucket the counter thinks in: one document per printer, never clubbed.
   7.36.0 — this lived in pages/desk-pdf.js, which is where the batch builder needs it. The board needs it too, to
   count what is coming in by machine, and the worker is the side that counts: one copy, in the file the worker
   already imports. desk-pdf.js re-exports it, so every existing import is unchanged. */
export const printerOf = o => (o.colour ? "Colour" : "Black & white") + " \u00b7 " + (o.size || "A4");

// Who an act belongs to. `party` is decided further down, in the worker, because it is a question about money.
// 8.1.8 — `received` is the runner's half of a payment: the payer claims, the runner confirms.
const BY = { take: "anyone", release: "runner", printed: "runner", paid: "party", received: "runner", copies: "owner", wants: "classmate" };

// check(job, act, meId) -> null when the act is allowed, or { error, code } in the server's own words.
// The messages are the ones the worker already sent, so a client that asks first says the same thing.
export function check(job, act, meId) {
  if (!BY[act]) return { error: "Unknown action", code: 400 };
  switch (act) {
    case "take":
      // your own print is takeable: a classmate who runs to the xerox may as well carry their own pages
      return job.status === "open" ? null : { error: "Someone already took it", code: 409 };
    case "release":
    case "printed":
      // printed jobs keep no clock: the owner may collect hours later, and reopening would lose the money owed
      return job.status === "taken" && job.runner === meId ? null : { error: "That job changed. Refresh.", code: 409 };
    case "paid":
      return job.status === "printed" ? null : { error: "Nothing to pay on this one", code: 409 };
    case "copies":
      return job.status === "open" && job.owner === meId ? null : { error: "That job changed. Refresh.", code: 409 };
    case "received":
      // the money can only arrive on a row that has been printed; whether there is anything left to confirm is
      // the worker's question, because a row can be half-acknowledged and only it can see the claims
      return job.status === "printed" || job.status === "paid" ? null : { error: "Nothing to confirm yet", code: 409 };
    default: // wants
      // compare-and-swap in the worker: two classmates tapping + at the same moment both land
      return job.status === "open" && job.owner !== meId ? null : { error: "That job changed", code: 409 };
  }
}

// apply(job, act, meId, now) -> { job } or { error, code }. A copy, never a mutation: the caller decides whether
// to keep it. Only the three acts the client paints; the rest wait for the server, which owns the money.
export function apply(job, act, meId, now = Date.now()) {
  if (!["take", "release", "printed"].includes(act)) return { error: "The client does not paint this one", code: 400 };
  const no = check(job, act, meId);
  if (no) return no;
  const j = { ...job };
  if (act === "take") { j.status = "taken"; j.runner = meId; j.lease = now + LEASE_TAKE }
  else if (act === "release") { j.status = "open"; j.runner = null; j.sent = false; j.lease = null; j.shop = "" }
  else { j.status = "printed"; j.lease = null }
  return { job: j };
}
