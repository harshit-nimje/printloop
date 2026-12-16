// The self-hosted server (docker/server.mjs): the worker boots on Miniflare with every binding, the pages are
// served on the same port with the API pointed at it, and roster.csv lets a listed student get a sign-in code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("docker server: health, pages, roster sign-in", { timeout: 60000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), "pl-docker-"));
  writeFileSync(join(data, "roster.csv"), "Roster1@student.sfit.ac.in, SE-COMP-A, 1\n");
  const port = 20000 + Math.floor(Math.random() * 20000), B = `http://localhost:${port}`;
  const srv = spawn(process.execPath, ["docker/server.mjs"], { env: { ...process.env, DATA_DIR: data, PORT: String(port), DEV_OTP: "1" }, stdio: ["ignore", "pipe", "inherit"] });
  try {
    await new Promise((ok, no) => { srv.stdout.on("data", d => /PrintLoop on/.test(d) && ok()); srv.on("exit", c => no(new Error("exited " + c))) });
    const h = await (await fetch(B + "/api/health")).json();
    assert.deepEqual([h.ok, h.d1, h.kv, h.r2, h.do], [true, true, true, true, true]);
    assert.equal(await (await fetch(B + "/config.js")).text(), "window.PL = { API: location.origin };\n");
    assert.equal((await fetch(B + "/")).status, 200);
    const otp = await (await fetch(B + "/api/otp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "roster1@student.sfit.ac.in" }) })).json();
    assert.match(otp.dev_code || "", /^\d{6}$/);
  } finally { srv.kill(); rmSync(data, { recursive: true, force: true }) }
});
