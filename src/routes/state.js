import { LIVE, PARTY, SEES, seesParams } from "../visibility.js";
// The feed, the leaderboard, and "delete for me" — the three reads that decide what a phone sees.
export async function stateRoutes(c) {
  let { env, req, p, now, J, me, ctx, gid, T, VER, colMiss, cost, ensure, maySweep, meOut, paysOf, pj, ready, row, share, sweep, wantsOf } = c;
  if (p === "/api/hide" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || ""); if (!/^\w{1,40}$/.test(id)) return J({ error: "Which print?" }, 400);   // it is stored on the user row
    // 6.6.0 — a debt is not yours to file away. "Delete for me" is a filter on one window, and the ledger
    // reads that same state: hiding a printed print you still owe money on would take it out of your own
    // book and out of the reminder that asks for it. The price and who owes it are the server's to say, so
    // the refusal is here as well as in the sheet — a client that skips the sheet gets the same answer.
    if (b.on !== false) {
      const j = await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(id, gid).first();
      if (j && j.status === "printed" && j.runner !== me.id) {
        const [paid] = paysOf(j), payer = j.owner === me.id || !!wantsOf(j)[me.id];
        if (payer && !paid[me.id] && share(j, me.id) > 0)
          return J({ error: "You still owe on this one. Settle it at the card and it can leave your chat." }, 409);
      }
    }
    const cur = new Set((me.hide || "").split(",").filter(Boolean));
    if (b.on === false) cur.delete(id); else cur.add(id);
    const kept = [...cur].slice(-400);   // a window, not a ledger: the oldest fall off
    try { await env.DB.prepare("UPDATE users SET hide=? WHERE id=?").bind(kept.join(","), me.id).run() }
    catch (e) { if (!colMiss(e)) throw e; return J({ error: "Not set up yet \u2014 the database migration has not run" }, 503) }
    return J({ hide: kept });   // 8.1.16 — the stored list, not the list before the 400 cap: the reply used to name an id the row had already dropped
  }
  // 6.3.3 — the request flow is gone: a batch or a name change is applied here and now, once a month, and
  // nobody approves it. The changes table stays for the history it already holds; nothing writes to it.
  if (p === "/api/state") {
    // claims that outlived their lease go back to the group before anyone reads the feed
    if (maySweep(env)) try { await sweep(env, now, ctx) } catch (e) { console.error("sweep", e && e.message) }
    // 7.10.0 — the feed used to be nine D1 round trips one after another. The three reads that cannot fail on an
    // older database go out as ONE batch; the optional-table reads run beside each other, not behind each other.
    // 8.1.7 — ensure(), because "seen" was guarded with .catch and "vis" was not, and "vis" is the one that throws:
    // one DDL hiccup on a cold isolate 500'd the feed itself. A missing column still fails loudly in the query below.
    await ensure(env, "vis", "seen");   // vis: before any query that reads j.vis
    const [gR, msR, jsR] = await env.DB.batch([
      env.DB.prepare("SELECT * FROM groups WHERE id=?").bind(gid),
      env.DB.prepare("SELECT id,name FROM users WHERE gid=?").bind(gid),
      env.DB.prepare(`SELECT j.*,u.upi rupi FROM jobs j LEFT JOIN users u ON u.id=j.runner WHERE j.gid=? AND ((${LIVE}) OR j.status='printed' OR (j.status='paid' AND COALESCE(json_extract(CASE WHEN json_valid(j.pays) THEN j.pays ELSE '{}' END,'$._done'),j.created)>?)) AND ${PARTY} AND ${SEES} ORDER BY j.due LIMIT 301`).bind(gid, now - 7 * 864e5, now - 864e5, me.id, me.id, me.id, ...seesParams(me)),
    ]);
    const g = gR.results[0] || null, ms = msR, js = jsR;
    const [pfps, rolls, sn, runs] = await Promise.all([
      // 6.3.3 — who has a picture, and which version of it: the image itself is /api/pfp/:id, so the state
      // stays a few hundred bytes instead of a megabyte of base64 avatars
      env.DB.prepare("SELECT id,pfp_at FROM users WHERE gid=? AND pfp_at>0").bind(gid).all()
        .then(r => Object.fromEntries(r.results.map(x => [x.id, x.pfp_at]))).catch(() => ({})),
      // 7.20.0 — the roll number beside the picture: names are a person's own business, and a class still has to be
      // able to find somebody. Optional in the map, so an older database just has none.
      ready(env, "roll").then(() => env.DB.prepare("SELECT id,roll FROM users WHERE gid=? AND roll IS NOT NULL AND roll<>''").bind(gid).all())
        .then(r => Object.fromEntries(r.results.map(x => [x.id, x.roll]))).catch(() => ({})),
      // your own prints carry who has seen them, oldest first; nobody else's do
      env.DB.prepare("SELECT s.jid,s.uid FROM seen s JOIN jobs j ON j.id=s.jid WHERE j.gid=? AND j.owner=? AND j.created>? ORDER BY s.ts").bind(gid, me.id, now - 7 * 864e5).all()
        .then(r => { const o = {}; for (const x of r.results) (o[x.jid] ||= []).push(x.uid); return o }).catch(e => { console.error("seen", e && e.message); return {} }),
      // announced runs: anyone can attach a print until the runner taps Start
      (async () => {
        try {
          const [rs, att] = (await env.DB.batch([
            env.DB.prepare("SELECT * FROM runs WHERE gid=? AND status='open' AND starts>? ORDER BY starts LIMIT 20").bind(gid, now - 18e5),
            env.DB.prepare("SELECT * FROM jobs WHERE gid=? AND run_id IS NOT NULL AND status='open'").bind(gid),
          ])).map(x => x.results);
          return rs.map(r => { const mine = att.filter(j => j.run_id === r.id); return { id: r.id, runner: r.runner, starts: r.starts, note: r.note || "", n: mine.length, sum: mine.reduce((t, j) => t + cost(j), 0) } });
        } catch (e) { console.error("runs", e && e.message); return [] } // database older than v2.5
      })(),
    ]);
    const hidden = new Set((me.hide || "").split(",").filter(Boolean));
    // 6.20.0 — what the feed actually costs, in the log Workers already keeps. `rows_read` is the number the free
    // tier counts, and this route is the one that spends it; a day of these lines is the whole billing story.
    if (js.meta && js.meta.rows_read) console.log("state rows", js.meta.rows_read, "jobs", js.results.length, "gid", gid);
    // one row over the cap says the feed was cut, without a second COUNT: a silent cut looks like prints never posted
    const truncated = js.results.length > 300;
    // a finished run is only worth showing for a day; the row stays for the leaderboard
    const live = js.results.slice(0, 300).map(r => pj(r, me.id)).filter(j => !hidden.has(j.id));   // 6.3.3 — "delete for me" is a filter on your own window, not a delete
    for (const j of live) if (j.owner === me.id) j.seen = sn[j.id] || [];
    return J({ ver: VER, me: meOut(me), needsBatch: !me.batch, group: g, members: Object.fromEntries(ms.results.map(m => [m.id, m.name])), pfps, rolls, jobs: live, runs, truncated });
  }
  // one row per classmate, over the last 30 days. Aggregated here because /api/state deliberately
  // hides other people's finished jobs — a leaderboard built from it would be wrong.
  if (p === "/api/leaderboard") {
    const since = now - 30 * 864e5;
    // a private print is left out here too: the leaderboard is the class's view, and vis=self promises the class
    // never learns the print exists — not the file, not the amount, not even the count
    // 6.19.4 — bounded. Thirty days of a busy class is a few hundred rows; a term of them, parsed in JS on
    // every open, is not. The tail is old enough that it cannot change a ranking anybody reads.
    // 8.1.15 — a batch print is its batch's business. /api/state hides it from the other batches with SEES; this
    // query did not, so a print posted for batch 1 still moved batch 2's numbers.
    const js = (await env.DB.prepare(`SELECT j.owner,j.runner,j.pages,j.copies,j.wants,j.pays,j.status FROM jobs j WHERE j.gid=? AND j.created>? AND COALESCE(j.vis,'')<>'self' AND ${SEES} ORDER BY j.created DESC LIMIT 2000`).bind(gid, since, ...seesParams(me)).all()).results;
    const ms = (await env.DB.prepare("SELECT id,name FROM users WHERE gid=?").bind(gid).all()).results;
    const st = new Map(ms.map(m => [m.id, { id: m.id, name: m.name || "Someone", sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }]));
    const get = id => { if (!st.has(id)) st.set(id, { id, name: "Someone", sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }); return st.get(id) };
    for (const j of js) {
      const w = wantsOf(j), pg = j.pages * T(row(j));
      const o = get(j.owner); o.sent++; o.sentPages += pg; if (j.status === "open") o.active++;
      if (j.runner) { const r = get(j.runner); r.carried++; r.carriedPages += pg }
      for (const u of Object.keys(w)) get(u).joined++;
      const [ps] = paysOf(j); // never let the _done stamp turn into a phantom member
      for (const [u, v] of Object.entries(ps)) get(u).spent += (v && v.a) || 0;
    }
    const rows = [...st.values()].sort((a, b) => b.carriedPages - a.carriedPages || b.sentPages - a.sentPages || String(a.name).localeCompare(String(b.name)));
    return J({ since, rows });
  }
  return null;
}
