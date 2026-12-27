/* Dashboard, reports and settings. */
(function () {
  var A = App, esc = A.esc, inr = A.inr, fdate = A.fdate, S = A.S, P = Settle;
  var sum = function (l, f) { return l.filter(f || function () { return true; }).reduce(function (s, x) { return s + x.amount; }, 0); };
  var months = function (n) { var o = [], d = new Date(); d.setDate(1); for (var i = 0; i < n; i++) { o.unshift(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); d.setMonth(d.getMonth() - 1); } return o; };

  var cardBtn = function (act, label, cls) { return '<button class="' + (cls || "btn") + '" data-act="' + act + '">' + label + "</button>"; };
  var meIn = function (g) {   // the member that matches the saved profile name (full name or first name)
    var p = Store.db.profile; if (!p) return null; var full = p.name.toLowerCase(), first = full.split(" ")[0];
    return g.members.find(function (m) { var n = m.name.toLowerCase(); return n === full || n === first; }) || null;
  };
  function personalHome(db, td, mo) {
    var isInc = function (x) { return x.type === "income"; }, ind = db.expenses.filter(function (x) { return !isInc(x); }), inc = db.expenses.filter(isInc);
    if (!db.expenses.length) return '<div class="card start"><div class="em">💸</div><h3>Track your first expense</h3><p class="mu">Add what you spend or earn. Your totals, charts and monthly report will show up here.</p>' + cardBtn("qind", "＋ Add expense or income") + '<p class="mu" style="margin:6px 0 0">Splitting costs with friends or flatmates? Tap <b>Groups</b> at the top.</p></div>';
    var inMo = function (x) { return x.date.indexOf(mo) === 0; }, cat = {};
    ind.filter(inMo).forEach(function (x) { cat[x.category] = (cat[x.category] || 0) + x.amount; });
    var mExp = sum(ind, inMo), mInc = sum(inc, inMo), mTx = db.expenses.filter(inMo).length;
    var six = months(6).map(function (m) { var f = function (x) { return x.date.indexOf(m) === 0; }; return { label: m, value: sum(ind, f) }; });
    var recent = db.expenses.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 5);
    return '<div class="card hero"><span class="mu">Spent this month</span><span class="big">' + inr(mExp) + '</span><div class="hero-row"><span class="mu">Income<b>' + inr(mInc) + '</b></span><span class="mu">Left<b>' + inr(mInc - mExp) + '</b></span></div></div>' +
      '<div class="grid2"><div class="card"><span class="mu">Today</span><b>' + inr(sum(ind, function (x) { return x.date === td; })) + '</b></div><div class="card"><span class="mu">Transactions this month</span><b>' + mTx + '</b></div></div>' +
      (Object.keys(cat).length ? '<div class="card"><p class="mu">Where your money went this month</p>' + Charts.donut(Object.keys(cat).map(function (k) { return { label: k, value: cat[k] }; })) + "</div>" : "") +
      (six.some(function (x) { return x.value > 0; }) ? '<div class="card"><p class="mu">Last 6 months</p>' + Charts.bars(six) + "</div>" : "") +
      '<div class="sec"><h3>Recent</h3><button data-act="go" data-page="ind">See all</button></div>' +
      recent.map(function (r) { var i = isInc(r); return '<div class="card tx"><div><b>' + esc(r.title) + '</b><p class="mu">' + fdate(r.date) + " · " + esc(r.category) + '</p></div><div class="amt' + (i ? " pos" : "") + '">' + (i ? "+" : "") + inr(r.amount) + "</div></div>"; }).join("");
  }
  function groupHome(db, mo) {
    if (!db.groups.length) return '<div class="card start"><div class="em">👥</div><h3>Split costs with friends</h3><p class="mu">Create a group for your flat, trip or team. Add expenses, see who owes whom, and settle up. Share the invite code so everyone sees the same data on their phone.</p>' + cardBtn("qnew", "＋ Create a group") + cardBtn("gjoin", "I have an invite code", "ghost") + "</div>";
    var owed = 0, owe = 0, matched = false;
    var cards = db.groups.map(function (g) {
      var ids = g.members.map(function (m) { return m.id; }), ex = db.gexp.filter(function (e) { return e.gid === g.id; }), st = db.sets.filter(function (e) { return e.gid === g.id; });
      var tot = P.balances(ids, ex, st), sug = P.suggest(tot), me = meIn(g);
      if (me && tot[me.id]) { matched = true; var b = tot[me.id].balance; if (b > 0) owed += b; else owe -= b; }
      var mt = sum(ex, function (e) { return e.date.indexOf(mo) === 0; });
      return '<div class="card gcard" tabindex="0" role="button" data-act="gopen" data-id="' + g.id + '"><div class="tx"><div><h3>' + esc(g.name) + '</h3><p class="mu">' + g.members.length + " members · " + inr(mt) + ' this month</p></div><div class="amt ' + (sug.length ? "set" : "pos") + '">' + (sug.length ? sug.length + " to settle" : "All settled ✅") + "</div></div></div>";
    }).join("");
    var mine = matched ? '<div class="card hero"><span class="mu">Your balance across groups</span><div class="hero-row" style="margin-top:8px"><span class="mu">You get<b>' + inr(owed / 100) + '</b></span><span class="mu">You owe<b>' + inr(owe / 100) + "</b></span></div></div>" : "";
    return mine + '<div class="sec"><h3>Your groups</h3><button data-act="qnew">＋ New group</button></div>' + cards + '<div class="row" style="margin-top:4px">' + cardBtn("gjoin", "Join with a code", "ghost") + '<button class="ghost" data-act="go" data-page="rep">Reports</button>' + "</div>";
  }
  A.page("dash", function () {
    var db = Store.db, td = A.today(), mo = td.slice(0, 7), p = db.profile, hr = new Date().getHours();
    var greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    var label = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
    A.view('<div class="hello"><h2>' + greet + (p ? ", " + esc(p.name.split(" ")[0]) : "") + ' 👋</h2><p class="mu">' + label + "</p></div>" + (db.mode === "group" ? groupHome(db, mo) : personalHome(db, td, mo)));
  });
  A.act("fab", function () {
    if (Store.db.mode !== "group") return Ind.form();
    var g = Grp.active();
    if (!g) { S.page = "groups"; A.render(); return A.toast("Create or join a group first.", true); }
    Grp.gform(g);
  });
  A.act("gopen", function (el) { S.gid = el.dataset.id; S.page = "sett"; A.render(); });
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

  // ---------- everything stored on THIS device (to compare phone vs computer) ----------
  A.page("data", function () {
    var db = Store.db, ss = Sync.status(), In = Auth.signedIn(), pend = Sync.configured() ? Sync.pending() : { personal: 0, groups: {} };
    var pendTotal = pend.personal + Object.keys(pend.groups).reduce(function (a, k) { return a + pend.groups[k]; }, 0);
    var row = function (k, v) { return '<div class="tx"><span class="mu">' + k + "</span><b>" + v + "</b></div>"; };
    var exp = db.expenses.filter(function (x) { return x.type !== "income"; }).length, inc = db.expenses.length - exp;
    var u = Auth.user();
    var html = '<div class="row" style="margin-bottom:10px"><button class="ghost" data-act="go" data-page="set">← Settings</button></div><h3>Data on this device</h3>' +
      '<div class="card"><p class="mu">Account</p>' + row("Logged in", In ? "Yes ✓" : "No") + (In ? row("Email", esc(u.email || "—")) + row("Phone", esc(A.fphone(db.profile ? db.profile.phone : ""))) + row("Account ID", esc(String(u.id).slice(0, 8)) + "…") : "") + row("Name", esc(db.profile ? db.profile.name : "—")) + (db.profile && db.profile.unsynced ? row("Profile on server", '<span class="neg">not saved yet</span>') : "") + "</div>" +
      '<div class="card"><p class="mu">Sync</p>' + row("Status", ss.state === "ok" ? "Up to date ✓" : ss.state === "syncing" ? "Syncing…" : ss.state === "off" ? "Off" : ss.state === "offline" ? "Offline" : "Problem") +
      (ss.msg ? row("Message", esc(ss.msg)) : "") + (ss.last ? row("Last synced", new Date(ss.last).toLocaleTimeString()) : "") + (Sync.configured() ? row("Waiting to upload", pendTotal ? '<span class="neg">' + pendTotal + " change(s)</span>" : "Nothing ✓") : row("Cloud", "Not set up")) +
      '<div class="row" style="margin-top:10px"><button class="btn" data-act="ssync">Sync now</button><button class="ghost" data-act="sre">Re-upload everything</button></div></div>' +
      '<div class="card"><p class="mu">Personal</p>' + row("Expenses", exp) + row("Income entries", inc) + "</div>" +
      '<div class="card"><p class="mu">Groups on this device (' + db.groups.length + ")</p>" + (db.groups.length ? db.groups.map(function (g) {
        var nx = db.gexp.filter(function (e) { return e.gid === g.id; }).length, ns = db.sets.filter(function (e) { return e.gid === g.id; }).length, pg = pend.groups[g.code];
        return '<div style="padding:8px 0;border-top:1px solid var(--bd,#2a3550)"><b>' + esc(g.name) + '</b> <span class="mu">code ' + esc(g.code) + "</span><br>" + (g.sync ? '<span class="pos">☁ synced</span>' : '<span class="neg">this device only (not uploaded)</span>') +
          ' <span class="mu">· ' + g.members.length + " members · " + nx + " expenses · " + ns + " settlements" + (pg ? " · " + pg + " waiting" : "") + "</span></div>";
      }).join("") : '<p class="mu">None</p>') + "</div>" +
      '<details class="card"><summary>All personal entries (' + db.expenses.length + ")</summary>" + (db.expenses.length ? db.expenses.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (x) {
        return '<div class="tx" style="padding:6px 0"><span>' + fdate(x.date) + " · " + esc(x.title) + ' <span class="mu">' + esc(x.category || "") + "</span></span><b>" + (x.type === "income" ? "+" : "") + inr(x.amount) + "</b></div>";
      }).join("") : '<p class="mu">None</p>') + "</details>" +
      '<div class="row" style="margin-top:6px"><button class="ghost" data-act="sexp">Download backup (JSON)</button></div>';
    A.view(html);
  });
  A.act("sre", function () {
    A.confirmBox("Compare everything on this device with your account again and upload what is missing? Nothing is deleted.", function () {
      A.toast("Re-uploading…"); Sync.resync().then(function () { var s = Sync.status(); A.toast(s.state === "ok" ? "Done. Everything is uploaded." : s.msg || "Sync failed", s.state !== "ok"); A.render(true); });
    }, "Re-upload");
  });
  A.page("set", function () {
    var ss = Sync.status(), on = Sync.configured(), In = Auth.signedIn();
    A.view('<h3>Settings</h3><div class="note">Data is saved in this browser (LocalStorage). ' + (on ? (In ? 'You are logged in. Your expenses and groups are saved to your account and follow you to any device you log in on.' : 'Groups with sync turned on are also stored in the cloud and shared by invite code; individual income and expenses stay on this device.') : 'Cloud sync is off. Add your Supabase URL and key in js/config.js to share groups across devices.') + ' Export backups regularly.</div>' +
      '<button class="ghost full" style="width:100%;margin-bottom:12px" data-act="go" data-page="data">🔍 Show data on this device</button><div class="card"><p>Your profile</p><p style="margin:6px 0 10px"><b>' + esc(Store.db.profile.name) + '</b><br><span class="mu">' + esc(A.fphone(Store.db.profile.phone)) + '</span>' + (In && Store.db.profile.email ? '<br><span class="mu">' + esc(Store.db.profile.email) + '</span> <span class="pos">✓ verified</span>' : '') + '</p><div class="row"><button class="ghost" data-act="pedit">Edit profile</button>' + (In ? '<button class="ghost" data-act="logout">Log out</button>' : '') + '</div></div>' +
      (on ? '<div class="card"><p>Cloud sync</p><p class="mu" style="margin:6px 0 10px">' + (ss.state === "error" ? "Problem: " + esc(ss.msg) : ss.state === "offline" ? "Offline. Changes will sync when you are back online." : ss.last ? "Last synced " + new Date(ss.last).toLocaleTimeString() : "Not synced yet") + '</p><button class="btn full" data-act="ssync">Sync now</button></div>' : '') +
      '<div class="card"><p>Backup</p><br><div class="row"><button class="btn" data-act="sexp">Export backup</button><button class="ghost" data-act="simp">Import backup</button></div><input type="file" id="fimp" accept="application/json" hidden></div>' +
      '<div class="card"><p>Danger zone</p><br><button class="btn red full" data-act="sclr">Clear all data</button></div>');
    var f = A.$("#fimp"); if (f) f.onchange = function () {
      var r = new FileReader(); r.onload = function () { try { Store.importJSON(r.result); A.commit("Backup imported"); } catch (e) { A.toast(e.message || "Import failed", true); } }; r.readAsText(f.files[0]);
    };
  });
  A.act("ssync", function () { A.toast("Syncing…"); Sync.run().then(function () { var s = Sync.status(); A.toast(s.state === "ok" ? "Up to date" : s.msg || "Sync failed", s.state !== "ok"); A.refresh(); }); });
  A.act("logout", function () {
    var go = function () { Auth.logout(); Store.reset(); Sync.reset(); A.S.page = "dash"; A.render(); };
    A.confirmBox("Log out? Your data stays in your account and comes back when you log in again. It is removed from this device, and groups that are not synced will be lost.", function () {
      A.toast("Saving your latest changes…");
      Sync.run().then(function () {
        if (Sync.status().state === "ok") return go();
        A.confirmBox("Your latest changes could not be uploaded (" + (Sync.status().msg || "offline") + "). Logging out now will lose them. Log out anyway?", go, "Log out anyway");
      });
    }, "Log out");
  });
  A.act("sexp", function () {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([Store.exportJSON()], { type: "application/json" })); a.download = "expense-tracker-backup-" + A.today() + ".json"; document.body.appendChild(a); a.click(); a.remove(); A.toast("Backup downloaded");
  });
  A.act("simp", function () { A.$("#fimp").click(); });
  A.act("sclr", function () { A.confirmBox("Delete ALL expenses, groups, members and settlements" + (Auth.signedIn() ? " from this device and your account" : " from this browser") + "? This cannot be undone.", function () { Store.clear(); A.S.gid = null; A.commit("All data cleared"); }, "Clear everything"); });
})();
