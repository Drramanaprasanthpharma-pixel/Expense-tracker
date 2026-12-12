// Run: node tests/settlements.test.js
const assert = require("node:assert/strict");
const { toP, equalSplit, balances, suggest } = require("../js/settlements.js");
const ids = ["arun", "kumar", "vijay", "suresh"];
const mk = (paidBy, amount, date) => ({ paidBy, amount, date, split: Object.fromEntries(Object.entries(equalSplit(toP(amount), ids)).map(([k, v]) => [k, v / 100])) });
const ex = [mk("arun", 2000, "2026-12-01"), mk("kumar", 1000, "2026-12-02"), mk("vijay", 1500, "2026-12-03"), mk("suresh", 500, "2026-12-04")];
let b = balances(ids, ex, []);
assert.deepEqual(ids.map((i) => b[i].balance), [75000, -25000, 25000, -75000]);          // +750 -250 +250 -750
const sug = suggest(b);
assert.deepEqual(sug, [{ from: "suresh", to: "arun", amountP: 75000 }, { from: "kumar", to: "vijay", amountP: 25000 }]);
const st = sug.map((s) => ({ from: s.from, to: s.to, amount: s.amountP / 100, date: "2026-12-05" }));
b = balances(ids, ex, st); assert.ok(ids.every((i) => b[i].balance === 0)); assert.equal(suggest(b).length, 0);
const big = [mk("arun", 8000, "2026-11-02"), mk("kumar", 1200, "2026-11-03"), mk("vijay", 3000, "2026-11-04"), mk("suresh", 800, "2026-11-05")];
assert.ok(ids.every((i) => balances(ids, big, [])[i].share === 325000));                    // 13,000 / 4 = 3,250
assert.equal(balances(ids, [...big, ...ex], [], "2026-11").arun.paid, 800000);              // months stay separate
assert.equal(balances(ids, [...big, ...ex], []).arun.paid, 1000000);
const sp = equalSplit(10000, ["a", "b", "c"]); assert.deepEqual(Object.values(sp), [3334, 3333, 3333]);
const odd = [{ paidBy: "a", amount: 100, date: "2026-12-01", split: { a: 33.34, b: 33.33, c: 33.33 } }];
assert.equal(Object.values(balances(["a", "b", "c"], odd, [])).reduce((s, r) => s + r.balance, 0), 0);
const five = { a: { balance: 500 }, b: { balance: 300 }, c: { balance: -200 }, d: { balance: -400 }, e: { balance: -200 } };
const s5 = suggest(five); assert.ok(s5.length <= 4); assert.equal(s5.reduce((s, x) => s + x.amountP, 0), 800);
console.log("settlement maths: all tests passed");
