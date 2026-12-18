/* Multi-device group sync through Supabase RPC (plain fetch, no library). Local-first: LocalStorage stays the
   source of truth. Each synced group is diffed against a snapshot, changed records are pushed, then everything
   newer on the server is pulled. The invite code is the key of a group. Works in the browser and in Node tests. */
(function (root) {
  var CODE_RE = /^[A-Z2-9]{8}$/;
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }
  var groupData = function (g) { return { id: g.id, name: g.name, desc: g.desc || "", members: g.members }; };
  var split = function (k) { var i = k.indexOf(":"); return [k.slice(0, i), k.slice(i + 1)]; };

  function create(env) {
    var st = { state: "off", last: 0, msg: "" }, busy = false, again = false, kt = null;
    var cfgOk = function () { var c = env.cfg; return !!(c && c.url && c.key); };
    function meta() { var d = env.store.db; if (!d.sync) d.sync = {}; d.sync.snap = d.sync.snap || {}; d.sync.seq = d.sync.seq || {}; return d.sync; }
    function setStatus(s, msg) { st.state = s; st.msg = msg || ""; if (s === "ok") st.last = Date.now(); if (env.onStatus) env.onStatus(st); }
    function isActive() { return cfgOk() && (env.store.db.groups.some(function (g) { return g.sync; }) || Object.keys(meta().snap).length > 0); }

    function rpc(fn, body) {
      var h = { "Content-Type": "application/json", apikey: env.cfg.key };
      if (/^eyJ/.test(env.cfg.key)) h.Authorization = "Bearer " + env.cfg.key;
      return env.fetch(env.cfg.url.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, { method: "POST", headers: h, body: JSON.stringify(body) }).then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
          if (!r.ok) { var e = new Error((j && j.message) || "HTTP " + r.status); e.status = r.status; throw e; }
          return j;
        });
      }, function (e) { var n = new Error("No connection"); n.net = true; throw n; });
    }

    function localRows(g) {
      var d = env.store.db, o = { "group:group": { kind: "group", id: "group", data: groupData(g) } };
      d.gexp.forEach(function (x) { if (x.gid === g.id) o["gexp:" + x.id] = { kind: "gexp", id: x.id, data: x }; });
      d.sets.forEach(function (x) { if (x.gid === g.id) o["set:" + x.id] = { kind: "set", id: x.id, data: x }; });
      return o;
    }
    function sendChunks(c, out, keys, snap) {
      var p = Promise.resolve();
      for (let i = 0; i < out.length; i += 100) (function (a) {
        p = p.then(function () {
          return rpc("et_push", { p_code: c, p_rows: out.slice(a, a + 100) }).then(function () {
            keys.slice(a, a + 100).forEach(function (kh) { if (kh[1] === null) delete snap[kh[0]]; else snap[kh[0]] = kh[1]; });
          });
        });
      })(i);
      return p;
    }
    function push(g) {
      var m = meta(), c = g.code, snap = m.snap[c], rows = localRows(g), out = [], keys = [];
      Object.keys(rows).forEach(function (k) { var h = canon(rows[k].data); if (snap[k] !== h) { out.push({ kind: rows[k].kind, id: rows[k].id, data: rows[k].data, del: false }); keys.push([k, h]); } });
      Object.keys(snap).forEach(function (k) { if (!rows[k]) { var s = split(k); out.push({ kind: s[0], id: s[1], data: null, del: true }); keys.push([k, null]); } });
      return sendChunks(c, out, keys, snap);
    }
    function pushDeleted(c) {
      var m = meta(), snap = m.snap[c] || {}, out = [], keys = [];
      Object.keys(snap).forEach(function (k) { var s = split(k); out.push({ kind: s[0], id: s[1], data: null, del: true }); keys.push([k, null]); });
      return sendChunks(c, out, keys, snap).then(null, function (e) { if (e.message !== "no_group") throw e; }).then(function () { delete m.snap[c]; delete m.seq[c]; });
    }

    function applyRow(c, r) {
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
      var prop = r.kind === "gexp" ? "gexp" : "sets", list = d[prop], i = list.findIndex(function (x) { return x.id === r.id; });
      if (r.del) { delete snap[key]; if (i < 0) return false; list.splice(i, 1); return true; }
      var hh = canon(r.data);
      if (snap[key] === hh && i >= 0) return false;
      if (i >= 0) list[i] = r.data; else list.unshift(r.data);
      snap[key] = hh; return true;
    }
    function pull(c) {
      var m = meta(), since = m.seq[c] || 0;
      return rpc("et_pull", { p_code: c, p_since: since }).then(function (rows) {
        rows = rows || [];
        rows.sort(function (a, b) { return (a.kind === "group" ? 0 : 1) - (b.kind === "group" ? 0 : 1) || a.seq - b.seq; });
        var changed = false;
        rows.forEach(function (r) { if (applyRow(c, r)) changed = true; if (r.seq > since) since = r.seq; });
        m.seq[c] = since;
        if (!env.store.db.groups.some(function (g) { return g.code === c; })) { delete m.snap[c]; delete m.seq[c]; return changed; }
        return rows.length >= 1000 ? pull(c).then(function (x) { return x || changed; }) : changed;
      });
    }
    function syncCode(c) {
      var m = meta(), g = env.store.db.groups.find(function (x) { return x.code === c && x.sync; }), first = Promise.resolve();
      if (!g) return pushDeleted(c).then(function () { return false; });
      if (!m.snap[c] || m.snap[c]["group:group"] === undefined) {
        first = rpc("et_create", { p_code: c, p_data: groupData(g) }).then(function () {
          m.snap[c] = m.snap[c] || {}; m.snap[c]["group:group"] = canon(groupData(g)); m.seq[c] = 0;
        }, function (e) { if (e.message !== "code_taken") throw e; m.snap[c] = {}; m.seq[c] = 0; }); // already on the server (e.g. restored backup): merge
      }
      return first.then(function () { return push(g); }).then(function () { return pull(c); });
    }

    function run() {
      if (!isActive()) { setStatus("off"); return Promise.resolve(false); }
      if (busy) { again = true; return Promise.resolve(false); }
      busy = true; setStatus("syncing");
      var m = meta(), codes = {}, changed = false, err = null;
      env.store.db.groups.forEach(function (g) { if (g.sync) codes[g.code] = 1; });
      Object.keys(m.snap).forEach(function (c) { codes[c] = 1; });
      return Object.keys(codes).reduce(function (p, c) {
        return p.then(function () { return syncCode(c).then(function (ch) { if (ch) changed = true; }, function (e) { err = e; }); });
      }, Promise.resolve()).then(function () {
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
      return pull(code).then(function () {
        var g = d.groups.find(function (x) { return x.code === code; });
        if (!g) { undo(); throw new Error("No group found with this code."); }
        env.store.save(true); return g;
      }, function (e) { undo(); throw (e.message === "no_group" ? new Error("No group found with this code.") : e); });
    }
    return {
      configured: cfgOk, status: function () { return st; }, run: run, join: join,
      kick: function () { if (!isActive()) return; clearTimeout(kt); kt = setTimeout(run, 300); },
      enable: function (g) { if (!CODE_RE.test(g.code)) g.code = env.store.code(); g.sync = true; env.store.save(); },
      forget: function (code) { var m = meta(); delete m.snap[code]; delete m.seq[code]; },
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
    root.Sync = create({ store: root.Store, cfg: root.ET_CONFIG, fetch: function (u, o) { return root.fetch(u, o); }, onChange: function () { if (root.App) root.App.refresh(); }, onStatus: badge });
  }
})(this);
