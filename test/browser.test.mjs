// The one test that runs the actual page.
//
// Everything else in this folder reads source or drives the worker through a fake D1. That leaves the thing a
// student touches — the chat, the sheet, the tools, the cart — checked by hand only, and the phone-to-shop transfer
// checked by hand on a network nobody can reproduce in CI. This file closes the first half honestly: it serves the
// real `pages/` directory, opens it in headless Chromium in demo mode, drives it with taps, and asserts what ended
// up on screen.
//
// It is not a WebRTC test. A peer connection needs two browsers and a signalling path, which is a harness of its
// own; what this proves is that the app boots, renders, and that a tap reaches the store.
//
// Skips (does not fail) where there is no Chromium — a CI image usually has none, and a red build that means "this
// machine has no browser" is worse than no build.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, appendFileSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const BROWSER = ["chromium", "chromium-browser", "google-chrome", "chrome"]
  .find(b => spawnSync("which", [b], { stdio: "ignore" }).status === 0);
const skip = BROWSER ? false : "no headless Chromium on this machine";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain",
};

// What the page does before it reports back. Kept in the harness, not in app.js: a test hook in the shipped bundle
// is a hook somebody can call.
const DRIVE = `
<script>
(() => {
  const q = s => document.querySelector(s);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const res = { ok: false, errs: [] };
  // a frontend audit, not just a screenshot: anything the page throws, rejects or logs as an error is a failure
  addEventListener("error", e => res.errs.push("error: " + (e.message || "") + " @" + (e.filename || "").split("/").pop() + ":" + e.lineno));
  addEventListener("unhandledrejection", e => res.errs.push("rejection: " + String((e.reason && e.reason.message) || e.reason)));
  const ce = console.error.bind(console);
  console.error = (...a) => { res.errs.push("console: " + a.map(String).join(" ").slice(0, 200)); ce(...a) };
  const tap = async (sel, ms = 500) => { const el = q(sel); if (!el) throw new Error("missing " + sel); el.click(); await wait(ms) };
  setTimeout(async () => {
    try {
      res.feed = document.querySelectorAll("#feed .line1").length;
      res.sep = !!q("#feed .sep");

      await tap('[data-p="tools"]', 1100);
      res.tools = document.querySelectorAll("#tools [data-open]").length;
      await tap('#tools [data-open="squeeze"]', 600);
      res.toolOpts = document.querySelectorAll("#tools .opt").length;
      await tap('#tools [id="hb"]', 500);

      await tap('[data-p="shop"]', 700);
      res.cards = document.querySelectorAll("#pgshop .scard").length;
      res.pen = !!q('.scard[data-group="pen"]');
      res.variant = !!q('.scard[data-group="pen"] .svthumb');
      // every card in a row has to be the same height: a control only some cards carry must not resize the card
      const row = [...document.querySelectorAll("#pgshop .scard")].slice(0, 2).map(c => Math.round(c.getBoundingClientRect().height));
      res.rowH = row;
      const col = [...document.querySelectorAll("#pgshop .scard")].map(c => Math.round(c.getBoundingClientRect().height));
      res.heights = [...new Set(col)];
      await tap('.scard[data-group="pen"] .sadd', 250);
      res.cart = (q(".cartbar .cbt") || {}).textContent || "";

      await tap('[data-act="cart"]', 600);
      res.cartRows = document.querySelectorAll("#cart .crow").length;
      await tap('#cart [data-c="back"]', 500);

      await tap('[data-p="chat"]', 500);
      await tap('[data-act="add"]', 700);
      res.sheet = !!q("#sheet[open]");

      res.ok = true;
    } catch (e) { res.err = String(e && e.message || e) }
    document.title = JSON.stringify(res);
  }, 1600);
})();
</script>
`;

test("the page boots, renders the feed, and a tap reaches the store", { skip, timeout: 180000 }, async () => {
  // a copy, because the harness script has to be appended to index.html and the repo is not the place for it
  const dir = mkdtempSync(join(tmpdir(), "pl-"));
  cpSync(new URL("../pages", import.meta.url), dir, { recursive: true });
  appendFileSync(join(dir, "index.html"), DRIVE);

  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const file = join(dir, path === "/" || path === "" ? "index.html" : path);
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404).end("no") }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/index.html?demo`;

  try {
    // spawned, not spawnSync: the server lives in this process, and a synchronous child would block the event
    // loop that has to answer its requests — the browser then sits on a request that never completes.
    const { dom, err } = await new Promise((resolve, reject) => {
      const child = spawn(BROWSER, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
        "--virtual-time-budget=9000", "--dump-dom", url], { stdio: ["ignore", "pipe", "pipe"] });
      let out = "", stderr = "";
      const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("the browser never finished")) }, 60000);
      child.stdout.on("data", d => { out += d });
      child.stderr.on("data", d => { stderr += d });
      child.on("error", reject);
      child.on("close", () => { clearTimeout(timer); resolve({ dom: out, err: stderr }) });
    });
    assert.ok(dom.length > 1000, "the browser returned nothing: " + err.slice(-300));
    const m = /<title>([\s\S]*?)<\/title>/.exec(dom);
    assert.ok(m, "the page never reported back — it threw before the first tap");
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    assert.equal(res.err, undefined, "the drive script threw: " + res.err);
    assert.equal(res.ok, true, "the drive script did not finish");

    // the chat: real cards, drawn from the demo state
    assert.ok(res.feed >= 3, `the feed rendered ${res.feed} cards`);
    assert.equal(res.sep, true, "no day separator: the feed is not the chat");

    // tools: the hub is a list of tools, and a tool opens with its options
    assert.ok(res.tools >= 15, `the tools hub listed ${res.tools} tools`);
    assert.ok(res.toolOpts >= 2, `Compress PDF rendered ${res.toolOpts} options`);

    // shop: every group has a card, the pen has its slider, and a tap lands in the cart
    assert.ok(res.cards >= 8, `the shop rendered ${res.cards} cards`);
    assert.equal(res.pen, true, "the pen card is not on the shelf");
    assert.equal(res.variant, true, "the pen card has no variant slider");
    assert.match(res.cart, /Rs 10/, `the cart bar says "${res.cart}" after adding a Rs 10 pen`);

    // no size discrepancy: the cards in a row are the same height, and so is every card on the shelf
    assert.equal(res.rowH[0], res.rowH[1], `two cards in a row are ${res.rowH.join(" and ")}px tall`);
    assert.equal(res.heights.length, 1, `the shelf has cards of ${res.heights.join(", ")}px — the grid is ragged`);

    // the cart page and the print sheet open without throwing
    assert.ok(res.cartRows >= 1, "the cart page rendered no rows for a cart with one item");
    assert.equal(res.sheet, true, "the Add a print sheet did not open");

    // the audit itself
    assert.deepEqual(res.errs, [], "the page threw while being used:\n  " + res.errs.join("\n  "));
  } finally {
    await new Promise(r => server.close(r));
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The shop PC, opened as its own link.
//
// `#shoppc` is the address the shop PC is told to open (app.js: `location.hash = "#shoppc"`), and a browser can be sent
// straight to it: the QR sheet, a bookmark, a reload of a tab that was already there. That path never runs start(),
// so nothing on it sets `painted` — and `reveal()` needs `painted` before it will take the boot screen down. The
// shop PC rendered behind a fixed, full-screen boot screen and stayed there: the page had loaded, and no amount of
// waiting opened it. This test is the link, opened cold, asserting that what is behind the boot screen is reachable.
const SHOP_DRIVE = `
<script>
(() => {
  const res = { ok: false, errs: [] };
  addEventListener("error", e => res.errs.push("error: " + (e.message || "") + " @" + (e.filename || "").split("/").pop() + ":" + e.lineno));
  addEventListener("unhandledrejection", e => res.errs.push("rejection: " + String((e.reason && e.reason.message) || e.reason)));
  const ce = console.error.bind(console);
  console.error = (...a) => { res.errs.push("console: " + a.map(String).join(" ").slice(0, 200)); ce(...a) };
  setTimeout(() => {
    try {
      const boot = document.getElementById("boot");
      res.boot = !boot ? "gone" : boot.dataset.done ? "gone" : "stuck";
      const pc = document.getElementById("shoppc");
      res.pc = !!pc && !pc.hidden;
      res.h1 = ((pc && pc.querySelector("h1")) || {}).textContent || "";
      res.code = ((document.getElementById("pcode")) || {}).textContent || "";
      res.ok = true;
    } catch (e) { res.err = String((e && e.message) || e) }
    document.title = JSON.stringify(res);
  }, 3000);
})();
</script>
`;

test("opening the site at #shoppc lifts the boot screen and shows the Shop PC", { skip, timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "pl-shop-"));
  cpSync(new URL("../pages", import.meta.url), dir, { recursive: true });
  appendFileSync(join(dir, "index.html"), SHOP_DRIVE);

  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const file = join(dir, path === "/" || path === "" ? "index.html" : path);
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404).end("no") }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/index.html?demo#shoppc`;

  try {
    const { dom, err } = await new Promise((resolve, reject) => {
      const child = spawn(BROWSER, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
        "--virtual-time-budget=12000", "--dump-dom", url], { stdio: ["ignore", "pipe", "pipe"] });
      let out = "", stderr = "";
      const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("the browser never finished")) }, 60000);
      child.stdout.on("data", d => { out += d });
      child.stderr.on("data", d => { stderr += d });
      child.on("error", reject);
      child.on("close", () => { clearTimeout(timer); resolve({ dom: out, err: stderr }) });
    });
    assert.ok(dom.length > 1000, "the browser returned nothing: " + err.slice(-300));
    const m = /<title>([\s\S]*?)<\/title>/.exec(dom);
    assert.ok(m, "the page never reported back — it threw before the shop PC was drawn");
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    assert.equal(res.err, undefined, "the drive script threw: " + res.err);
    assert.equal(res.ok, true, "the drive script did not finish");

    assert.equal(res.boot, "gone", "the boot screen never came down: #shoppc is behind it");
    assert.equal(res.pc, true, "the Shop PC layer is still hidden");
    assert.match(res.h1, /Shop PC/, `the Shop PC header reads "${res.h1}"`);
    // demo mode answers POST /api/pair with a fixed code: the PC is paired, not merely painted
    assert.match(res.code, /^\d{6}$/, `the Shop PC shows "${res.code}" instead of a six-digit code`);
    assert.deepEqual(res.errs, [], "the page threw while opening #shoppc:\n  " + res.errs.join("\n  "));
  } finally {
    await new Promise(r => server.close(r));
  }
});
