/* Group mode: groups, members, invite codes (local only), group expenses, balances, settlements. */
(function (w) {
  var A = App, esc = A.esc, inr = A.inr, fdate = A.fdate, S = A.S, P = Settle;
  var GC = ["Food", "Groceries", "Rent", "Electricity", "Water", "Travel", "Other"];
  var NOTE_ON = '<div class="note">Synced groups update on every device that has the invite code. Share the code to invite someone.</div>';
  var NOTE_OFF = '<div class="note">Cloud sync is not set up, so groups stay in this browser. Add your Supabase URL and key in js/config.js to enable sync across devices (see README).</div>';
  var note = function () { return Sync.configured() ? NOTE_ON : NOTE_OFF; };
  var opts = function (l, sel) { return l.map(function (x) { return "<option" + (x === sel ? " selected" : "") + ">" + esc(x) + "</option>"; }).join(""); };
  function active() { var g = Store.db.groups.find(function (x) { return x.id === S.gid; }) || Store.db.groups[0]; S.gid = g ? g.id : null; return g; }
  var nm = function (g, id) { var m = g.members.find(function (x) { return x.id === id; }); return m ? m.name : "Removed member"; };
  var gx = function (g) { return Store.db.gexp.filter(function (x) { return x.gid === g.id; }); };
  var gs = function (g) { return Store.db.sets.filter(function (x) { return x.gid === g.id; }); };
  var ids = function (g) { return g.members.map(function (m) { return m.id; }); };
  var dupe = function (g, name, skip) { return g.members.some(function (m) { return m.id !== skip && m.name.toLowerCase() === name.toLowerCase(); }); };
  function picker() {
    var gs0 = Store.db.groups, g = active();
    return '<select data-in="gsel" aria-label="Group">' + gs0.map(function (x) { return '<option value="' + x.id + '"' + (g && x.id === g.id ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select>";
  }
  function noGroup(txt) { A.view('<div class="empty">' + txt + '</div><button class="btn full" data-act="gnew">Create a group</button><button class="ghost" style="width:100%" data-act="gjoin">Join with a code</button>'); }

  // ---------- groups page ----------
  A.page("groups", function () {
    var G = Store.db.groups;
    A.view(note() + '<div class="row" style="margin-bottom:12px"><button class="btn" data-act="gnew">+ Create group</button><button class="ghost" data-act="gjoin">Join with code</button></div>' +
      (G.length ? G.map(function (g) {
        return '<div class="card"><div class="tx"><div><b>' + esc(g.name) + "</b>" + (g.desc ? '<p class="mu">' + esc(g.desc) + "</p>" : "") + '</div><button class="ic" data-act="gdel" data-id="' + g.id + '" aria-label="Delete group' + (g.sync ? ' for everyone' : '') + '">🗑</button></div>' +
          '<p class="mu">Invite code <span class="code">' + g.code + '</span> <button class="ic" data-act="gcopy" data-code="' + g.code + '" aria-label="Copy code">📋</button>' + (g.sync ? ' <span class="pos">☁ synced</span>' : ' <span class="mu">· this device only</span>') + '</p><div class="chips">' +
          g.members.map(function (m) { return '<span class="chip">' + esc(m.name) + '<button class="ic" data-act="medit" data-g="' + g.id + '" data-id="' + m.id + '" aria-label="Rename">✏️</button><button class="ic" data-act="mdel" data-g="' + g.id + '" data-id="' + m.id + '" aria-label="Remove">✕</button></span>'; }).join("") +
          '</div><div class="row"><button class="ghost" data-act="madd" data-g="' + g.id + '">+ Add member</button>' +
          (g.sync ? '<button class="ghost" data-act="gleave" data-id="' + g.id + '">Leave group</button>' : Sync.configured() ? '<button class="ghost" data-act="gsync" data-id="' + g.id + '">☁ Enable sync</button>' : "") + '</div></div>';
      }).join("") : '<div class="empty">No groups yet. Create one, or join with an invite code.</div>'));
  });
  function parseNames(t) { return t.split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean); }
  A.act("gnew", function () {
    A.modal("Create group", '<label>Group name<input name="name" maxlength="60" placeholder="e.g. Room 101"></label><label>Description (optional)<input name="desc" maxlength="120"></label><label>Members (comma separated)<textarea name="mem" rows="2" placeholder="Arun, Kumar, Vijay, Suresh">' + esc(Store.db.profile ? Store.db.profile.name + ", " : "") + '</textarea></label>' + (Sync.configured() ? '<label class="chk"><input type="checkbox" name="sync" checked> Sync across devices with an invite code</label>' : ''), function (fd) {
      var name = fd.get("name").trim(), names = parseNames(fd.get("mem"));
      if (!name) return "Group name is required.";
      if (!names.length) return "Add at least one member.";
      var seen = {}; for (var i = 0; i < names.length; i++) { var k = names[i].toLowerCase(); if (seen[k]) return "Duplicate member: " + names[i]; seen[k] = 1; }
      var g = { id: Store.uid(), name: name, desc: fd.get("desc").trim(), code: Store.code(), members: names.map(function (n) { return { id: Store.uid(), name: n }; }) };
      g.sync = Sync.configured() && fd.get("sync") !== null;
      Store.db.groups.push(g); S.gid = g.id; A.commit(g.sync ? "Group created. Share code " + g.code + " to invite others" : "Group created");
    });
  });
  A.act("gjoin", function () {
    var busy = false;
    A.modal("Join a group", note() + '<label>Invite code<input name="code" maxlength="10" style="text-transform:uppercase" autocapitalize="characters" autocomplete="off"></label><label>Your name in this group (leave blank to skip)<input name="who" maxlength="40" value="' + esc(Store.db.profile ? Store.db.profile.name : "") + '"></label>', function (fd) {
      var code = fd.get("code").trim().toUpperCase(), who = fd.get("who").trim();
      if (!code) return "Enter the invite code.";
      if (!Sync.configured()) return "Sync is not set up, so only groups made in this browser can be joined. See js/config.js.";
      if (busy) return "Joining…";
      busy = true;
      var fail = function (m) { busy = false; var x = A.$("#merr"); if (x) { x.textContent = m; x.hidden = false; } };
      Sync.join(code).then(function (g) {
        if (who && !g.members.some(function (m) { return m.name.toLowerCase() === who.toLowerCase(); })) g.members.push({ id: Store.uid(), name: who });
        S.gid = g.id; A.close(); A.commit("Joined " + g.name);
      }, function (e) { fail(e.net ? "No connection. Check your internet and try again." : e.message || "Could not join."); });
      return "Joining…";
    }, "Join");
  });
  A.act("gsync", function (el) {
    var g = Store.db.groups.find(function (x) { return x.id === el.dataset.id; });
    A.confirmBox("Upload “" + g.name + "” and share it with an invite code? Anyone with the code can view and edit it.", function () { Sync.enable(g); A.commit("Sync on. Code: " + g.code); }, "Enable sync");
  });
  A.act("gleave", function (el) {
    var g = Store.db.groups.find(function (x) { return x.id === el.dataset.id; });
    A.confirmBox("Remove “" + g.name + "” from this device only? It stays for everyone else, and you can rejoin with the code.", function () {
      var d = Store.db; Sync.forget(g.code);
      d.groups = d.groups.filter(function (x) { return x !== g; }); d.gexp = d.gexp.filter(function (x) { return x.gid !== g.id; }); d.sets = d.sets.filter(function (x) { return x.gid !== g.id; }); A.commit("Left group");
    }, "Leave");
  });
  A.act("gcopy", function (el) { try { navigator.clipboard.writeText(el.dataset.code); A.toast("Code copied"); } catch (e) { A.toast("Code: " + el.dataset.code); } });
  A.act("gdel", function (el) {
    A.confirmBox(Store.db.groups.some(function (g) { return g.id === el.dataset.id && g.sync; }) ? "Delete this group, its expenses and settlements for EVERYONE who has the code? To remove it only from this device, use Leave group." : "Delete this group with all its expenses and settlements?", function () {
      var id = el.dataset.id, d = Store.db; d.groups = d.groups.filter(function (g) { return g.id !== id; });
      d.gexp = d.gexp.filter(function (x) { return x.gid !== id; }); d.sets = d.sets.filter(function (x) { return x.gid !== id; }); A.commit("Group deleted");
    });
  });
  function memberForm(g, m) {
    A.modal(m ? "Rename member" : "Add member", '<label>Name<input name="n" maxlength="40" value="' + esc(m ? m.name : "") + '"></label>', function (fd) {
      var n = fd.get("n").trim();
      if (!n) return "Name is required.";
      if (dupe(g, n, m && m.id)) return "This name is already used in the group.";
      if (m) m.name = n; else g.members.push({ id: Store.uid(), name: n });
      A.commit(m ? "Member renamed" : "Member added");
    });
  }
  var grp = function (el) { return Store.db.groups.find(function (g) { return g.id === el.dataset.g; }); };
  A.act("madd", function (el) { memberForm(grp(el)); });
  A.act("medit", function (el) { var g = grp(el); memberForm(g, g.members.find(function (m) { return m.id === el.dataset.id; })); });
  A.act("mdel", function (el) {
    var g = grp(el), id = el.dataset.id;
    var used = gx(g).some(function (e) { return e.paidBy === id || id in e.split; }) || gs(g).some(function (s) { return s.from === id || s.to === id; });
    if (used) return A.toast("This member has transactions. Delete or settle them first.", true);
    A.confirmBox("Remove " + nm(g, id) + " from the group?", function () { g.members = g.members.filter(function (m) { return m.id !== id; }); A.commit("Member removed"); }, "Remove");
  });
  A.act("gsel", function (el) { S.gid = el.value; A.render(); });
  A.act("gm", function (el) { if (el.value) { S.gm = el.value; A.render(); } });

  // ---------- group expenses ----------
  function gform(g, e) {
    e = e || { date: A.today(), category: "Groceries", paidBy: g.members[0].id, split: {}, type: "equal" };
    var who = e.id ? Object.keys(e.split) : ids(g);
    A.modal(e.id ? "Edit group expense" : "Add group expense",
      '<label>Title<input name="title" maxlength="80" value="' + esc(e.title || "") + '"></label><label>Amount (₹)<input name="amount" type="number" step="0.01" inputmode="decimal" value="' + (e.amount || "") + '"></label>' +
      '<div class="two"><label>Category<select name="category">' + opts(GC, e.category) + '</select></label><label>Date<input name="date" type="date" value="' + e.date + '"></label></div>' +
      '<label>Paid by<select name="paidBy">' + g.members.map(function (m) { return '<option value="' + m.id + '"' + (m.id === e.paidBy ? " selected" : "") + ">" + esc(m.name) + "</option>"; }).join("") + "</select></label>" +
      '<p class="mu">Shared between</p>' + g.members.map(function (m) { return '<label class="chk"><input type="checkbox" name="who" value="' + m.id + '"' + (who.indexOf(m.id) > -1 ? " checked" : "") + "> " + esc(m.name) + "</label>"; }).join("") +
      '<label>Split<select name="type" data-in="gtype"><option value="equal"' + (e.type === "equal" ? " selected" : "") + '>Equal split</option><option value="custom"' + (e.type === "custom" ? " selected" : "") + ">Custom amounts</option></select></label>" +
      '<div id="cust"' + (e.type === "custom" ? "" : " hidden") + ">" + g.members.map(function (m) { return '<label>' + esc(m.name) + ' share (₹)<input name="c_' + m.id + '" type="number" step="0.01" value="' + (e.split[m.id] != null && e.type === "custom" ? e.split[m.id] : "") + '"></label>'; }).join("") + "</div>" +
      '<label>Description (optional)<input name="desc" maxlength="200" value="' + esc(e.desc || "") + '"></label>',
      function (fd) {
        var title = fd.get("title").trim(), amount = Math.round(parseFloat(fd.get("amount")) * 100) / 100, type = fd.get("type"), picked = fd.getAll("who"), totalP = P.toP(amount), split = {};
        if (!title) return "Title is required.";
        if (!(amount > 0)) return "Amount must be greater than zero.";
        if (!fd.get("date")) return "Choose a date.";
        if (!picked.length) return "Select at least one person to share this expense.";
        if (type === "equal") { var sp = P.equalSplit(totalP, picked); picked.forEach(function (id) { split[id] = sp[id] / 100; }); }
        else {
          var sum = 0;
          for (var i = 0; i < picked.length; i++) { var v = parseFloat(fd.get("c_" + picked[i]) || "0"); if (isNaN(v) || v < 0) return "Custom amounts must be valid, non-negative numbers."; sum += P.toP(v); split[picked[i]] = P.toP(v) / 100; }
          if (sum !== totalP) return "Custom amounts add up to " + inr(sum / 100) + " but the expense is " + inr(totalP / 100) + ".";
        }
        var rec = { id: e.id || Store.uid(), gid: g.id, title: title, amount: amount, category: fd.get("category"), date: fd.get("date"), paidBy: fd.get("paidBy"), split: split, type: type, desc: fd.get("desc").trim() };
        var L = Store.db.gexp, i2 = L.findIndex(function (x) { return x.id === rec.id; });
        if (i2 >= 0) L[i2] = rec; else L.unshift(rec);
        A.commit(e.id ? "Expense updated" : "Expense added");
      });
  }
  A.act("gtype", function (el) { var c = A.$("#cust"); if (c) c.hidden = el.value !== "custom"; });
  A.act("gadd", function () { var g = active(); if (g) gform(g); });
  A.act("gedit", function (el) { var g = active(); gform(g, Store.db.gexp.find(function (x) { return x.id === el.dataset.id; })); });
  A.act("gxdel", function (el) { A.confirmBox("Delete this group expense?", function () { Store.db.gexp = Store.db.gexp.filter(function (x) { return x.id !== el.dataset.id; }); A.commit("Expense deleted"); }); });

  function memberCards(g, month) {
    var mx = gx(g).filter(function (e) { return e.date.indexOf(month) === 0; }), tot = P.balances(ids(g).concat([]), gx(g), gs(g), month), mo = P.balances(ids(g), mx, []);
    var allIds = Object.keys(tot);
    return '<div class="grid2">' + allIds.map(function (id) {
      var b = tot[id].balance, cls = b > 0 ? "pos" : b < 0 ? "neg" : "set";
      return '<div class="card"><p>' + esc(nm(g, id)) + '</p><b class="' + cls + '" style="font-size:18px">' + (b > 0 ? "Gets " + inr(b / 100) : b < 0 ? "Owes " + inr(-b / 100) : "Settled") + '</b><p class="mu">Paid ' + inr(mo[id].paid / 100) + " · Share " + inr(mo[id].share / 100) + "</p></div>";
    }).join("") + "</div>";
  }
  w.GroupView = { memberCards: memberCards };
  A.page("gexp", function () {
    var g = active(); if (!g) return noGroup("Create or join a group to track shared expenses.");
    var month = S.gm, mx = gx(g).filter(function (e) { return e.date.indexOf(month) === 0; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var total = mx.reduce(function (s, e) { return s + P.toP(e.amount); }, 0), cat = {}, pay = {};
    mx.forEach(function (e) { cat[e.category] = (cat[e.category] || 0) + e.amount; pay[e.paidBy] = (pay[e.paidBy] || 0) + e.amount; });
    A.view('<div class="row" style="margin-bottom:12px">' + picker() + '<input type="month" value="' + month + '" data-in="gm" aria-label="Month"></div>' +
      '<div class="card"><b>' + esc(g.name) + '</b> <span class="mu">· code </span><span class="code">' + g.code + '</span><div class="grid3" style="margin-top:10px"><div><span class="mu">Month total</span><b>' + inr(total / 100) + '</b></div><div><span class="mu">Members</span><b>' + g.members.length +
      '</b></div><div><span class="mu">Per person</span><b>' + inr(g.members.length ? total / 100 / g.members.length : 0) + "</b></div></div></div>" + memberCards(g, month) +
      '<div class="card"><p class="mu">Category split</p>' + Charts.donut(Object.keys(cat).map(function (k) { return { label: k, value: cat[k] }; })) + '</div><div class="card"><p class="mu">Paid by member</p>' +
      (mx.length ? Charts.bars(Object.keys(pay).map(function (k) { return { label: nm(g, k), value: pay[k] }; })) : '<div class="empty">No expenses this month.</div>') + "</div>" +
      '<button class="btn full" data-act="gadd">+ Add expense</button>' +
      (mx.length ? mx.map(function (e) {
        return '<div class="card tx"><div><b>' + esc(e.title) + '</b><p class="mu">' + fdate(e.date) + " · " + esc(e.category) + " · paid by " + esc(nm(g, e.paidBy)) + " · " + (e.type === "equal" ? "equal" : "custom") + " split of " + Object.keys(e.split).length + '</p></div><div class="amt">' + inr(e.amount) +
          '<button class="ic" data-act="gedit" data-id="' + e.id + '" aria-label="Edit">✏️</button><button class="ic" data-act="gxdel" data-id="' + e.id + '" aria-label="Delete">🗑</button></div></div>';
      }).join("") : '<div class="empty">Nothing recorded for this month yet.</div>'));
  });

  // ---------- settlements ----------
  function suggestions(g, month) {
    var b = P.balances(ids(g), gx(g), gs(g), month);
    return P.suggest(b);
  }
  w.GroupView.suggestions = suggestions;
  A.page("sett", function () {
    var g = active(); if (!g) return noGroup("Create or join a group to settle up.");
    var sug = suggestions(g, S.gm), hist = gs(g).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    A.view('<div class="row" style="margin-bottom:12px">' + picker() + '<input type="month" value="' + S.gm + '" data-in="gm" aria-label="Outstanding up to month"></div>' + memberCards(g, S.gm) +
      '<div class="card"><h3>Who pays whom</h3>' + (sug.length ? sug.map(function (s, i) {
        return '<div class="tx" style="margin-bottom:8px"><span>' + esc(nm(g, s.from)) + " → " + esc(nm(g, s.to)) + ": <b>" + inr(s.amountP / 100) + '</b></span><button class="ghost" data-act="spay" data-i="' + i + '">Mark paid</button></div>';
      }).join("") : '<p class="set">Everyone is settled up. 🎉</p>') + "</div><h3>Settlement history</h3>" +
      (hist.length ? hist.map(function (s) {
        return '<div class="card tx"><div><b>' + esc(nm(g, s.from)) + " paid " + esc(nm(g, s.to)) + '</b><p class="mu">' + fdate(s.date) + '</p></div><div class="amt set">' + inr(s.amount) + '<button class="ic" data-act="sdel" data-id="' + s.id + '" aria-label="Delete">🗑</button></div></div>';
      }).join("") : '<div class="empty">No settlements recorded yet.</div>'));
  });
  A.act("spay", function (el) {
    var g = active(), s = suggestions(g, S.gm)[+el.dataset.i]; if (!s) return;
    A.confirmBox(nm(g, s.from) + " paid " + nm(g, s.to) + " " + inr(s.amountP / 100) + "? This reduces balances and is not counted as a new expense.", function () {
      Store.db.sets.push({ id: Store.uid(), gid: g.id, from: s.from, to: s.to, amount: s.amountP / 100, date: A.today() }); A.commit("Settlement recorded");
    }, "Mark paid");
  });
  A.act("sdel", function (el) { A.confirmBox("Delete this settlement record?", function () { Store.db.sets = Store.db.sets.filter(function (x) { return x.id !== el.dataset.id; }); A.commit("Settlement deleted"); }); });
  w.Grp = { gform: gform, active: active };
})(window);
