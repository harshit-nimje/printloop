// Setting your own name, UPI id and class. Its own function because it runs *before* the "you must have a
// class" gate — the route that gives you a class cannot require one.
export async function profilePut(c) {
  let { env, req, p, now, J, me, BRANCHES, DIVS, SELF_GAP, UPI, YEARS, batchOf, colMiss, meOut, ready } = c;
  if (p === "/api/profile" && req.method === "PUT") {
    const b = await req.json().catch(() => ({})), name = String(b.name || "").trim(), upi = String(b.upi || "").trim();
    if (name.length < 2 || name.length > 40) return J({ error: "Enter your name" }, 400);
    if (!UPI.test(upi)) return J({ error: "That doesn't look like a UPI ID" }, 400);
    if (!BRANCHES.includes(b.branch) || !YEARS.includes(b.yr) || !DIVS.includes(b.sec)) return J({ error: "Pick branch, year and division" }, 400);
    const gid = `${b.yr}-${b.branch}-${b.sec}`;
    // 6.8.0 — membership is not a dropdown, and the comment here has claimed that while the code allowed it:
    // a college email proved you were a student, not that you were in this class, so any SFIT account could
    // read another class's feed and download its files. The roster decides. The one exception is a deployment
    // whose roster has never been seeded — locking a whole live class out would be the worse failure, so that
    // case stays open and says so in the log. Saving the class you already have is always allowed.
    let enrolled = null, seeded = false;
    try {
      enrolled = await env.DB.prepare("SELECT gid,batch FROM roster WHERE email=?").bind(me.email).first();
      seeded = ((await env.DB.prepare("SELECT COUNT(*) n FROM roster").first()).n || 0) > 0;
    } catch (e) { if (!/no such (column|table)/i.test(String(e && e.message || ""))) throw e; } // only "not migrated" is allowed to stay open
    if (enrolled && enrolled.gid !== gid) return J({ error: `You are enrolled in ${enrolled.gid}. Request a change from your profile.` }, 403);
    if (!enrolled && seeded && me.gid !== gid) return J({ error: "You are not on this class's roster yet. Ask your class rep to add you." }, 403);
    if (!enrolled && !seeded) console.warn("roster is empty: class selection is open to any college account");
    if (!enrolled && me.gid && me.gid !== gid) return J({ error: "Your class is fixed once you join. Request a change from your profile." }, 403);
    // batch: the roster's if it names one, else picked once. A move to a new class (promotion) clears it.
    const moved = !!me.gid && me.gid !== gid, want = b.batch == null || b.batch === "" ? null : batchOf(b.batch);
    if (b.batch != null && b.batch !== "" && !want) return J({ error: "Batch is 1, 2 or 3" }, 400);
    let batch = moved ? null : me.batch || null;
    if (enrolled?.batch) { if (want && want !== enrolled.batch) return J({ error: `You are in batch ${enrolled.batch}. Ask an admin to fix the roster.` }, 403); batch = enrolled.batch }
    else if (batch) {
      // 7.29.0 — the batch is set once. It decides which prints land in a feed, so moving it later re-files other
      // people's prints under a different batch: a card that says "batch 2" half of batch 2 can no longer see, and
      // the half that can see it was never meant to. Two things may still set it — the roster (above) and a
      // promotion, which moves the class and clears it. Anything else is the class rep's job.
      if (want !== null && want !== batch) return J({ error: `Your batch is ${batch} and cannot be changed. Ask your class rep if it is wrong.`, batch }, 409);
    } else batch = want;
    // 6.3.3 — no admin, no request: your name and your batch are yours to change, one of each a month.
    // Only a value that actually changed counts against the month, so saving your UPI does not burn it.
    // the FIRST time you tell us your name or your batch is not a change: a typo at sign-up must not cost
    // you the month, so only a move away from a value that was already there is counted and stamped
    const hadName = !!(me.name || "").trim(), hadBatch = me.batch != null;
    const wantName = name !== (me.name || ""), wantBatch = !moved && want !== null && want !== (me.batch || null);
    if (wantName && hadName && now - (me.name_at || 0) < SELF_GAP) return J({ error: "You can change your name once a month", nameAt: me.name_at + SELF_GAP }, 429);
    // 7.29.0 — the batch clock is gone with the move it timed: a batch that is set cannot change (see above), so
    // there is nothing left to rate-limit. `batch_at` still records the first set and the reply still carries it, so
    // a client that reads it never sees undefined.
    // no batch yet is allowed (needsBatch tells the app to ask): a server that demanded one would lock out
    // every sign-up until the frontend that asks for it ships
    // 7.20.0 — the roll number. One write, ever: it is how a class finds a person whose name is their own business,
    // so it cannot be changed later. Set here on the first save (onboarding) or from Settings before it is used.
    await ready(env, "roll");
    const wantRoll = String(b.roll == null ? "" : b.roll).trim().toUpperCase();
    if (wantRoll && !/^[A-Z0-9][A-Z0-9/-]{1,19}$/.test(wantRoll)) return J({ error: "A roll number is letters and digits, like 07 or TE-214" }, 400);
    const haveRoll = (me.roll || "").trim();
    if (haveRoll && wantRoll && wantRoll !== haveRoll) return J({ error: "Your roll number is set once and cannot be changed. Ask your class rep." }, 409);
    const roll = haveRoll || wantRoll;
    await env.DB.prepare("INSERT OR IGNORE INTO groups(id,name) VALUES(?,?)").bind(gid, `${b.yr} · ${b.branch} · ${b.sec}`).run();
    try {
      await env.DB.prepare("UPDATE users SET name=?,upi=?,branch=?,yr=?,sec=?,gid=?,batch=?,roll=?,name_at=?,batch_at=? WHERE id=?")
        .bind(name, upi, b.branch, b.yr, b.sec, gid, batch, roll || null,
          wantName && hadName ? now : (me.name_at || 0), wantBatch && hadBatch ? now : (me.batch_at || 0), me.id).run();
    } catch (e) {
      if (!colMiss(e)) throw e;   // the migration has not run: save, and the clock starts once it has
      await env.DB.prepare("UPDATE users SET name=?,upi=?,branch=?,yr=?,sec=?,gid=?,batch=? WHERE id=?")
        .bind(name, upi, b.branch, b.yr, b.sec, gid, batch, me.id).run();
    }
    const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(me.id).first();
    // 6.7.2 — the two clocks ride along with the save. The app hides the batch Save button once the batch is
    // saved, and it cannot do that from a reply that only carries `me`: the lock lives in batch_at, and a PUT
    // that did not report it left the button on screen until the next GET. Same shape as the GET's.
    return J({ me: meOut(u), needsBatch: !u.batch, nameAt: (u.name_at || 0) + SELF_GAP, batchAt: (u.batch_at || 0) + SELF_GAP });
  }
  return null;
}

// The rest of the profile, after the class gate: reading it back, and the avatar.
export async function profileRest(c) {
  let { env, req, p, now, J, me, SELF_GAP, T, colMiss, meOut, paysOf, row } = c;
  if (p === "/api/profile" && req.method === "GET") {
    // 7.25.0 — this is "Your record", read as a lifetime number, so it must not become a window. It is bounded
    // instead: every job row is now swept at 35 days, and 2000 rows inside that is ~57 prints a day for one person.
    // Same bound /api/leaderboard already uses, and the newest rows are the ones a running total needs.
    // 7.36.0 — and that 35-day sweep is why the live rows alone were never the whole record: they were the last 35
    // days of it, under a heading that said lifetime. The half that has already been swept is in `tally`, written on
    // the way out by src/cron.js, and the two add up exactly — a job is in one or the other, never both.
    // 7.36.3 — a print you joined as a +1 but never owned or carried was not read here at all: the live half only
    // looked at owner and runner, so `spent` read 0 while the payment existed, and jumped by that amount the hour the
    // row was swept and src/tally.js credited the same print. The two halves are meant to be one arithmetic over two
    // row sets (7.36.0) — the row set was the half that disagreed. Same rows as tally's `uids`: owner, runner, payers.
    const js = (await env.DB.prepare("SELECT owner,runner,pages,copies,wants,pays,status FROM jobs WHERE owner=? OR runner=? OR (json_valid(COALESCE(wants,'{}')) AND EXISTS(SELECT 1 FROM json_each(COALESCE(wants,'{}')) WHERE json_each.key=?)) ORDER BY created DESC LIMIT 2000").bind(me.id, me.id, me.id).all()).results;
    const st = { posted: 0, carried: 0, pagesCarried: 0, spent: 0, collected: 0 };
    for (const j of js) {
      const [ps] = paysOf(j);
      if (j.owner === me.id) st.posted++;
      if (j.runner === me.id) { st.carried++; st.pagesCarried += j.pages * T(row(j)); for (const v of Object.values(ps)) st.collected += (v && v.a) || 0 }
      if (ps[me.id]) st.spent += ps[me.id].a || 0;
    }
    // a database that has not run the 7.36.0 migration has no tally table: that is the old behaviour, not a 500
    const kept = await env.DB.prepare("SELECT posted,carried,pages,spent,collected FROM tally WHERE uid=?").bind(me.id).all().catch(() => ({ results: [] }));
    for (const t of kept.results || []) {
      st.posted += t.posted || 0; st.carried += t.carried || 0; st.pagesCarried += t.pages || 0;
      st.spent += t.spent || 0; st.collected += t.collected || 0;
    }
    return J({ me: meOut(me), since: me.created, stats: st, nameAt: (me.name_at || 0) + SELF_GAP, batchAt: (me.batch_at || 0) + SELF_GAP, hide: (me.hide || "").split(",").filter(Boolean) });
  }
  /* ---- 6.3.3 — the picture, and the prints you have thrown out of your own window ---- */
  if (p === "/api/pfp" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    const d = b.pfp == null ? "" : String(b.pfp);
    if (d && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d)) return J({ error: "That is not an image" }, 400);
    if (d.length > 60000) return J({ error: "That picture is too big" }, 413);
    try { await env.DB.prepare("UPDATE users SET pfp=?,pfp_at=? WHERE id=?").bind(d || null, d ? now : 0, me.id).run() }
    catch (e) { if (!colMiss(e)) throw e; return J({ error: "Pictures are not set up yet \u2014 the database migration has not run" }, 503) }
    return J({ pfpAt: d ? now : 0 });
  }
  return null;
}
