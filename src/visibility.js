import { WANTS } from "./lib/price-sql.js";
// Who sees a print, as a JS predicate (`sees`), as SQL (`SEES`/`PARTY`/`LIVE`) and as a socket audience (`aud`).
// Every read of a print goes through one of these, so a rule changes here and nowhere else.
// Who sees a print. A private one (vis='self') is only ever its owner's or its runner's — nobody else's feed,
// preview, download or "seen" list ever mentions it. A batch print is its batch's, plus owner and runner. The
// rest is the whole class. Both forms live here because every read goes through one of them.
export const sees = (j, me) => j.vis === "self"
  ? j.owner === me.id || j.runner === me.id
  : (!j.batch || j.batch === me.batch || j.owner === me.id || j.runner === me.id);
// Printed and settled prints are only sent to the people they concern — owner, runner, and whoever asked
// for a copy. A paid print used to be withheld this way; a printed one was not, so the whole class kept a
// dead print on screen that none of them could act on.
// 8.1.10 — the json_each() here is guarded, like every other read of `wants` (src/lib/price-sql.js's WANTS): one
// row whose JSON will not parse raised "malformed JSON" for the whole statement, and this predicate is on
// /api/state, so that row took the class feed down for everyone, not just for itself.
export const PARTY = `(j.status NOT IN ('printed','paid') OR j.owner=? OR j.runner=? OR EXISTS(SELECT 1 FROM json_each(${WANTS("j")}) WHERE json_each.key=?))`;
export const SEES = "((j.vis='self' AND (j.owner=? OR j.runner=?)) OR (COALESCE(j.vis,'')<>'self' AND (j.batch IS NULL OR j.batch=? OR j.owner=? OR j.runner=?)))";
export const seesParams = me => [me.id, me.id, me.batch || 0, me.id, me.id];
// 6.8.0 — three different lifetimes, and the cap has to cut the right ones. An open print is stale after a week;
// a printed one stays until it is paid, because the money is still owed (it used to fall out of the feed at seven
// days and the runner simply lost it); a paid one leaves a day later. All of that is in the WHERE now, so the
// 300-row LIMIT counts live prints instead of a month of finished ones — a busy week used to push new prints out
// of the feed entirely.
export const LIVE = "j.status IN ('open','taken') AND j.created>?";
// who a socket event reaches: a private print its owner and runner, a batch print its batch, the rest the class
export const aud = (j, ...also) => j.vis === "self" ? { u: [...new Set([j.owner, j.runner, ...also].filter(Boolean))] } : { b: j.batch || null };
