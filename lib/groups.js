// All money maths is in integer paise to avoid floating-point drift.
export const toP = (n) => Math.round(Number(n || 0) * 100);
export const fromP = (p) => p / 100;

// Mirrors the SQL: leftover paise go to the first members (sorted by id).
export function equalSplitP(totalP, ids) {
  const sorted = [...ids].sort(), n = sorted.length, base = Math.floor(totalP / n), rem = totalP % n;
  return Object.fromEntries(sorted.map((id, i) => [id, base + (i < rem ? 1 : 0)]));
}

// Balance = paid - share + settlements sent - settlements received. Positive = should receive, negative = should pay.
export function computeBalances(memberIds, expenses, settlements, upToMonth) {
  const ok = (d) => !upToMonth || d.slice(0, 7) <= upToMonth, b = {};
  const row = (id) => (b[id] ||= { paid: 0, share: 0, sent: 0, received: 0 });
  memberIds.forEach(row);
  expenses.filter((e) => ok(e.spent_on)).forEach((e) => {
    row(e.paid_by).paid += toP(e.amount);
    (e.expense_splits || []).forEach((s) => (row(s.user_id).share += toP(s.share)));
  });
  settlements.filter((s) => ok(s.settled_on)).forEach((s) => { row(s.from_user).sent += toP(s.amount); row(s.to_user).received += toP(s.amount); });
  Object.values(b).forEach((r) => (r.balance = r.paid - r.share + r.sent - r.received));
  return b;
}

// Greedy matching of the largest debtor with the largest creditor: at most (people - 1) payments.
export function suggestSettlements(balances) {
  const cr = [], db = [];
  Object.entries(balances).forEach(([id, r]) => (r.balance > 0 ? cr.push({ id, v: r.balance }) : r.balance < 0 && db.push({ id, v: -r.balance })));
  const out = [];
  while (cr.length && db.length) {
    cr.sort((a, b) => b.v - a.v); db.sort((a, b) => b.v - a.v);
    const x = Math.min(cr[0].v, db[0].v);
    out.push({ from: db[0].id, to: cr[0].id, amountP: x });
    cr[0].v -= x; db[0].v -= x;
    if (!cr[0].v) cr.shift(); if (!db[0].v) db.shift();
  }
  return out;
}

export function monthStats(expenses, month) {
  const rows = expenses.filter((e) => e.spent_on.startsWith(month)), byCat = {}, byPayer = {};
  let total = 0;
  rows.forEach((e) => { const p = toP(e.amount); total += p; byCat[e.category] = (byCat[e.category] || 0) + p; byPayer[e.paid_by] = (byPayer[e.paid_by] || 0) + p; });
  return { total, byCat, byPayer, count: rows.length };
}
