/* LocalStorage persistence. All data stays in this browser. */
(function (w) {
  var KEY = "expense-tracker:v1";
  var empty = function () { return { expenses: [], groups: [], gexp: [], sets: [], mode: "individual", profile: null, sync: { snap: {}, seq: {} } }; };
  var db = empty();
  function load() {
    try { var r = localStorage.getItem(KEY); if (r) db = Object.assign(empty(), JSON.parse(r)); } catch (e) { db = empty(); }
    return db;
  }
  function save(quiet) {
    var ok = false;
    try { localStorage.setItem(KEY, JSON.stringify(db)); ok = true; } catch (e) { }
    if (ok && !quiet && w.Sync) w.Sync.kick();   // push changes to other devices
    return ok;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function code() {
    var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", c;
    do { c = ""; for (var i = 0; i < 8; i++) c += a[Math.floor(Math.random() * a.length)]; }
    while (db.groups.some(function (g) { return g.code === c; }));
    return c;
  }
  w.Store = {
    get db() { return db; }, load: load, save: save, uid: uid, code: code,
    reset: function () { db = empty(); save(true); },   // wipe everything (used when logging out)
    clear: function () { var p = db.profile; db = empty(); db.profile = p; save(); },   // keep the profile (name, phone)
    exportJSON: function () { return JSON.stringify(db, null, 1); },
    importJSON: function (t) {
      var d = JSON.parse(t);
      if (!d || !Array.isArray(d.expenses) || !Array.isArray(d.groups) || !Array.isArray(d.gexp) || !Array.isArray(d.sets)) throw new Error("This is not a valid backup file.");
      var p = db.profile, ac = db.account; db = Object.assign(empty(), d); if (!db.profile) db.profile = p; db.account = ac; save();
    }
  };
})(window);
