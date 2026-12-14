/* Pure group maths in integer paise (no floating-point drift). Works in the browser and in Node tests. */
(function (root) {
  var toP = function (n) { return Math.round(Number(n || 0) * 100); };
  var fromP = function (p) { return p / 100; };
  // Equal split: leftover paise go to the first people (sorted by id) so shares always add up exactly.
  function equalSplit(totalP, ids) {
    var s = ids.slice().sort(), n = s.length, base = Math.floor(totalP / n), rem = totalP % n, o = {};
    s.forEach(function (id, i) { o[id] = base + (i < rem ? 1 : 0); });
    return o;
  }
  // balance = paid - share + settlements sent - settlements received (positive = should receive).
  function balances(memberIds, exps, sets, upToMonth) {
    var ok = function (d) { return !upToMonth || d.slice(0, 7) <= upToMonth; }, b = {};
    var row = function (id) { return b[id] || (b[id] = { paid: 0, share: 0, sent: 0, recv: 0, balance: 0 }); };
    memberIds.forEach(row);
    exps.filter(function (e) { return ok(e.date); }).forEach(function (e) {
      row(e.paidBy).paid += toP(e.amount);
      Object.keys(e.split).forEach(function (id) { row(id).share += toP(e.split[id]); });
    });
    sets.filter(function (s) { return ok(s.date); }).forEach(function (s) { row(s.from).sent += toP(s.amount); row(s.to).recv += toP(s.amount); });
    Object.keys(b).forEach(function (id) { var r = b[id]; r.balance = r.paid - r.share + r.sent - r.recv; });
    return b;
  }
  // Greedy: largest debtor pays largest creditor. Never needs more than (people - 1) payments.
  function suggest(b) {
    var cr = [], db = [], out = [];
    Object.keys(b).forEach(function (id) { var v = b[id].balance; if (v > 0) cr.push({ id: id, v: v }); else if (v < 0) db.push({ id: id, v: -v }); });
    while (cr.length && db.length) {
      cr.sort(function (a, c) { return c.v - a.v; }); db.sort(function (a, c) { return c.v - a.v; });
      var x = Math.min(cr[0].v, db[0].v);
      out.push({ from: db[0].id, to: cr[0].id, amountP: x });
      cr[0].v -= x; db[0].v -= x;
      if (!cr[0].v) cr.shift();
      if (db.length && !db[0].v) db.shift();
    }
    return out;
  }
  var api = { toP: toP, fromP: fromP, equalSplit: equalSplit, balances: balances, suggest: suggest };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Settle = api;
})(this);
