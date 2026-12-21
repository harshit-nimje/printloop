// 8.1.6 — the two things that made every request slower than it had to be.
import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "../src/schema.js";
import { Hub } from "../src/hub.js";

test("a column that already exists is asked about once, not on every request", async () => {
  let n = 0;
  const env = { DB: { prepare: () => ({ run: async () => { n++; throw new Error("duplicate column name: pp") } }) } };
  for (let i = 0; i < 5; i++) assert.equal(await ready(env, "pp"), true);
  assert.equal(n, 1, "the ALTER TABLE ran " + n + " times");
  // a real failure is still retried
  let m = 0;
  const bad = { DB: { prepare: () => ({ run: async () => { m++; throw new Error("database is locked") } }) } };
  await assert.rejects(ready(bad, "vis")); await assert.rejects(ready(bad, "vis"));
  assert.equal(m, 2);
});

test("one ?many=1 call delivers each event to its own audience", async () => {
  const got = [], sock = tag => ({ tag, send: m => got.push([tag, JSON.parse(m).id]) });
  const socks = [sock("b1"), sock("b3"), sock("ua")];
  const hub = new Hub({ getWebSockets: t => t ? socks.filter(s => s.tag === t) : socks });
  await hub.fetch(new Request("https://h/ping?many=1", { method: "POST", body: JSON.stringify([{ id: "x", b: 3 }, { id: "y", u: ["a"] }, { id: "z" }]) }));
  assert.deepEqual(got, [["b3", "x"], ["ua", "y"], ["b1", "z"], ["b3", "z"], ["ua", "z"]]);
});
