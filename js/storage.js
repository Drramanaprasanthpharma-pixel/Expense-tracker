/* LocalStorage persistence. All data stays in this browser. */
(function (w) {
  var KEY = "expense-tracker:v1";
  var empty = function () { return { expenses: [], groups: [], gexp: [], sets: [], mode: "individual" }; };
  var db = empty();
  function load() {
    try { var r = localStorage.getItem(KEY); if (r) db = Object.assign(empty(), JSON.parse(r)); } catch (e) { db = empty(); }
    return db;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; } }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function code() {
    var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", c;
    do { c = ""; for (var i = 0; i < 6; i++) c += a[Math.floor(Math.random() * a.length)]; }
    while (db.groups.some(function (g) { return g.code === c; }));
    return c;
  }
  w.Store = {
    get db() { return db; }, load: load, save: save, uid: uid, code: code,
    clear: function () { db = empty(); save(); },
    exportJSON: function () { return JSON.stringify(db, null, 1); },
    importJSON: function (t) {
      var d = JSON.parse(t);
      if (!d || !Array.isArray(d.expenses) || !Array.isArray(d.groups) || !Array.isArray(d.gexp) || !Array.isArray(d.sets)) throw new Error("This is not a valid backup file.");
      db = Object.assign(empty(), d); save();
    }
  };
})(window);
