// Run: node tests/sync-core.test.js
const assert = require("node:assert/strict"); const S = require("../js/sync-core.js");
const G = "g1", own = "arun@x.com", kum = "kumar@x.com", rav = "ravi@x.com", out = "eve@x.com";
const mk = (log, who, type, id, p) => S.makeEvent(log, G, who, type, id, p);
const A = S.createLog(); const evs = [];
const push = (e) => { evs.push(e); S.ingest(A, e); return e; };
push(mk(A, own, "group.create", null, { ownerName: "Arun", members: [{ id: kum, name: "Kumar" }, { id: rav, name: "Ravi" }] }));
push(mk(A, own, "expense.add", "e1", { title: "Groceries", amount: 2000, paidBy: own, split: { [own]: 1000, [kum]: 1000 }, date: "2026-12-01" }));
push(mk(A, kum, "expense.add", "e2", { title: "Power", amount: 900, paidBy: kum, split: { [own]: 300, [kum]: 300, [rav]: 300 }, date: "2026-12-02" }));
push(mk(A, kum, "expense.edit", "e2", { title: "Power bill", amount: 1200, paidBy: kum, split: { [own]: 400, [kum]: 400, [rav]: 400 }, date: "2026-12-02" }));
push(mk(A, own, "settlement.add", "s1", { from: rav, to: kum, amount: 400, date: "2026-12-03" }));
const state = S.materialize(A);
assert.equal(state.expenses.length, 2); assert.equal(state.expenses.find((e) => e.id === "e2").amount, 1200); assert.equal(state.expenses.find((e) => e.id === "e2").version, 2);
// 1. duplicates / replays are idempotent
assert.equal(S.ingest(A, evs[1]).status, "duplicate"); assert.equal(A.events.size, 5);
// 2. any arrival order gives the identical state (deterministic conflict handling)
for (let i = 0; i < 20; i++) { const B = S.createLog(); [...evs].sort(() => Math.random() - 0.5).forEach((e) => S.ingest(B, e)); assert.deepEqual(S.materialize(B), state); }
// 3. authorization: outsiders, non-owners and strangers are rejected AND recorded, never silently dropped
const C = S.createLog(); evs.forEach((e) => S.ingest(C, e));
S.ingest(C, mk(C, out, "expense.add", "x1", { title: "Evil", amount: 1, paidBy: out, split: {}, date: "2026-12-04" }));
S.ingest(C, mk(C, kum, "member.add", null, { id: out, name: "Eve" }));
S.ingest(C, mk(C, rav, "expense.delete", "e1", {}));          // Ravi did not create e1 and is not owner
S.ingest(C, mk(C, own, "member.remove", null, { id: own }));  // owner cannot be removed
const s2 = S.materialize(C); assert.deepEqual(s2.rejected.map((r) => r.reason).sort(), ["author is not a member", "only the creator or owner can change this", "only the owner manages members", "owner cannot be removed"]);
assert.equal(s2.expenses.length, 2); assert.ok(!s2.members.some((m) => m.id === out));
// 4. concurrent offline edits: later logical clock wins, tie broken by author, same result everywhere
const P1 = S.createLog(), P2 = S.createLog(); evs.forEach((e) => { S.ingest(P1, e); S.ingest(P2, e); });
const eA = mk(P1, own, "expense.edit", "e1", { title: "Groceries A", amount: 2100, paidBy: own, split: { [own]: 2100 }, date: "2026-12-01" });
const eB = mk(P2, own, "expense.edit", "e1", { title: "Groceries B", amount: 2200, paidBy: own, split: { [own]: 2200 }, date: "2026-12-01" });
[eA, eB].forEach((e) => { S.ingest(P1, e); S.ingest(P2, e); }); assert.deepEqual(S.materialize(P1), S.materialize(P2));
// 5. deletion is final; edit after delete cannot resurrect, and is recorded as rejected
const D = S.createLog(); evs.forEach((e) => S.ingest(D, e));
S.ingest(D, mk(D, own, "expense.delete", "e1", {})); S.ingest(D, mk(D, own, "expense.edit", "e1", { title: "Back", amount: 1, paidBy: own, split: {}, date: "2026-12-01" }));
const s3 = S.materialize(D); assert.ok(!s3.expenses.some((e) => e.id === "e1")); assert.ok(s3.rejected.some((r) => r.reason === "already deleted"));
// 6. malformed events are refused with a reason
assert.equal(S.ingest(D, { id: "z", type: "nope" }).status, "invalid"); assert.equal(S.ingest(D, null).status, "invalid");
// 7. offline then reconnect: pending local events merge into the remote log without loss
const remote = S.createLog(); evs.forEach((e) => S.ingest(remote, e)); const phone = S.createLog(); evs.forEach((e) => S.ingest(phone, e));
const pend = [mk(phone, rav, "expense.add", "e9", { title: "Tea", amount: 60, paidBy: rav, split: { [rav]: 60 }, date: "2026-12-05" })];
pend.forEach((e) => S.ingest(remote, e)); assert.equal(S.materialize(remote).expenses.length, 3);
// 8. materialized state feeds the existing balance maths
const Settle = require("../js/settlements.js"); const ex = state.expenses.map((e) => ({ paidBy: e.paidBy, amount: e.amount, date: e.date, split: e.split }));
const bal = Settle.balances(state.members.map((m) => m.id), ex, []); assert.equal(Object.values(bal).reduce((s, r) => s + r.balance, 0), 0);
// 9. review fixes: leaving, payload validation, clock bound
const R = S.createLog(); evs.forEach((e) => S.ingest(R, e));
S.ingest(R, mk(R, rav, "member.remove", null, { id: rav }));                 // a member may leave
S.ingest(R, mk(R, kum, "member.remove", null, { id: own }));                 // but not remove others
S.ingest(R, mk(R, own, "expense.add", "bad1", { title: "x", amount: 100, paidBy: own, split: { [own]: 40, [kum]: 40 }, date: "2026-12-06" }));   // 80 != 100
S.ingest(R, mk(R, own, "expense.add", "bad2", { title: "x", amount: 100, paidBy: "nobody@x.com", split: { [own]: 100 }, date: "2026-12-06" }));
S.ingest(R, mk(R, own, "expense.add", "bad3", { title: "x", amount: -5, paidBy: own, split: { [own]: -5 }, date: "2026-12-06" }));
S.ingest(R, mk(R, own, "settlement.add", "bad4", { from: own, to: own, amount: 10, date: "2026-12-06" }));
const s9 = S.materialize(R); const why = s9.rejected.map((r) => r.reason);
assert.ok(!s9.members.some((m) => m.id === rav), "Ravi left"); assert.ok(s9.members.some((m) => m.id === own));
for (const w of ["only the owner manages members", "split does not add up to the amount", "payer is not a member", "amount must be greater than zero", "settlement needs two different members"]) assert.ok(why.includes(w), w);
assert.equal(s9.expenses.length, 2);
assert.equal(S.ingest(R, { ...mk(R, own, "expense.add", "far", {}), lc: 2e9 }).status, "invalid");
console.log("sync-core: all tests passed");
