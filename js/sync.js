/* Multi-device sync through Supabase RPC (plain fetch, no library). Local-first: LocalStorage stays the source of truth.
   Each "scope" (a group, or my private expenses) is diffed against a snapshot, changed records are pushed, then everything
   newer on the server is pulled. Logged in: access is by account (membership + my own data). Not logged in: the invite code. */
(function (root) {
  var CODE_RE = /^[A-Z2-9]{8}$/, ME = "@me";
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }
  var groupData = function (g) { return { id: g.id, name: g.name, desc: g.desc || "", members: g.members }; };
  var split = function (k) { var i = k.indexOf(":"); return [k.slice(0, i), k.slice(i + 1)]; };

  function create(env) {
    var st = { state: "off", last: 0, msg: "" }, busy = false, again = false, kt = null, restoredFor = null;
    var cfgOk = function () { var c = env.cfg; return !!(c && c.url && c.key); };
    var authed = function () { return !!(env.auth && env.auth.signedIn()); };
    var blocked = function () { return !!(env.auth && env.auth.required() && !env.auth.signedIn()); };   // login needed first
    function meta() { var d = env.store.db; if (!d.sync) d.sync = {}; d.sync.snap = d.sync.snap || {}; d.sync.seq = d.sync.seq || {}; return d.sync; }
    function setStatus(s, msg) { st.state = s; st.msg = msg || ""; if (s === "ok") st.last = Date.now(); if (env.onStatus) env.onStatus(st); }
    var groupCodes = function (m) { return Object.keys(m.snap).filter(function (c) { return c !== ME; }); };
    function isActive() { return cfgOk() && !blocked() && (authed() || env.store.db.groups.some(function (g) { return g.sync; }) || groupCodes(meta()).length > 0); }

    function rpc(fn, body) {
      var was = authed();
      return Promise.resolve(was ? env.auth.getToken() : null).then(function (t) {
        if (was && !t) { var x = new Error("Signed out. Please log in again."); throw x; }
        var key = env.cfg.key, h = { "Content-Type": "application/json", apikey: key };
        if (t) h.Authorization = "Bearer " + t; else if (/^eyJ/.test(key)) h.Authorization = "Bearer " + key;
        var name = t && /^et_/.test(fn) ? fn.replace(/^et_/, "et2_") : fn;
        return env.fetch(env.cfg.url.replace(/\/+$/, "") + "/rest/v1/rpc/" + name, { method: "POST", headers: h, body: JSON.stringify(body) }).then(function (r) {
          return r.text().then(function (txt) {
            var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { }
            if (!r.ok) { var e = new Error((j && j.message) || "HTTP " + r.status); e.status = r.status; throw e; }
            return j;
          });
        }, function () { var n = new Error("No connection"); n.net = true; throw n; });
      });
    }

    function localRows(g) {
      var d = env.store.db, o = { "group:group": { kind: "group", id: "group", data: groupData(g) } };
      d.gexp.forEach(function (x) { if (x.gid === g.id) o["gexp:" + x.id] = { kind: "gexp", id: x.id, data: x }; });
      d.sets.forEach(function (x) { if (x.gid === g.id) o["set:" + x.id] = { kind: "set", id: x.id, data: x }; });
      return o;
    }
    function applyGroupRow(c, r) {
      var d = env.store.db, m = meta(), snap = m.snap[c] || (m.snap[c] = {}), key = r.kind + ":" + r.id, g = d.groups.find(function (x) { return x.code === c; });
      if (r.kind === "group") {
        if (r.del) {
          if (!g) return false;
          d.groups = d.groups.filter(function (x) { return x !== g; });
          d.gexp = d.gexp.filter(function (x) { return x.gid !== g.id; });
          d.sets = d.sets.filter(function (x) { return x.gid !== g.id; });
          return true;
        }
        var h = canon(r.data);
        if (!g) { d.groups.push({ id: r.data.id, name: r.data.name, desc: r.data.desc || "", code: c, sync: true, members: r.data.members }); snap[key] = h; return true; }
        if (snap[key] === h) return false;
        g.name = r.data.name; g.desc = r.data.desc || ""; g.members = r.data.members; snap[key] = h; return true;
      }
      if (!g) return false;
      return upsert(d[r.kind === "gexp" ? "gexp" : "sets"], snap, key, r);
    }
    function upsert(list, snap, key, r) {
      var i = list.findIndex(function (x) { return x.id === r.id; });
      if (r.del) { delete snap[key]; if (i < 0) return false; list.splice(i, 1); return true; }
      var h = canon(r.data);
      if (snap[key] === h && i >= 0) return false;
      if (i >= 0) list[i] = r.data; else list.unshift(r.data);
      snap[key] = h; return true;
    }
    function groupScope(c, g) {
      return {
        key: c, rows: function () { return localRows(g); },
        push: function (rows) { return rpc("et_push", { p_code: c, p_rows: rows }); },
        pull: function (since) { return rpc("et_pull", { p_code: c, p_since: since }); },
        apply: function (r) { return applyGroupRow(c, r); },
        gone: function () { return !env.store.db.groups.some(function (x) { return x.code === c; }); }
      };
    }
    function meScope() {
      return {
        key: ME,
        rows: function () { var o = {}; env.store.db.expenses.forEach(function (x) { o["exp:" + x.id] = { kind: "exp", id: x.id, data: x }; }); return o; },
        push: function (rows) { return rpc("et2_p_push", { p_rows: rows }); },
        pull: function (since) { return rpc("et2_p_pull", { p_since: since }); },
        apply: function (r) { var m = meta(); return upsert(env.store.db.expenses, m.snap[ME] || (m.snap[ME] = {}), "exp:" + r.id, r); },
        gone: function () { return false; }
      };
    }

    function sendChunks(pushFn, out, keys, snap) {
      var p = Promise.resolve();
      for (var i = 0; i < out.length; i += 100) (function (a) {
        p = p.then(function () {
          return pushFn(out.slice(a, a + 100)).then(function () {
            keys.slice(a, a + 100).forEach(function (kh) { if (kh[1] === null) delete snap[kh[0]]; else snap[kh[0]] = kh[1]; });
          });
        });
      })(i);
      return p;
    }
    function pushScope(sc) {
      var m = meta(), snap = m.snap[sc.key] || (m.snap[sc.key] = {}), rows = sc.rows(), out = [], keys = [];
      Object.keys(rows).forEach(function (k) { var h = canon(rows[k].data); if (snap[k] !== h) { out.push({ kind: rows[k].kind, id: rows[k].id, data: rows[k].data, del: false }); keys.push([k, h]); } });
      Object.keys(snap).forEach(function (k) { if (!rows[k]) { var s = split(k); out.push({ kind: s[0], id: s[1], data: null, del: true }); keys.push([k, null]); } });
      return sendChunks(sc.push, out, keys, snap);
    }
    function pullScope(sc) {
      var m = meta(), since = m.seq[sc.key] || 0;
      return sc.pull(since).then(function (rows) {
        rows = rows || [];
        rows.sort(function (a, b) { return (a.kind === "group" ? 0 : 1) - (b.kind === "group" ? 0 : 1) || a.seq - b.seq; });
        var changed = false;
        rows.forEach(function (r) { if (sc.apply(r)) changed = true; if (r.seq > since) since = r.seq; });
        m.seq[sc.key] = since;
        if (sc.gone()) { delete m.snap[sc.key]; delete m.seq[sc.key]; return changed; }
        return rows.length >= 1000 ? pullScope(sc).then(function (x) { return x || changed; }) : changed;
      });
    }
    function pushDeleted(c) {
      var m = meta(), snap = m.snap[c] || {}, out = [], keys = [];
      Object.keys(snap).forEach(function (k) { var s = split(k); out.push({ kind: s[0], id: s[1], data: null, del: true }); keys.push([k, null]); });
      return sendChunks(groupScope(c).push, out, keys, snap).then(null, function (e) { if (e.message !== "no_group" && e.message !== "not_member") throw e; }).then(function () { delete m.snap[c]; delete m.seq[c]; });
    }
    function withMember(c, fn) {   // logged in but not (yet) a member, e.g. a group made before login: claim it, then retry
      return fn().then(null, function (e) { if (authed() && e.message === "not_member") return rpc("et2_join", { p_code: c }).then(fn); throw e; });
    }
    function syncGroup(c) {
      var m = meta(), g = env.store.db.groups.find(function (x) { return x.code === c && x.sync; }), first = Promise.resolve();
      if (!g) return pushDeleted(c).then(function () { return false; });
      var sc = groupScope(c, g);
      if (!m.snap[c] || m.snap[c]["group:group"] === undefined) {
        first = rpc("et_create", { p_code: c, p_data: groupData(g) }).then(function () {
          m.snap[c] = m.snap[c] || {}; m.snap[c]["group:group"] = canon(groupData(g)); m.seq[c] = 0;
        }, function (e) {
          if (e.message !== "code_taken") throw e;
          m.snap[c] = {}; m.seq[c] = 0;                                        // already on the server (restored backup, or made before login): merge
          return authed() ? rpc("et2_join", { p_code: c }) : null;
        });
      }
      return first.then(function () { return withMember(c, function () { return pushScope(sc).then(function () { return pullScope(sc); }); }); });
    }
    function restore() {   // logged in on a new device: bring back the groups of this account
      var u = env.auth.user(), uid = u && u.id;
      if (!uid || restoredFor === uid) return Promise.resolve(false);
      return rpc("et2_me", {}).then(function (me) {
        var m = meta(), changed = false, codes = (me && me.codes) || [];
        return codes.reduce(function (p, c) {
          return p.then(function () {
            if (env.store.db.groups.some(function (g) { return g.code === c; }) || m.snap[c]) return;
            m.snap[c] = {}; m.seq[c] = 0;
            return pullScope(groupScope(c, null)).then(function (ch) { if (ch) changed = true; });
          });
        }, Promise.resolve()).then(function () { restoredFor = uid; return changed; });
      });
    }

    function run() {
      if (!isActive()) { setStatus("off"); return Promise.resolve(false); }
      if (busy) { again = true; return Promise.resolve(false); }
      busy = true; setStatus("syncing");
      var m = meta(), codes = {}, changed = false, err = null, steps = [];
      var step = function (fn) { steps.push(function () { return fn().then(function (ch) { if (ch) changed = true; }, function (e) { err = e; }); }); };
      if (authed() && env.store.db.profile && env.store.db.profile.unsynced) {
        steps.push(function () { var p = env.store.db.profile; return rpc("et2_set_profile", { p_name: p.name, p_phone: p.phone }).then(function () { delete p.unsynced; }, function () { }); });
      }
      if (authed()) { step(restore); step(function () { var sc = meScope(); return pushScope(sc).then(function () { return pullScope(sc); }); }); }
      env.store.db.groups.forEach(function (g) { if (g.sync) codes[g.code] = 1; });
      groupCodes(m).forEach(function (c) { codes[c] = 1; });
      return steps.reduce(function (p, s) { return p.then(s); }, Promise.resolve()).then(function () {
        var m2 = meta(); env.store.db.groups.forEach(function (g) { if (g.sync) codes[g.code] = 1; }); groupCodes(m2).forEach(function (c) { codes[c] = 1; });
        return Object.keys(codes).reduce(function (p, c) {
          return p.then(function () { return syncGroup(c).then(function (ch) { if (ch) changed = true; }, function (e) { err = e; }); });
        }, Promise.resolve());
      }).then(function () {
        busy = false;
        env.store.save(true);
        if (changed && env.onChange) env.onChange();
        if (err) setStatus(err.net ? "offline" : "error", err.message); else setStatus("ok");
        if (again) { again = false; return run(); }
        return changed;
      });
    }
    function join(code) {
      code = String(code || "").trim().toUpperCase();
      if (!CODE_RE.test(code)) return Promise.reject(new Error("Invite codes have 8 letters and numbers."));
      var d = env.store.db, m = meta();
      if (d.groups.some(function (g) { return g.code === code; })) return Promise.reject(new Error("You are already in this group."));
      m.snap[code] = {}; m.seq[code] = 0;
      var undo = function () { delete m.snap[code]; delete m.seq[code]; };
      return (authed() ? rpc("et2_join", { p_code: code }) : Promise.resolve()).then(function () { return pullScope(groupScope(code, null)); }).then(function () {
        var g = d.groups.find(function (x) { return x.code === code; });
        if (!g) { undo(); throw new Error("No group found with this code."); }
        env.store.save(true); return g;
      }, function (e) { undo(); throw (e.message === "no_group" ? new Error("No group found with this code.") : e); });
    }
    function diffCount(sc) {
      var snap = meta().snap[sc.key] || {}, rows = sc.rows(), c = 0;
      Object.keys(rows).forEach(function (k) { if (snap[k] !== canon(rows[k].data)) c++; });
      Object.keys(snap).forEach(function (k) { if (!rows[k]) c++; });
      return c;
    }
    return {
      pending: function () {   // how many records on this device are not uploaded yet
        var o = { personal: authed() ? diffCount(meScope()) : 0, groups: {} };
        env.store.db.groups.forEach(function (g) { if (g.sync) o.groups[g.code] = diffCount(groupScope(g.code, g)); });
        return o;
      },
      resync: function () { var m = meta(); m.snap = {}; m.seq = {}; restoredFor = null; return run(); },   // forget what was synced and compare everything again
      configured: cfgOk, status: function () { return st; }, run: run, join: join,
      account: function () { return rpc("et2_me", {}); },
      setProfile: function (name, phone) { return rpc("et2_set_profile", { p_name: name, p_phone: phone || null }); },
      setName: function (n) { return rpc("et2_set_profile", { p_name: n }); },
      kick: function () { if (!isActive()) return; clearTimeout(kt); kt = setTimeout(run, 300); },
      enable: function (g) { if (!CODE_RE.test(g.code)) g.code = env.store.code(); g.sync = true; env.store.save(); },
      forget: function (code) { var m = meta(); delete m.snap[code]; delete m.seq[code]; if (authed()) rpc("et2_leave", { p_code: code }).then(null, function () { }); },
      reset: function () { restoredFor = null; clearTimeout(kt); setStatus("off"); },
      start: function () {
        setInterval(function () { if (!document.hidden && navigator.onLine !== false) run(); }, 6000);
        document.addEventListener("visibilitychange", function () { if (!document.hidden) run(); });
        root.addEventListener("online", run); run();
      }
    };
  }
  var api = { create: create, canon: canon };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    var badge = function (s) {
      var el = document.getElementById("sy"); if (!el) return;
      var t = { syncing: "☁ …", ok: "☁ ✓", offline: "☁ offline", error: "☁ ⚠" }[s.state] || "";
      el.textContent = t; el.className = "sy" + (s.state === "error" || s.state === "offline" ? " err" : ""); el.title = s.msg || (s.last ? "Last synced " + new Date(s.last).toLocaleTimeString() : "");
    };
    root.Sync = create({ store: root.Store, auth: root.Auth, cfg: root.ET_CONFIG, fetch: function (u, o) { return root.fetch(u, o); }, onChange: function () { if (root.App) root.App.refresh(); }, onStatus: badge });
  }
})(this);
