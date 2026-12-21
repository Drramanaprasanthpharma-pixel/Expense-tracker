/* Dashboard, reports and settings. */
(function () {
  var A = App, esc = A.esc, inr = A.inr, fdate = A.fdate, S = A.S, P = Settle;
  var sum = function (l, f) { return l.filter(f || function () { return true; }).reduce(function (s, x) { return s + x.amount; }, 0); };
  var months = function (n) { var o = [], d = new Date(); d.setDate(1); for (var i = 0; i < n; i++) { o.unshift(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); d.setMonth(d.getMonth() - 1); } return o; };

  A.page("dash", function () {
    var db = Store.db, td = A.today(), mo = td.slice(0, 7), isInc = function (x) { return x.type === "income"; };
    var ind = db.expenses.filter(function (x) { return !isInc(x); }), inc = db.expenses.filter(isInc), ge = db.gexp, cat = {};
    var inMo = function (x) { return x.date.indexOf(mo) === 0; }, isT = function (x) { return x.date === td; };
    ind.concat(ge).filter(inMo).forEach(function (x) { cat[x.category] = (cat[x.category] || 0) + x.amount; });
    var mExp = sum(ind, inMo), mInc = sum(inc, inMo);
    var recent = db.expenses.map(function (x) { return { t: x.title, d: x.date, a: x.amount, i: isInc(x), s: x.category + (isInc(x) ? " · income" : " · personal") }; }).concat(ge.map(function (x) {
      var g = db.groups.find(function (y) { return y.id === x.gid; }); return { t: x.title, d: x.date, a: x.amount, s: x.category + " · " + (g ? g.name : "group") };
    })).sort(function (a, b) { return a.d < b.d ? 1 : -1; }).slice(0, 6);
    A.view('<div class="grid3"><div class="card"><span class="mu">Today’s expenses</span><b>' + inr(sum(ind, isT)) + '</b></div>' +
      '<div class="card"><span class="mu">Month expenses</span><b class="neg">' + inr(mExp) + '</b></div>' +
      '<div class="card"><span class="mu">Total expenses</span><b>' + inr(sum(ind) + sum(ge)) + '</b></div><div class="card"><span class="mu">Group</span><b>' + inr(sum(ge)) + '</b></div>' +
      '<div class="card"><span class="mu">Transactions</span><b>' + (db.expenses.length + ge.length + db.sets.length) + '</b></div></div>' +
      '<div class="row" style="margin-bottom:12px"><button class="btn" data-act="qind">+ Transaction</button><button class="ghost" data-act="qgrp">+ Group expense</button><button class="ghost" data-act="qnew">+ Group</button></div>' +
      '<div class="card"><p class="mu">This month by category</p>' + Charts.donut(Object.keys(cat).map(function (k) { return { label: k, value: cat[k] }; })) + '</div>' +
      '<div class="card"><p class="mu">Last 6 months (expenses)</p>' + Charts.bars(months(6).map(function (m) { var f = function (x) { return x.date.indexOf(m) === 0; }; return { label: m, value: sum(ind, f) + sum(ge, f) }; })) + '</div>' +
      "<h3>Recent transactions</h3>" + (recent.length ? recent.map(function (r) { return '<div class="card tx"><div><b>' + esc(r.t) + '</b><p class="mu">' + fdate(r.d) + " · " + esc(r.s) + '</p></div><div class="amt' + (r.i ? " pos" : "") + '">' + (r.i ? "+" : "") + inr(r.a) + "</div></div>"; }).join("") : '<div class="empty">No transactions yet. Add your first one above.</div>'));
  });
  A.act("qind", function () { Ind.form(); });
  A.act("qgrp", function () {
    Store.db.mode = "group"; var g = Grp.active();
    if (!g) { A.render(); return A.toast("Create or join a group first.", true); }
    S.page = "gexp"; A.render(); Grp.gform(g);
  });
  A.act("qnew", function () { Store.db.mode = "group"; S.page = "groups"; A.render(); A.$('[data-act="gnew"]').click(); });

  A.page("rep", function () {
    var db = Store.db, m = S.gm, cat = {}, mi = db.expenses.filter(function (x) { return x.date.indexOf(m) === 0 && x.type !== "income"; }), mInc = sum(db.expenses, function (x) { return x.date.indexOf(m) === 0 && x.type === "income"; });
    mi.forEach(function (x) { cat[x.category] = (cat[x.category] || 0) + x.amount; });
    var html = '<div class="row" style="margin-bottom:12px"><button class="btn" data-act="wa" data-to="me">WhatsApp to my number</button><button class="ghost" data-act="wa">Share on WhatsApp</button></div><label>Month<input type="month" value="' + m + '" data-in="gm" aria-label="Month"></label><div class="card"><h3>Individual · ' + m + '</h3><p>Expenses <b>' + inr(sum(mi)) + '</b> · Income <b class="pos">' + inr(mInc) + '</b> · Balance <b>' + inr(mInc - sum(mi)) + "</b></p>" + Charts.donut(Object.keys(cat).map(function (k) { return { label: k, value: cat[k] }; })) + "</div>";
    html += db.groups.length ? db.groups.map(function (g) {
      var ids = g.members.map(function (x) { return x.id; }), mx = db.gexp.filter(function (e) { return e.gid === g.id && e.date.indexOf(m) === 0; });
      var mo = P.balances(ids, mx, []), tot = P.balances(ids, db.gexp.filter(function (e) { return e.gid === g.id; }), db.sets.filter(function (s) { return s.gid === g.id; }), m), sug = P.suggest(tot);
      var nm = function (id) { var x = g.members.find(function (y) { return y.id === id; }); return x ? x.name : "Removed member"; };
      return '<div class="card"><h3>' + esc(g.name) + " · " + m + '</h3><p>Total <b>' + inr(sum(mx)) + '</b> · ' + mx.length + ' expense(s)</p><table><tr><th>Member</th><th>Paid</th><th>Share</th><th>Balance</th></tr>' +
        Object.keys(tot).map(function (id) { var b = tot[id].balance; return "<tr><td>" + esc(nm(id)) + "</td><td>" + inr(mo[id].paid / 100) + "</td><td>" + inr(mo[id].share / 100) + '</td><td class="' + (b > 0 ? "pos" : b < 0 ? "neg" : "set") + '">' + (b > 0 ? "+" : b < 0 ? "−" : "") + inr(Math.abs(b) / 100) + "</td></tr>"; }).join("") +
        "</table><p class=\"mu\" style=\"margin-top:8px\">Settlement: " + (sug.length ? sug.map(function (s) { return esc(nm(s.from)) + " pays " + esc(nm(s.to)) + " " + inr(s.amountP / 100); }).join("; ") : "everyone is settled") + "</p></div>";
    }).join("") : '<div class="empty">No groups yet.</div>';
    A.view(html);
  });

  // ---------- WhatsApp report: opens WhatsApp with the report typed out; the person taps Send ----------
  function reportText(m) {
    var db = Store.db, bold = function (t) { return "*" + t + "*"; }, L = [];
    var label = new Date(m + "-01T00:00:00").toLocaleString("en-IN", { month: "long", year: "numeric" });
    L.push(bold("Expense report · " + label)); if (db.profile) L.push(db.profile.name);
    var mi = db.expenses.filter(function (x) { return x.date.indexOf(m) === 0 && x.type !== "income"; }), mInc = sum(db.expenses, function (x) { return x.date.indexOf(m) === 0 && x.type === "income"; });
    if (mi.length || mInc) {
      var cat = {}; mi.forEach(function (x) { cat[x.category] = (cat[x.category] || 0) + x.amount; });
      L.push("", bold("Personal"), "Expenses: " + inr(sum(mi)) + " | Income: " + inr(mInc) + " | Balance: " + inr(mInc - sum(mi)));
      Object.keys(cat).sort(function (a, b) { return cat[b] - cat[a]; }).slice(0, 5).forEach(function (k) { L.push("• " + k + ": " + inr(cat[k])); });
    }
    db.groups.forEach(function (g) {
      var ids = g.members.map(function (x) { return x.id; }), mx = db.gexp.filter(function (e) { return e.gid === g.id && e.date.indexOf(m) === 0; });
      var mo = P.balances(ids, mx, []), tot = P.balances(ids, db.gexp.filter(function (e) { return e.gid === g.id; }), db.sets.filter(function (s) { return s.gid === g.id; }), m), sug = P.suggest(tot);
      var nm = function (id) { var x = g.members.find(function (y) { return y.id === id; }); return x ? x.name : "Removed member"; };
      L.push("", bold("Group: " + g.name), "Total: " + inr(sum(mx)) + " (" + mx.length + " expense" + (mx.length === 1 ? "" : "s") + ")");
      Object.keys(tot).forEach(function (id) { var b = tot[id].balance; L.push("• " + nm(id) + ": paid " + inr(mo[id].paid / 100) + ", share " + inr(mo[id].share / 100) + " → " + (b > 0 ? "gets " + inr(b / 100) : b < 0 ? "owes " + inr(-b / 100) : "settled")); });
      L.push(sug.length ? "Settle: " + sug.map(function (s) { return nm(s.from) + " pays " + nm(s.to) + " " + inr(s.amountP / 100); }).join("; ") : "Everyone is settled ✅");
    });
    if (L.length <= 2) L.push("", "No transactions this month.");
    return L.join("\n");
  }
  A.act("wa", function (el) {
    var p = Store.db.profile, to = el.dataset.to === "me" && p ? p.phone.replace(/\D/g, "") : "";
    var win = window.open("https://wa.me/" + to + "?text=" + encodeURIComponent(reportText(S.gm)), "_blank", "noopener");
    if (!win) A.toast("Allow pop-ups to open WhatsApp.", true);
  });

  A.page("set", function () {
    var ss = Sync.status(), on = Sync.configured();
    A.view('<h3>Settings</h3><div class="note">Data is saved in this browser (LocalStorage). ' + (on ? 'Groups with sync turned on are also stored in the cloud and shared by invite code; individual income and expenses stay on this device.' : 'Cloud sync is off. Add your Supabase URL and key in js/config.js to share groups across devices.') + ' Export backups regularly.</div>' +
      '<div class="card"><p>Your profile</p><p style="margin:6px 0 10px"><b>' + esc(Store.db.profile.name) + '</b><br><span class="mu">' + esc(A.fphone(Store.db.profile.phone)) + '</span></p><button class="ghost full" style="width:100%" data-act="pedit">Edit profile</button></div>' +
      (on ? '<div class="card"><p>Cloud sync</p><p class="mu" style="margin:6px 0 10px">' + (ss.state === "error" ? "Problem: " + esc(ss.msg) : ss.state === "offline" ? "Offline. Changes will sync when you are back online." : ss.last ? "Last synced " + new Date(ss.last).toLocaleTimeString() : "Not synced yet") + '</p><button class="btn full" data-act="ssync">Sync now</button></div>' : '') +
      '<div class="card"><p>Backup</p><br><div class="row"><button class="btn" data-act="sexp">Export backup</button><button class="ghost" data-act="simp">Import backup</button></div><input type="file" id="fimp" accept="application/json" hidden></div>' +
      '<div class="card"><p>Danger zone</p><br><button class="btn red full" data-act="sclr">Clear all data</button></div>');
    var f = A.$("#fimp"); if (f) f.onchange = function () {
      var r = new FileReader(); r.onload = function () { try { Store.importJSON(r.result); A.commit("Backup imported"); } catch (e) { A.toast(e.message || "Import failed", true); } }; r.readAsText(f.files[0]);
    };
  });
  A.act("ssync", function () { A.toast("Syncing…"); Sync.run().then(function () { var s = Sync.status(); A.toast(s.state === "ok" ? "Up to date" : s.msg || "Sync failed", s.state !== "ok"); A.refresh(); }); });
  A.act("sexp", function () {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([Store.exportJSON()], { type: "application/json" })); a.download = "expense-tracker-backup-" + A.today() + ".json"; document.body.appendChild(a); a.click(); a.remove(); A.toast("Backup downloaded");
  });
  A.act("simp", function () { A.$("#fimp").click(); });
  A.act("sclr", function () { A.confirmBox("Delete ALL expenses, groups, members and settlements from this browser? This cannot be undone.", function () { Store.clear(); A.S.gid = null; A.commit("All data cleared"); }, "Clear everything"); });
})();
