import assert from "node:assert/strict";
import { computeBalances, suggestSettlements, equalSplitP, monthStats, toP } from "../lib/groups.js";
const ids = ["arun", "kumar", "vijay", "suresh"];
const mk = (id, paid_by, amount, d, cat = "Other") => ({ id, paid_by, amount, spent_on: d, category: cat,
  expense_splits: Object.entries(equalSplitP(toP(amount), ids)).map(([user_id, p]) => ({ user_id, share: p / 100 })) });
const ex = [mk(1, "arun", 2000, "2026-12-01", "Groceries"), mk(2, "kumar", 1000, "2026-12-02", "Electricity"), mk(3, "vijay", 1500, "2026-12-03"), mk(4, "suresh", 500, "2026-12-04", "Water")];
let b = computeBalances(ids, ex, []);
assert.deepEqual(ids.map((i) => b[i].balance), [75000, -25000, 25000, -75000]); // +750 -250 +250 -750
const sug = suggestSettlements(b);
assert.deepEqual(sug, [{ from: "suresh", to: "arun", amountP: 75000 }, { from: "kumar", to: "vijay", amountP: 25000 }]);
// record both settlements -> everyone settled
const st = sug.map((s, i) => ({ id: i, from_user: s.from, to_user: s.to, amount: s.amountP / 100, settled_on: "2026-12-05" }));
b = computeBalances(ids, ex, st); assert.ok(ids.every((i) => b[i].balance === 0));
assert.equal(suggestSettlements(b).length, 0);
// spec example 1: 13,000 monthly, 3,250 each
const big = [mk(5, "arun", 8000, "2026-11-02", "Rent"), mk(6, "kumar", 1200, "2026-11-03"), mk(7, "vijay", 3000, "2026-11-04"), mk(8, "suresh", 800, "2026-11-05")];
assert.equal(monthStats(big, "2026-11").total, 1300000);
assert.ok(ids.every((i) => computeBalances(ids, big, [])[i].share === 325000));
// months stay separate: November balances unaffected by December rows, cumulative view includes both
assert.equal(computeBalances(ids, [...big, ...ex], [], "2026-11").arun.paid, 800000);
assert.equal(computeBalances(ids, [...big, ...ex], []).arun.paid, 1000000);
// rounding: 100.00 among 3 -> 33.34 + 33.33 + 33.33 = exactly 100.00, and balances always sum to zero
const sp = equalSplitP(10000, ["a", "b", "c"]); assert.equal(Object.values(sp).reduce((s, x) => s + x, 0), 10000);
assert.deepEqual(Object.values(sp), [3334, 3333, 3333]);
const odd = [{ id: 1, paid_by: "a", amount: 100, spent_on: "2026-12-01", expense_splits: Object.entries(sp).map(([user_id, p]) => ({ user_id, share: p / 100 })) }];
const ob = computeBalances(["a", "b", "c"], odd, []); assert.equal(Object.values(ob).reduce((s, r) => s + r.balance, 0), 0);
// a member who left still keeps their historical share
assert.equal(computeBalances(["a"], odd, [])["c"].share, 3333);
// minimal payments: 5 people, never more than 4 transfers
const five = { a: { balance: 500 }, b: { balance: 300 }, c: { balance: -200 }, d: { balance: -400 }, e: { balance: -200 } };
const s5 = suggestSettlements(five); assert.ok(s5.length <= 4); assert.equal(s5.reduce((s, x) => s + x.amountP, 0), 800);
console.log("all group calculation tests passed");
