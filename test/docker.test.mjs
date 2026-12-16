// The self-hosted server (docker/server.mjs): the worker boots on Miniflare with every binding, the pages are
// served on the same port with the API pointed at it, and roster.csv lets a listed student get a sign-in code.
// The front server must also do what Cloudflare's edge does: own the client address and the Host header.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function serve(env, roster) {
  const data = mkdtempSync(join(tmpdir(), "pl-docker-"));
  writeFileSync(join(data, "roster.csv"), roster);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn(process.execPath, ["docker/server.mjs"], { env: { ...process.env, DATA_DIR: data, PORT: String(port), ...env }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok, no) => { srv.stdout.on("data", d => /PrintLoop on/.test(d) && ok()); srv.on("exit", c => no(new Error("exited " + c))) });
  return { B: `http://localhost:${port}`, stop: () => { srv.kill(); rmSync(data, { recursive: true, force: true }) } };
}
/* workerd reserves about a gigabyte of address space for its heap. On a machine with less than that to spare it dies
   with a tcmalloc "MmapAligned() failed" and the test sees "exited 1" — a crash, not a verdict on the code. So the
   file skips on a small box the way better-sqlite3 skips when it will not build, and runs wherever the server can. */
import { totalmem } from "node:os";
const skip = totalmem() / 1024 ** 3 < 3 ? "docker/server.mjs needs ~1 GB of address space for workerd; this machine has less" : false;

const post = (B, path, body, headers = {}) => fetch(B + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body) });

test("docker server: health, pages, roster sign-in, early replies, real client address", { timeout: 60000, skip }, async () => {
  const { B, stop } = await serve({ DEV_OTP: "1", DESK_PIN: "424242" }, "email,class,batch\nRoster1@student.sfit.ac.in, SE-COMP-A, x\n");
  try {
    const h = await (await fetch(B + "/api/health")).json();
    assert.deepEqual([h.ok, h.d1, h.kv, h.r2, h.do], [true, true, true, true, true]);
    assert.equal(await (await fetch(B + "/config.js")).text(), "window.PL = { API: location.origin };\n");
    assert.equal((await fetch(B + "/")).status, 200);
    // the header line is skipped and a batch that is not a number is left empty instead of failing the start
    const otp = await (await post(B, "/api/otp", { email: "roster1@student.sfit.ac.in" })).json();
    assert.match(otp.dev_code || "", /^\d{6}$/);
    // the worker answers before reading the body: that answer must reach the client, not become a 502
    assert.equal((await post(B, "/api/jobs", new Uint8Array(3e6), { "content-type": "application/pdf" })).status, 401);
    // a client cannot pick its own address: ten wrong PINs from "ten addresses" are ten from one, and the next is refused
    for (let i = 0; i < 10; i++) assert.equal((await post(B, "/api/desk/login", { pin: "000000" }, { "cf-connecting-ip": "9.9.9." + i })).status, 401);
    assert.equal((await post(B, "/api/desk/login", { pin: "000000" }, { "cf-connecting-ip": "8.8.8.8" })).status, 429);
  } finally { stop() }
});

test("docker server: a spoofed Host cannot unlock DEV_OTP on a public address", { timeout: 60000, skip }, async () => {
  const { B, stop } = await serve({ DEV_OTP: "1", PUBLIC_URL: "https://print.example.com" }, "a@student.sfit.ac.in,SE-COMP-A,1\n");
  try {
    const r = await (await post(B, "/api/otp", { email: "a@student.sfit.ac.in" }, { host: "localhost" })).json();
    assert.equal(r.dev_code, undefined);
  } finally { stop() }
});
