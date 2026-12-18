// Run: node tests/sync.test.js   Two simulated devices talk to an in-memory copy of the Supabase functions (supabase/setup.sql).
const assert = require("node:assert/strict");
const { create } = require("../js/sync.js");

function server() {
  const rows = new Map(); let seq = 0; const calls = [];
  const fail = (m) => ({ ok: false, status: 400, text: async () => JSON.stringify({ message: m }) });
  const ok = (j) => ({ ok: true, status: 200, text: async () => (j === undefined ? "" : JSON.stringify(j)) });
  const hasGroup = (c) => rows.has(c + "|group|group");
  return {
    calls,
    fetch: async (url, o) => {
      const fn = url.split("/rpc/")[1], b = JSON.parse(o.body); calls.push(fn);
      if (fn === "et_create") { if (hasGroup(b.p_code)) return fail("code_taken"); rows.set(b.p_code + "|group|group", { kind: "group", id: "group", data: b.p_data, del: false, seq: ++seq }); return ok(); }
      if (!hasGroup(b.p_code)) return fail("no_group");
      if (fn === "et_push") { for (const r of b.p_rows) { const k = b.p_code + "|" + r.kind + "|" + r.id, old = rows.get(k); if (old && old.kind === "group" && old.del) continue; rows.set(k, { kind: r.kind, id: r.id, data: JSON.parse(JSON.stringify(r.data)), del: !!r.del, seq: ++seq }); } return ok(); }
      if (fn === "et_pull") return ok([...rows.entries()].filter(([k, r]) => k.startsWith(b.p_code + "|") && r.seq > b.p_since).map(([, r]) => r).sort((a, c) => a.seq - c.seq));
    },
  };
}
function device(srv) {
  const store = { db: { expenses: [], groups: [], gexp: [], sets: [], sync: { snap: {}, seq: {} } }, save() {}, code: () => "ABCD2345" };
  return { store, sync: create({ store, cfg: { url: "https://x.supabase.co", key: "k" }, fetch: srv.fetch }) };
}
(async () => {
  const srv = server(), A = device(srv), B = device(srv);
  // A creates a synced group with an expense
  const g = { id: "g1", name: "Room 101", desc: "", code: "KMQ7X9ZR", sync: true, members: [{ id: "m1", name: "Arun" }, { id: "m2", name: "Kumar" }] };
  A.store.db.groups.push(g);
  A.store.db.gexp.push({ id: "e1", gid: "g1", title: "Rice", amount: 100, date: "2026-12-01", paidBy: "m1", split: { m1: 50, m2: 50 }, type: "equal" });
  await A.sync.run();
  assert.equal(A.sync.status().state, "ok");

  // B joins with the code and gets everything
  const jg = await B.sync.join("kmq7x9zr");
  assert.equal(jg.id, "g1"); assert.equal(B.store.db.groups.length, 1); assert.equal(B.store.db.gexp.length, 1); assert.equal(B.store.db.gexp[0].title, "Rice");
  await assert.rejects(B.sync.join("KMQ7X9ZR"), /already/);
  await assert.rejects(device(srv).sync.join("ZZZZZZZZ"), /No group found/);
  await assert.rejects(device(srv).sync.join("BAD"), /8 letters/);

  // B adds an expense + a settlement; A receives them
  B.store.db.gexp.unshift({ id: "e2", gid: "g1", title: "Gas", amount: 60, date: "2026-12-02", paidBy: "m2", split: { m1: 30, m2: 30 }, type: "equal" });
  B.store.db.sets.push({ id: "s1", gid: "g1", from: "m2", to: "m1", amount: 20, date: "2026-12-03" });
  await B.sync.run(); await A.sync.run();
  assert.deepEqual(A.store.db.gexp.map((x) => x.id).sort(), ["e1", "e2"]); assert.equal(A.store.db.sets.length, 1);

  // nothing changed: a sync pushes nothing
  srv.calls.length = 0; await A.sync.run();
  assert.deepEqual(srv.calls, ["et_pull"]);

  // edit propagates; delete propagates; member rename propagates
  A.store.db.gexp.find((x) => x.id === "e1").amount = 120;
  A.store.db.gexp = A.store.db.gexp.filter((x) => x.id !== "e2");
  A.store.db.groups[0].members[1].name = "Kumar R";
  await A.sync.run(); await B.sync.run();
  assert.equal(B.store.db.gexp.length, 1); assert.equal(B.store.db.gexp[0].amount, 120); assert.equal(B.store.db.groups[0].members[1].name, "Kumar R");

  // offline: nothing is lost, it syncs later
  const real = srv.fetch; srv.fetch = async () => { throw new TypeError("offline"); };
  const B2 = device({ fetch: srv.fetch }); B2.store.db = B.store.db; B2.sync = create({ store: B2.store, cfg: { url: "u", key: "k" }, fetch: srv.fetch });
  B2.store.db.gexp.push({ id: "e3", gid: "g1", title: "Tea", amount: 10, date: "2026-12-04", paidBy: "m1", split: { m1: 5, m2: 5 }, type: "equal" });
  await B2.sync.run(); assert.equal(B2.sync.status().state, "offline");
  srv.fetch = real; await B.sync.run(); await A.sync.run();
  assert.equal(B.sync.status().state, "ok"); assert.ok(A.store.db.gexp.some((x) => x.id === "e3"));

  // leaving a group on one device does not delete it for others
  B.sync.forget("KMQ7X9ZR"); B.store.db.groups = []; B.store.db.gexp = []; B.store.db.sets = [];
  await B.sync.run(); await A.sync.run();
  assert.equal(A.store.db.groups.length, 1);

  // deleting a group removes it everywhere
  A.store.db.groups = []; A.store.db.gexp = []; A.store.db.sets = [];
  await A.sync.run();
  const C = device(srv); await assert.rejects(C.sync.join("KMQ7X9ZR"), /No group found/);
  assert.deepEqual(A.store.db.sync, { snap: {}, seq: {} });

  // a group still on a second device disappears when pulled
  const D = device(srv); const g2 = { id: "g2", name: "Trip", desc: "", code: "PPPP2222", sync: true, members: [{ id: "a", name: "A" }] };
  D.store.db.groups.push(g2); await D.sync.run();
  const E = device(srv); await E.sync.join("PPPP2222");
  D.store.db.groups = []; await D.sync.run(); await E.sync.run();
  assert.equal(E.store.db.groups.length, 0); assert.deepEqual(E.store.db.sync, { snap: {}, seq: {} });
  console.log("sync: all tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
