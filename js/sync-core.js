/* Append-only group event log. Pure logic (no network/DB) so it is testable and the same on every phone.
   Same set of events => same group state, regardless of arrival order. Unauthorised events are kept in `rejected`, never silently dropped. */
(function (root) {
  var TYPES = ["group.create", "member.add", "member.remove", "expense.add", "expense.edit", "expense.delete", "settlement.add", "settlement.delete"];
  var newId = function () { return (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10); };
  var cmp = function (a, b) { return a.lc - b.lc || (a.author < b.author ? -1 : a.author > b.author ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); };
  function createLog() { return { events: new Map(), lc: 0 }; }
  // Lamport clock: every new local event is later than anything this phone has seen.
  function makeEvent(log, gid, author, type, entityId, payload) {
    log.lc += 1;
    return { id: newId(), gid: gid, type: type, entityId: entityId || null, author: String(author).toLowerCase(), lc: log.lc, ts: Date.now(), payload: payload || {} };
  }
  function validate(e) {
    if (!e || typeof e !== "object") return "not an object";
    if (typeof e.id !== "string" || !e.id || e.id.length > 80) return "bad id";
    if (typeof e.gid !== "string" || !e.gid) return "bad group";
    if (TYPES.indexOf(e.type) < 0) return "unknown type";
    if (typeof e.author !== "string" || !e.author) return "bad author";
    if (!Number.isInteger(e.lc) || e.lc < 1 || e.lc > 1e9) return "bad clock";
    if (typeof e.payload !== "object" || e.payload === null) return "bad payload";
    if (e.type !== "group.create" && e.type !== "member.add" && e.type !== "member.remove" && !e.entityId) return "missing entity";
    return null;
  }
  // Idempotent: the same event id is stored once, so replays and duplicates are harmless.
  function ingest(log, e) {
    var bad = validate(e); if (bad) return { status: "invalid", reason: bad };
    if (log.events.has(e.id)) return { status: "duplicate" };
    log.events.set(e.id, e); if (e.lc > log.lc) log.lc = e.lc;
    return { status: "added" };
  }
  function materialize(log) {
    var st = { owner: null, members: {}, expenses: {}, settlements: {}, tomb: {}, rejected: [] };
    var all = Array.from(log.events.values()).sort(cmp);
    var rej = function (e, why) { st.rejected.push({ id: e.id, type: e.type, author: e.author, reason: why }); };
    all.forEach(function (e) {
      var p = e.payload, isMember = !!st.members[e.author], isOwner = st.owner === e.author;
      if (e.type === "group.create") {
        if (st.owner) return rej(e, "group already created");
        st.owner = e.author; st.members[e.author] = { id: e.author, name: p.ownerName || e.author };
        (p.members || []).forEach(function (m) { if (m && m.id) st.members[String(m.id).toLowerCase()] = { id: String(m.id).toLowerCase(), name: m.name || m.id }; });
        return;
      }
      if (!st.owner) return rej(e, "no group yet");
      if (!isMember) return rej(e, "author is not a member");
      if (e.type === "member.add" || e.type === "member.remove") {
        var id = String(p.id || "").toLowerCase(); if (!id) return rej(e, "missing member id");
        var leaving = e.type === "member.remove" && id === e.author;
        if (!isOwner && !leaving) return rej(e, "only the owner manages members");
        if (e.type === "member.add") st.members[id] = { id: id, name: p.name || id };
        else { if (id === st.owner) return rej(e, "owner cannot be removed"); delete st.members[id]; }
        return;
      }
      var P = function (n) { return Math.round(Number(n) * 100); };
      var checkMoney = function () {
        if (!(isFinite(p.amount) && p.amount > 0)) return "amount must be greater than zero";
        if (e.type.indexOf("settlement") === 0) { if (!st.members[p.from] || !st.members[p.to] || p.from === p.to) return "settlement needs two different members"; return null; }
        if (!st.members[p.paidBy]) return "payer is not a member";
        var ks = Object.keys(p.split || {}), sum = 0; if (!ks.length) return "split is empty";
        for (var i = 0; i < ks.length; i++) { if (!st.members[ks[i]] || !(p.split[ks[i]] >= 0)) return "split includes a non-member or bad amount"; sum += P(p.split[ks[i]]); }
        return sum === P(p.amount) ? null : "split does not add up to the amount";
      };
      var kind = e.type.split(".")[0], op = e.type.split(".")[1], bag = kind === "expense" ? st.expenses : st.settlements;
      if (op === "add") {
        if (bag[e.entityId] || st.tomb[e.entityId]) return rej(e, "id already used or deleted");
        var bad0 = checkMoney(); if (bad0) return rej(e, bad0);
        bag[e.entityId] = Object.assign({}, p, { id: e.entityId, createdBy: e.author, version: 1 });
      } else {
        var cur = bag[e.entityId];
        if (st.tomb[e.entityId] && !cur) return rej(e, "already deleted");
        if (!cur) return rej(e, "unknown record");
        if (cur.createdBy !== e.author && !isOwner) return rej(e, "only the creator or owner can change this");
        if (op === "edit") { var bad1 = checkMoney(); if (bad1) return rej(e, bad1); }
        if (op === "edit") bag[e.entityId] = Object.assign({}, p, { id: e.entityId, createdBy: cur.createdBy, version: cur.version + 1 });
        else { delete bag[e.entityId]; st.tomb[e.entityId] = true; }   // deletion is final: later edits cannot resurrect it
      }
    });
    return { owner: st.owner, members: Object.values(st.members), expenses: Object.values(st.expenses), settlements: Object.values(st.settlements), rejected: st.rejected };
  }
  var api = { TYPES: TYPES, createLog: createLog, makeEvent: makeEvent, ingest: ingest, materialize: materialize, validate: validate };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SyncCore = api;
})(this);
