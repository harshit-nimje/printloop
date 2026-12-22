/* The price of one job row, as SQL.
   ---------------------------------------------------------------------------------------------
   This is the one duplication the app cannot remove. The Rs 200 cap is enforced inside a single
   `UPDATE ... WHERE cost <= 200`, so the database has to price the row itself — there is no way to
   pass a JS number into that WHERE clause and keep the check and the claim in one statement. What
   can be removed is the *drift*: the formula lives in this file and nowhere else, it mirrors
   pages/core.js line for line, and test/price.test.mjs runs both over a matrix of every shape a
   job can take and asserts they agree. Change a rate in core.js and that test fails here.
   Pages, sheets, sides, A3 and the runner's own copies are all core.js's rules; this is their
   translation, not a second opinion about them. */
import { L } from "../../pages/core.js";

// captured at load, exactly as src/worker.js captured them before this file existed: a rate change is a deploy
const { RB, RB2, RC, RC2 } = L;

/* A row's `wants` is JSON text, and it is written by an older build, a hand-run SQL fix or a half-finished migration
   as often as by this one. SQLite's json_each() raises "malformed JSON" on anything else — not for that row, for the
   whole statement — so one bad row was a 500 on the class feed and on the counter's board, which is the counter's
   only view of the day. `json_valid` is the guard src/cron.js already uses for `pays`; this is the same guard, spelt
   once, for every read of `wants`. */
export const WANTS = (t) => `(CASE WHEN json_valid(${t}.wants) THEN ${t}.wants ELSE '{}' END)`;

/* The runner's own +1 copies are money they hand the xerox, not a bill, so they come out of the sum — and out
   of the cap. */
export const CEW = (t) => `COALESCE((SELECT CAST(value AS INTEGER) FROM json_each(${WANTS(t)}) WHERE key=${t}.runner),0)`;

/* (pages+1)/2 is integer ceil in SQLite, so a 9-page two-side job is 5 sheets — the same 5 the app shows. */
export const SH = (t) => `(CASE ${t}.two WHEN 1 THEN (${t}.pages+1)/2 ELSE ${t}.pages END)`;

/* Per sheet, one side or two, doubled for A3: `rate()` in core.js, in SQL. */
export const PP = (t) =>
  `((CASE ${t}.colour WHEN 1 THEN (CASE ${t}.two WHEN 1 THEN ${RC2} ELSE ${RC} END) ELSE (CASE ${t}.two WHEN 1 THEN ${RB2} ELSE ${RB} END) END) * (CASE ${t}.size WHEN 'A3' THEN 2 ELSE 1 END))`;

/* A posted job carries its own price (`pp`); the live rates only price rows that predate the column. */
/* 7.45.0 — a row that carries its own total (`amt`) is priced at that total: a cart order is one price for the whole
   cart, whatever one sheet of paper costs, and core.js's `isShop`/`billed`/`fronted` take the same branch. `amt` on
   a settled print is the total that was paid, not a price, so that branch is only for a row that is not paid yet or
   is a cart. Without it the desk board read Rs 3 for a Rs 60 order and "Handed over" wrote that 3 back over the
   amount the student paid. */
export const OWNS = (t) => `(${t}.amt IS NOT NULL AND (${t}.status<>'paid' OR ${t}.file='Shop order'))`;
export const CE = (t) =>
  `(CASE WHEN ${OWNS(t)} THEN ${t}.amt ELSE (COALESCE(${t}.pp, ${SH(t)}*${PP(t)})*(${t}.copies+COALESCE((SELECT SUM(CAST(value AS INTEGER)) FROM json_each(${WANTS(t)})),0)-${CEW(t)})) END)`;
