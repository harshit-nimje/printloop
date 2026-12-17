// Frontend audit of pages/app.js. The file needs a DOM, so these are source checks: each one pins the line that
// fixed a concrete failure, with the failure in the message.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
// 7.18.0 — the student's side of the counter moved to its own module. A rule about that code is pinned against the
// file that holds it now, so the test keeps naming the line that fixed the failure.
const shopf = readFileSync(new URL("../pages/shopflow.js", import.meta.url), "utf8");

test("coming back from the UPI app asks 'did it go through' even though the shop sheet is still open", () => {
  // the shop sheet stays open across the trip; `if (sh.open) return` made the question unreachable in a live tab
  assert.match(shopf, /if \(state\.sheetOpen\(\) && state\.pay\(\)\?\.kind !== "shop"\) return;/);
});

test("closing the xerox or shop sheet drops the payment, so polling and the stale-shell reload are not held for good", () => {
  assert.match(app, /popLayer\("sheet"\); if \(pay && pay\.kind !== "classmate"\) pay = null/);
});

test("closing checkout while 'Yes, I paid' is in flight does not crash on a null pay", () => {
  assert.match(app, /if \(pay === p\) \{ clearTimeout\(p\.t\); payStep\("done"\); renderPay\(\) \}/);
});

test("two quick taps on the Shop tab share one module load and still open the page", () => {
  assert.match(app, /shopLoading \|\|= run\(/);
  assert.doesNotMatch(app, /if \(shopLoading\) return;/);
  assert.match(app, /if \(!shopMod\) \{\s*m\.mount\(/);
});

test("'Yes, paid' cannot send the order twice", () => {
  assert.match(app, /a === "shopyes"\) \{ if \(t\.disabled\) return; t\.disabled = true;/);
});

test("signing out cancels the refresh in the air, so it cannot repaint the signed-out feed", () => {
  const i = app.indexOf("function logout()"), body = app.slice(i, app.indexOf("async function boot()"));
  assert.match(body, /ctl\?\.abort\(\); clearTimeout\(rt\); applied = \+\+seq;/);
});

test("a late page count only redraws the Add sheet when the Add sheet is the one on screen", () => {
  assert.match(app, /const addOpen = \(\) => sh\.open && !!sh\.querySelector\('\[data-act="send"\]'\)/);
  assert.equal((app.match(/if \(addOpen\(\)\) addSheet\(\)/g) || []).length, 2);
  assert.doesNotMatch(app, /if \(sh\.open\) addSheet\(\)/);
});

test("dead code stays out: no UPI-save handler without a field, no run-minutes picker without chips", () => {
  for (const w of ["saveupi", "runpick", "runMin", "boardSeq", "boardOpen"]) assert.ok(!app.includes(w), w);
});

test("the card is its own module, and it does not import the app", () => {
  // 7.26.0 — the timeline, the action row, the chips and the card moved out of pages/app.js (3,062 lines) into
  // pages/feed.js, the same way the student's side of the counter left in 7.18.0. The split is only worth having if
  // the direction is one-way: app.js imports the factory, the factory imports nothing from app.js.
  const feed = readFileSync(new URL("../pages/feed.js", import.meta.url), "utf8");
  assert.match(feed, /export function createFeed/, "the card factory is gone");
  assert.ok(!/from "\.\/app\.js"/.test(feed), "pages/feed.js imports pages/app.js — that is the cycle the split avoids");
  assert.ok(!/document\.|window\./.test(feed.replace(/\/\/[^\n]*/g, "")), "pages/feed.js touches the DOM directly; it renders through h()");
  for (const f of ["card", "row", "action", "timeline", "chips"])
    assert.match(feed, new RegExp(`\\b${f}\\b`), `feed.js no longer draws ${f}`);
  // and the app really uses it, rather than keeping a copy
  assert.match(app, /const feed = createFeed\(/, "app.js does not build the feed factory");
  assert.match(app, /feed\.card\(/, "app.js draws a card without it");
});

test("one avatar everywhere: the card, the ledger, a sheet and the header all draw the picture", () => {
  // 7.29.0 — `avV` drew initials while `avEl` drew the picture, so a classmate's photo appeared in Settings and
  // nowhere else: not on their card in the chat, not in the ledger, not in a sheet. And the header circle set its
  // own textContent, so the one avatar everybody looks at could never be a picture at all.
  assert.match(app, /const avV = \(id, c = ""\) => avEl\(id, nm\(id\), c\)/, "avV draws initials again: the chat and the ledger lose every photo");
  assert.match(app, /const avimg|class: "avimg", src: API \+ "\/api\/pfp\/" \+ id/, "avEl no longer renders the image");
  assert.match(app, /mount\(hav, havAt \? h\("img", \{ class: "avimg", src: API \+ "\/api\/pfp\/" \+ me\.id \+ "\?v=" \+ havAt/,
    "the header avatar is initials again: the photo never reaches the top of the app");
  // and a picture you just saved reaches the header on the same paint, not on the next state poll
  assert.match(app, /me = \{ \.\.\.me, pfpAt: r\.pfpAt \|\| Date\.now\(\) \}; renderProfile\(\); syncHead\(\);/, "a saved picture does not reach the header");
});

test("the batch is set once, and the card stops offering to move it", () => {
  // 7.29.0 — src/routes/profile.js refuses a move outright now, so the card must not invite one: no chips, no Save,
  // and one sentence that says why. The old copy promised a monthly move that no longer exists.
  assert.match(app, /const batchLock = \(\) => me\.batch \?/, "the batch lock is not permanent");
  assert.match(app, /bLock \? null : chipCf\("batch", \[1, 2, 3\], cf\.batch\)/, "the batch chips are still tappable after the batch is set");
  assert.ok(!/is saved\. Pick another one to change it/.test(app), "the card still promises a batch move it cannot make");
});

const sAll = ["pages/app.js", "pages/todo.js", "pages/onboarding.js", "pages/store.js"]
  .map(f => readFileSync(new URL("../" + f, import.meta.url), "utf8")).join("\n");

test("one buzz, in one place, and it fires where a tap should be felt", () => {
  // 7.30.0 — the app had four hand-rolled `navigator.vibrate` calls with four different durations and no rule, and
  // the two places a thumb actually wants a tick (the copy steppers and the welcome film's swipe) had none.
  const ui = readFileSync(new URL("../pages/ui.js", import.meta.url), "utf8");
  assert.match(ui, /export const buzz = \(ms = 15\) => \{ try \{ if \(!hvOn\(\)\) return; navigator\.vibrate\?\.\(ms\) \} catch \(_\) \{ \} \}/,
    "the one haptics helper is gone or has grown a body");
  // 7.31.1 — 6-8 ms is below what a rotating motor can reach, which is why 7.30.0 felt like nothing on a phone that
  // could buzz (the one call anybody felt was the 12 ms To-Do hold). A tick is 15 ms, a press 25; nothing under 12.
  const durations = [...sAll.matchAll(/buzz\((\d+)\)/g)].map(m => +m[1]);
  assert.ok(durations.length >= 8, `only ${durations.length} buzz() calls found — did the haptics go?`);
  for (const d of durations) assert.ok(d >= 12, `buzz(${d}) is too short to feel: a motor needs ~15 ms to reach amplitude`);
  // iOS Safari has no vibrate API: the optional call is what makes this a no-op there instead of a TypeError
  assert.match(ui, /navigator\.vibrate\?\./, "the vibrate call is not optional, so it throws on iOS");
  // nothing outside ui.js may call the API directly, or the durations drift apart again
  for (const f of ["pages/app.js", "pages/todo.js", "pages/onboarding.js", "pages/feed.js", "pages/shop.js", "pages/share.js"]) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.ok(!/navigator\.vibrate\s*[?.(]/.test(src), `${f} calls navigator.vibrate directly — use buzz()`);
  }
  // the copy steppers: every one of them goes through bump()
  assert.match(app, /function bump\(j, k, d\) \{\n  buzz\(15\);/, "the copy steppers are silent");
  // 7.31.0 — the places a thumb actually is: the due-time slider (one tick per stop), Add a print, Run, and the shop
  assert.match(app, /if \(i !== dueWas\) \{ dueWas = i; buzz\(15\) \}/, "the due slider drags silently");
  assert.match(app, /if \(a === "add"\) \{ buzz\(25\)/, "Add a print is silent");
  assert.match(app, /if \(a === "run" \|\| a === "more"\) \{\n    buzz\(15\);/, "the Run pill is silent");
  const store = readFileSync(new URL("../pages/store.js", import.meta.url), "utf8");
  assert.match(store, /if \(v\) \{ buzz\(15\);/, "picking a shop variant is silent");
  assert.match(store, /if \(b && !b\.disabled\) \{ buzz\(15\);/, "the cart's qty stepper is silent");
  // 7.33.0 — the test button became the switch people were looking for, and turning it on still fires the two-beat
  // pattern, so "is it me or the app" is answered by the act of turning it on.
  assert.match(app, /"data-act": "hv",\n\s+"aria-label": "Haptics", disabled: !hvReady\(\)/, "the haptics switch is gone");
  assert.match(app, /if \(a === "hv"\) \{\n    const v = !hvOn\(\);/, "the haptics switch has no branch");
  assert.match(app, /if \(v\) buzz\(\[20, 60, 40\]\)/, "turning haptics on is silent");
  // and the switch is honest: off means nothing in the app buzzes, which is a property of the helper, not of each call
  assert.match(ui, /export const hvOn = \(\) => \{ try \{ return localStorage\.getItem\("pl-hv"\) !== "0" \} catch \(_\) \{ return true \} \}/, "there is no haptics preference");
  assert.match(ui, /export const buzz = \(ms = 15\) => \{ try \{ if \(!hvOn\(\)\) return; navigator\.vibrate\?\.\(ms\) \} catch \(_\) \{ \} \}/, "buzz() ignores the preference");
  // the welcome film: a tick when a panel lands, and never on the first paint
  const ob = readFileSync(new URL("../pages/onboarding.js", import.meta.url), "utf8");
  assert.match(ob, /if \(i >= 0\) buzz\(15\)/, "the film's swipe has no tick, or it ticks when it opens");
  assert.match(ob, /const leave = fn => \{ buzz\(25\);/, "Continue and Skip are silent");
});

test("the high-refresh mode follows this screen, and never asks for a rate", () => {
  // 7.31.0 — a flag saved on a 120 Hz phone used to keep painting a 60 Hz one in a mode its owner never chose there,
  // and only the Appearance page ever checked. It is checked once per cold open now, with the same two samples the
  // card uses, so one busy second cannot take the setting away.
  assert.match(app, /function verifyHr\(\) \{/, "nothing checks the saved mode against this screen");
  assert.match(app, /verifyHr\(\)\.catch\(\(\) => \{ \}\);/, "boot never runs the check");
  // 7.33.1 — the switch used to appear or not depending on what the page happened to be doing when it was measured:
  // an adaptive panel idles at 60 Hz, so a quiet sample reads 60 on a 120 Hz screen. The best reading is kept now,
  // and the sample is taken on every cold open (during the boot animation) instead of only on the Appearance page.
  assert.match(app, /const hzStore = \(\) => \{ try \{ return \+localStorage\.getItem\("pl-hz"\) \|\| 0 \}/, "the panel's best reading is not remembered");
  assert.match(app, /const bestHz = \(\) => Math\.max\(panelHz, hzStore\(\)\)/, "readiness does not use the remembered reading");
  assert.match(app, /const hrReady = \(\) => bestHz\(\) >= 90/, "a single quiet sample can still hide the switch");
  assert.match(app, /if \(\+\+n < 45\) \{ requestAnimationFrame\(tick\); return \}/, "the sample is too short to see past the warm-up");
  assert.match(app, /const d = t\.slice\(7\)\.map\(\(v, i\) => v - t\[i \+ 6\]\)/, "the warm-up frames are still counted as the panel's rate");
  // and the copy says what it actually is: a page cannot request or cap a refresh rate
  assert.match(app, /never asks for a rate and never caps one/, "the card promises a refresh rate the app cannot set");
  assert.ok(!/force[sd]? (the )?(peak|high) refresh/i.test(app), "the card claims to force a refresh rate");
});

test("the Share page can send its own files to the shop PC", () => {
  // 7.35.0 — the Share page's third door: pick one or several files, then the two ways every runner already knows
  // (scan the QR, or type the six digits) to reach the counter screen. It is the runner handshake without a run.
  const share = readFileSync(new URL("../pages/share.js", import.meta.url), "utf8");
  assert.match(share, /"data-act": "shshop"/, "the Share page has no way to the shop");
  assert.match(share, /if \(act === "shshop"\) return onShop\?\.\(\)/, "the shop tile does nothing");
  assert.match(share, /onShop \}\) \{/, "mount() does not accept the shop door");
  assert.match(app, /onShop: \(\) => \{ shopFiles = null; shopPickSheet\(\) \}/, "the app never wires the door");
  // the picker, and the two doors under it
  // 7.35.1 — `multiple: ""` reads as true and is not: ui.js sets boolean attributes with `el[k] = !!v`, and `!!""`
  // is false, so the picker was single-file. The attribute has to be `true`, and the DOM check in the PR proves it.
  assert.match(app, /const input = h\("input", \{ type: "file", id: "shopf", multiple: true/, "the picker is single-file");
  assert.match(app, /if \(e\.target\.id === "shopf"\) return shopPicked\(e\.target\.files\)/, "the picker is not wired");
  assert.match(app, /h\("button", \{ class: "big", "data-act": "pairscan" \}, "Scan the QR"\)/, "the picker sheet has no QR door");
  assert.match(app, /h\("button", \{ class: "big ghost", "data-act": "pairtype" \}, "Type the code"\)/, "the picker sheet has no code door");
  // and the handshake goes out with no jobs in it
  assert.match(app, /json: \{ files: true, pair: code \}/, "a shared file still asks the server for a run");
  assert.match(app, /if \(shopFiles\) return sendShared\(code\)/, "the pair sheet always sends the run");
  // a closed sheet forgets it, so the next Send to PC is a run again
  assert.match(app, /shopFiles = null;   \/\/ 7\.35\.0 — a closed sheet forgets/, "the share outlives its sheet");
});

test("a page swap cannot leave a page invisible", () => {
  // 7.35.1 — the enter class was removed only on animationend. An interrupted swap fires animationcancel, and a
  // browser that skips animations fires neither: the page kept the animation's first frame (opacity 0) and read as
  // blank. A timer and the cancel event clear it now, so the class can never outlive the 260 ms animation.
  assert.match(app, /el\.addEventListener\("animationcancel", clear, \{ once: true \}\)/, "a cancelled animation leaves the class on");
  assert.match(app, /setTimeout\(clear, 400\);/, "nothing clears the class if no animation event ever fires");
  assert.match(app, /const clear = \(\) => el\.classList\.remove\("in-r", "in-l"\)/, "the clear helper is gone");
});

test("the Share page slides in like every other page, and a transient 500 is retried", () => {
  // 7.35.2 made Share arrive still, which was too much: it is a tab like the other four, and the 26 px arrival says
  // which way you moved. 7.36.1 pruned that special case — the motion that was actually wrong was inside the page
  // (7.35.3 removed zenRise), not the page's own entrance.
  assert.doesNotMatch(app, /if \(to === "share"\) return;/, "Share is special-cased out of the page slide again");
  assert.match(app, /to === "share" \? \$\("#pgshare"\)/, "pageSlide no longer knows where the Share page is");
  // and the boot read answers a hiccup by asking again, never by putting the server's own sentence on screen
  assert.match(app, /if \(r\.e && r\.e\.status >= 500\) \{ await new Promise/, "a 500 on open is reported instead of retried");
  assert.match(app, /if \(r\.e\.status >= 500\) \{ authRetry\(/, "a 500 that survived the retry throws a raw message");
  // the config read is the last nicety of a boot that already worked: a failure there cannot take the app down
  assert.match(app, /try \{ cfg = cfg \|\| await cfgP \|\| await api\("\/api\/config"\) \} catch \(_\) \{ \}/,
    "a failed config read still throws out of boot()");
});

test("the shell can never be taller than the box it sits in", () => {
  // 7.35.2 — #app was sized off `100dvh` inside a body sized off the initial containing block. Those disagree once
  // the browser chrome moves, and body's overflow:hidden then cut the bottom off the app: the dock sat under the tab
  // bar and the tab bar sat off the screen, which is the screenshot that started this. Both boxes follow dvh now.
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8");
  assert.match(css, /@supports \(height:100dvh\)\{html,body\{height:100dvh\}\}/, "the parent box does not follow the viewport");
  assert.match(css, /#app\{[^}]*height:calc\(100% - env\(safe-area-inset-top,0px\)\)/, "the app still measures a viewport the body does not");
  assert.doesNotMatch(css, /#app\{[^}]*height:calc\(100dvh/, "the app is sized off dvh while its parent is not");
});

test("the smoothness setting survives the reason it was paused for", () => {
  // 7.35.2 — Data Saver and a flat battery used to answer with setHr(false, true), and setHr writes the preference:
  // `pl-hr` was deleted, so one flat afternoon switched the mode off for good. The gate pauses it and comes back.
  assert.match(app, /const hrWant = \(\) => \{ try \{ return localStorage\.getItem\("pl-hr"\) === "1" \}/, "the saved choice is not read back");
  assert.match(app, /function hrGate\(\) \{/, "nothing re-reads the conditions that pause the mode");
  assert.match(app, /const on = hrWant\(\) && !hrWhy;/, "the mode runs regardless of the owner's choice");
  assert.match(app, /b\.addEventListener\("chargingchange", hrGate\)/, "plugging in does not bring the mode back");
  assert.doesNotMatch(app, /off\("Data Saver is on"\)/, "Data Saver still switches the preference off");
  // the write happens in one place only: the switch the owner pressed
  assert.equal(app.split('localStorage.removeItem("pl-hr")').length - 1, 1, "an automatic path still deletes the preference");
  // and the Appearance page measures every time it is entered, not once per session
  assert.doesNotMatch(app, /if \(panelHz\) return;/, "the page still refuses to measure a second time");
  assert.match(app, /measureHz\(true\)\.then\(\(\) => \{ const n = \$\("#hrhz"\); if \(n\) n\.textContent = hrNote\(\) \}\)/,
    "the page re-renders itself from inside its own measurement");
  assert.match(app, /let hzBusy = null;/, "two samples can run at once");
});

test("the Share page does not rise on the way in", () => {
  // 7.35.3 — Share is emptied on every exit and rebuilt on every entry, so a first-paint animation is an animation
  // on every visit: the drop zone and every row slid up 10 px, staggered by 50 ms, each time the tab was tapped.
  // The rise is gone; the two motions that mark a real event (the code digits, the tick) are not.
  const share = readFileSync(new URL("../pages/share.js", import.meta.url), "utf8");
  assert.doesNotMatch(share, /zenRise/, "the entrance rise is back on the Share page");
  assert.doesNotMatch(share, /\.zen-stack>\*\{animation:/, "the whole stack animates on arrival again");
  assert.doesNotMatch(share, /\.zen-file\{[^}]*animation:/, "a file row animates on arrival again");
  assert.doesNotMatch(share, /\.zen-drop\{[^}]*animation:/, "the drop zone animates on arrival again");
  assert.match(share, /@keyframes zenDigit/, "the code digits no longer land");
  assert.match(share, /@keyframes zenPop/, "the tick no longer pops when a transfer completes");
  // and reduced motion still stops what is left
  assert.match(share, /@media \(prefers-reduced-motion:reduce\)\{\.share \*\{animation:none!important/, "reduced motion is ignored");
});

test("files sent to the shop PC carry their page count, and Share has no back chevron", () => {
  // 7.36.1 — `pages: 0` was a literal. The counter screen reads the count off the meta the sender puts in front of
  // the bytes (pages/shop.js), so every file that arrived from the Share page read "0 pages" and the page-range field
  // had nothing to offer. It is the same count a print gets: the PDF's own pages, one for everything else.
  assert.match(app, /pages: await countPages\(f\), copies: 1, two: false, colour: false, owner: me\?\.id \|\| ""/, "a shared file still arrives with 0 pages");
  assert.match(app, /f\.j\.pages === 1 \? "1 page" : f\.j\.pages \+ " pages"/, "the pick sheet does not show what it is about to send");
  // and the page is a dock page, not a sheet: its header is a title like Chat's, with no way back stacked on top
  const share = readFileSync(new URL("../pages/share.js", import.meta.url), "utf8");
  assert.doesNotMatch(share, /"data-act": "shback"/, "the Share header has a back chevron again");
  assert.doesNotMatch(share, /act === "shback"/, "the back chevron still has a handler");
  assert.doesNotMatch(share, /\bI\.back\b/, "the back icon is still shipped");
  // the steps inside the flow keep their own way out: Receive had one, and Send's two screens get one each
  assert.equal(share.split('"data-act": "shagain" }, "Back"').length - 1, 3, "a step has no way back to the picker");
});
