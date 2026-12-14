/* Bridges the existing group data (names + random ids) and the identity-based event log. Pure, tested, not yet used by the UI. */
(function (root) {
  var SC = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./sync-core.js") : root.SyncCore;
  var strip = function (o, keys) { var r = {}; Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) r[k] = o[k]; }); return r; };
  // emailOf: { legacyMemberId: "person@gmail.com" } (required for every member; legacy members have no e-mail yet).
  function fromLegacy(group, exps, sets, ownerMemberId, emailOf, log) {
    log = log || SC.createLog();
    var map = function (id) { var m = emailOf[id]; if (!m) throw new Error("No e-mail for member " + id); return String(m).toLowerCase(); };
    var owner = map(ownerMemberId), out = [];
    var push = function (type, entity, payload) { var e = SC.makeEvent(log, group.id, owner, type, entity, payload); SC.ingest(log, e); out.push(e); };
    push("group.create", null, { ownerName: (group.members.find(function (m) { return m.id === ownerMemberId; }) || {}).name, name: group.name, desc: group.desc || "",
      members: group.members.filter(function (m) { return m.id !== ownerMemberId; }).map(function (m) { return { id: map(m.id), name: m.name }; }) });
    exps.forEach(function (x) {
      var split = {}; Object.keys(x.split).forEach(function (k) { split[map(k)] = x.split[k]; });
      push("expense.add", x.id, Object.assign(strip(x, ["id", "gid", "paidBy", "split"]), { paidBy: map(x.paidBy), split: split }));
    });
    sets.forEach(function (s) { push("settlement.add", s.id, { from: map(s.from), to: map(s.to), amount: s.amount, date: s.date }); });
    return { log: log, events: out };
  }
  // Materialized state -> the shapes the existing UI and Settle.* already use.
  function toLegacy(state, gid) {
    return {
      members: state.members.map(function (m) { return { id: m.id, name: m.name }; }),
      gexp: state.expenses.map(function (x) { return Object.assign(strip(x, ["createdBy", "version"]), { gid: gid }); }),
      sets: state.settlements.map(function (x) { return Object.assign(strip(x, ["createdBy", "version"]), { gid: gid }); })
    };
  }
  var api = { fromLegacy: fromLegacy, toLegacy: toLegacy };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.GroupAdapter = api;
})(this);
