import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

test("a run goes to the shop whole, hands back, undoes, and cancel withdraws it", { skip: !hasSqlite }, async () => {
  const x = makeEnv(); Object.assign(x.env, { DESK_PIN: "4242", SHOP_UPI: "x@upi" });
  const api = { default: (await import("../src/worker.js")).default, ...x };
  const call = async (path, o) => json(await req(api, api.ctx, path, o));
  const user = async n => {
    const email = n + "@student.sfit.ac.in";
    x.db.prepare("INSERT INTO users(id,email,created) VALUES(?,?,0)").run(n, email);
    const o = await call("/api/otp", { method: "POST", body: { email } });
    const { token } = await call("/api/verify", { method: "POST", body: { email, code: o.dev_code } });
    await call("/api/profile", { method: "PUT", token, body: { batch: 1, name: n, upi: n + "@ok", branch: "EXTC", yr: "FE", sec: "B" } });
    return token;
  };
  const owner = await user("owner"), runner = await user("runner");
  const post = async name => {
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ file: name, pages: 2, dueH: 4, copies: 1 }));
    fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
    return (await call("/api/jobs", { method: "POST", token: owner, body: fd, raw: true })).id;
  };
  const ids = [await post("a.pdf"), await post("b.pdf")];
  const row = () => x.db.prepare("SELECT status, shop, runner FROM jobs WHERE id=?").get(ids[0]);
  const take = () => call("/api/jobs/batch", { method: "POST", token: runner, body: { act: "take", ids } });
  await take();
  assert.equal((await call("/api/shop/run", { method: "POST", token: runner, body: {} })).sent, 2);
  const { token: desk } = await call("/api/desk/login", { method: "POST", body: { pin: "4242" } });
  const mark = to => call("/api/desk/mark", { method: "POST", token: desk, body: { ids, to } });
  await mark("printed");
  assert.equal((await mark("collected")).changed, 2);
  assert.deepEqual(row(), { status: "printed", shop: "collected", runner: "runner" });
  assert.equal((await call("/api/desk/undo", { method: "POST", token: desk, body: { ids } })).changed, 2);
  assert.deepEqual(row(), { status: "taken", shop: "printed", runner: "runner" });
  await call("/api/jobs/batch", { method: "POST", token: runner, body: { act: "release", ids } });
  assert.deepEqual(row(), { status: "open", shop: "", runner: null });
});
