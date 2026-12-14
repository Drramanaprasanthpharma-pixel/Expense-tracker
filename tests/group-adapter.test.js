// Run: node tests/group-adapter.test.js
const assert = require("node:assert/strict"); const S = require("../js/sync-core.js"), A = require("../js/group-adapter.js"), Settle = require("../js/settlements.js");
// A group exactly as the current app stores it (random ids, rupee amounts, equal + custom splits, a settlement)
const group = { id: "g1", name: "Room 101", desc: "", code: "ABC234", members: [{ id: "m1", name: "Arun" }, { id: "m2", name: "Kumar" }, { id: "m3", name: "Vijay" }, { id: "m4", name: "Suresh" }] };
const ids = group.members.map((m) => m.id), eq = (amt) => Object.fromEntries(Object.entries(Settle.equalSplit(Settle.toP(amt), ids)).map(([k, v]) => [k, v / 100]));
const exps = [
  { id: "e1", gid: "g1", title: "Groceries", amount: 2000, category: "Groceries", date: "2026-12-01", paidBy: "m1", split: eq(2000), type: "equal", desc: "" },
  { id: "e2", gid: "g1", title: "Power", amount: 1000, category: "Electricity", date: "2026-12-02", paidBy: "m2", split: eq(1000), type: "equal", desc: "" },
  { id: "e3", gid: "g1", title: "Trip", amount: 1500.5, category: "Travel", date: "2026-12-03", paidBy: "m3", split: { m1: 500, m3: 500.5, m4: 500 }, type: "custom", desc: "split 3 ways" },
  { id: "e4", gid: "g1", title: "Water", amount: 100, category: "Water", date: "2026-12-04", paidBy: "m4", split: eq(100), type: "equal", desc: "" }];
const sets = [{ id: "s1", gid: "g1", from: "m4", to: "m1", amount: 300, date: "2026-12-05" }];
const emailOf = { m1: "Arun@x.com", m2: "kumar@x.com", m3: "vijay@x.com", m4: "suresh@x.com" };
const legacyBal = Settle.balances(ids, exps, sets), legacySug = Settle.suggest(legacyBal);
const { log } = A.fromLegacy(group, exps, sets, "m1", emailOf), st = S.materialize(log);
assert.deepEqual(st.rejected, [], "no event rejected: " + JSON.stringify(st.rejected));
const back = A.toLegacy(st, "g1"), e2m = Object.fromEntries(Object.entries(emailOf).map(([k, v]) => [v.toLowerCase(), k]));
assert.equal(back.gexp.length, 4); assert.equal(back.sets.length, 1);
// balances and settlement suggestions computed from the event-sourced state are identical to the legacy computation
const bal = Settle.balances(back.members.map((m) => m.id), back.gexp, back.sets);
for (const id of ids) { const r = bal[emailOf[id].toLowerCase()], l = legacyBal[id]; assert.deepEqual([r.paid, r.share, r.sent, r.recv, r.balance], [l.paid, l.share, l.sent, l.recv, l.balance], id); }
assert.deepEqual(Settle.suggest(bal).map((s) => [e2m[s.from], e2m[s.to], s.amountP]), legacySug.map((s) => [s.from, s.to, s.amountP]));
// fields the UI relies on survive the round trip
const x3 = back.gexp.find((x) => x.id === "e3"); assert.equal(x3.type, "custom"); assert.equal(x3.desc, "split 3 ways"); assert.equal(x3.category, "Travel"); assert.equal(x3.gid, "g1");
// a member without an e-mail address cannot be migrated silently
assert.throws(() => A.fromLegacy(group, exps, sets, "m1", { m1: "a@x.com" }), /No e-mail/);
console.log("group-adapter: all tests passed");
