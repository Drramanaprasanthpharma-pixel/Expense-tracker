(function () {
  var sb = supabase.createClient(ET_CONFIG.url, ET_CONFIG.key);
  var me = null, D = null, recovering = false, authMode = "login", seq = 0;
  var $ = function (s) { return document.querySelector(s); };
  var view = $("#view");
  var CATS = ["Food", "Groceries", "Rent", "Utilities", "Travel", "Entertainment", "Shopping", "Other"];
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var money = function (p) { return "₹" + (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 }); };
  var P = Settle.toP;
  function toast(msg, bad) { var t = $("#toast"); t.textContent = msg; t.className = "show" + (bad ? " bad" : ""); setTimeout(function () { t.className = ""; }, 3500); }
  function ok(r) { if (r.error) throw r.error; return r.data; }
  async function all(table, cols, order) {
    var out = [], from = 0, rows;
    do {
      var q = sb.from(table).select(cols);
      order.forEach(function (k) { q = q.order(k); });
      rows = ok(await q.range(from, from + 999)); out = out.concat(rows); from += 1000;
    } while (rows.length === 1000);
    return out;
  }
  async function load() {
    var r = await Promise.all([
      all("ga_profiles", "*", ["id"]), all("ga_groups", "*", ["id"]), all("ga_group_members", "*", ["group_id", "user_id"]),
      all("ga_group_invitations", "*", ["id"]), all("ga_group_expenses", "*, expense_splits:ga_expense_splits(user_id,share)", ["id"]), all("ga_settlements", "*", ["id"])]);
    var names = {}; r[0].forEach(function (p) { names[p.id] = p; });
    D = { names: names, invites: r[3].filter(function (i) { return i.status === "pending"; }), groups: r[1].map(function (g) {
      var m = r[2].filter(function (x) { return x.group_id === g.id; });
      g.members = m.filter(function (x) { return x.active; });
      g.exps = r[4].filter(function (e) { return e.group_id === g.id; }).sort(function (a, b) { return b.spent_on.localeCompare(a.spent_on); });
      g.sets = r[5].filter(function (s) { return s.group_id === g.id; }).sort(function (a, b) { return b.settled_on.localeCompare(a.settled_on); });
      g.bal = Settle.balances(m.map(function (x) { return x.user_id; }),
        g.exps.map(function (e) { var split = {}; e.expense_splits.forEach(function (s) { split[s.user_id] = s.share; }); return { paidBy: e.paid_by, amount: e.amount, date: e.spent_on, split: split }; }),
        g.sets.map(function (s) { return { from: s.from_user, to: s.to_user, amount: s.amount, date: s.settled_on }; }));
      g.pay = Settle.suggest(g.bal);
      return g;
    }).filter(function (g) { return g.members.some(function (x) { return x.user_id === me.id; }); }) };
  }
  var name = function (id) { return esc(id === me.id ? "You" : (D.names[id] || {}).full_name || "Former member"); };
  var field = function (label, n, type, val, extra) { return "<label>" + label + "<input name='" + n + "' type='" + type + "' value='" + esc(val) + "' " + (extra == null ? "required" : extra) + "></label>"; };
  var options = function (list, sel) { return list.map(function (o) { return "<option value='" + esc(o[0]) + "'" + (o[0] === sel ? " selected" : "") + ">" + o[1] + "</option>"; }).join(""); };
  var card = function (h) { return "<div class='card'>" + h + "</div>"; };
  var list = function (rows, empty) { return rows.length ? rows.join("") : "<div class='empty'>" + empty + "</div>"; };
  var row = function (l, r) { return card("<div class='tx'><div>" + l + "</div><div class='amt'>" + r + "</div></div>"); };
  var btn = function (act, id, text, cls) { return "<button class='" + (cls || "ghost") + "' data-act='" + act + "' data-id='" + esc(id) + "'>" + text + "</button>"; };
  var av = function (id) { return "<span class='av' aria-hidden='true'>" + esc(((D.names[id] || {}).full_name || "?").charAt(0).toUpperCase()) + "</span>"; };
  var figs = function (a) { return "<div class='figs'>" + a.map(function (f) { return "<div>" + f[0] + "<b class='" + (f[2] || "") + "'>" + f[1] + "</b></div>"; }).join("") + "</div>"; };
  var expRow = function (g, e, edit) {
    var can = edit && (e.created_by === me.id || g.members.some(function (m) { return m.user_id === me.id && m.role === "admin"; }));
    return row("<b>" + esc(e.description) + "</b><div class='mu'>" + esc(e.category) + ", " + esc(new Date(e.spent_on + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })) + ". Paid by " + name(e.paid_by) + (edit ? "" : " in " + esc(g.name)) + "</div>" + (edit && e.expense_splits.length ? "<div class='mu'>Shares: " + e.expense_splits.map(function (s) { return name(s.user_id) + " " + money(P(s.share)); }).join(", ") + "</div>" : ""),
      money(P(e.amount)) + (can ? "<br>" + btn("edit", e.id, "Edit", "ic") + btn("del", e.id, "Delete", "ic") : ""));
  };
  var payRow = function (g, p) {
    var mine = p.from === me.id, due = p.to === me.id;
    var data = " data-g='" + g.id + "' data-from='" + p.from + "' data-to='" + p.to + "' data-amt='" + p.amountP + "'";
    return "<div class='card pay " + (mine ? "out" : due ? "in" : "") + "'><span class='tag " + (mine ? "neg" : due ? "pos" : "mu") + "'>" + (mine ? "You need to pay" : due ? "You will receive" : "Pending") + "</span>" +
      "<div class='tx'><div class='who'>" + av(mine ? p.to : p.from) + "<div><b>" + name(p.from) + " → " + name(p.to) + "</b><div class='mu'>" + esc(g.name) + "</div></div></div><div class='amt big " + (mine ? "neg" : due ? "pos" : "") + "'>" + money(p.amountP) + "</div></div>" +
      (mine || due ? "<div class='row acts'>" + (mine ? "<button class='btn' data-act='pay'" + data + ">Pay " + money(p.amountP) + "</button>" : "") +
        "<button class='ghost' data-act='settle'" + data + ">Mark as settled</button></div>" : "") + "</div>";
  };
  var APPS = { gpay: ["Google Pay", "tez://upi/pay"], phonepe: ["PhonePe", "phonepe://pay"], paytm: ["Paytm", "paytmmp://pay"], any: ["Other UPI app", "upi://pay"] };
  function closeSheet() { var o = $("#sheet"); if (o) o.remove(); }
  function paySheet(d) {
    var to = D.names[d.to] || {}, g = D.groups.find(function (x) { return x.id === d.g; });
    var mobile = /^\+91([6-9]\d{9})$/.exec(to.phone || "");
    closeSheet();
    document.body.insertAdjacentHTML("beforeend", "<div class='ov' id='sheet'><div class='mod' role='dialog' aria-modal='true' aria-label='Pay'>" +
      "<div class='sec'><h3>Pay " + esc(to.full_name || "friend") + "</h3><button data-act='close'>Close</button></div><p class='mu'>" + esc(g.name) + "</p>" +
      field("Amount (₹)", "amt", "number", (+d.amt / 100).toFixed(2), "id='pamt' min='1' step='0.01' inputmode='decimal'") +
      "<p class='mu'>" + (to.upi_id ? "Paying to " + esc(to.upi_id) + ". The amount fills in for you." :
        mobile ? "Tap your app. " + mobile[1] + " is copied: paste it in the app's pay-to-phone box and enter the amount." :
        "This friend has no UPI ID or mobile number saved. Ask them to add a UPI ID in Profile.") + "</p>" +
      (to.upi_id || mobile ? "<div class='apps'>" + Object.keys(APPS).filter(function (k) { return to.upi_id || k !== "any"; }).map(function (k) {
        return "<button class='ghost' data-act='upi' data-id='" + k + "' data-vpa='" + esc(to.upi_id || "") + "' data-phone='" + (mobile ? mobile[1] : "") + "' data-name='" + esc(to.full_name || "Friend") + "' data-note='" + esc(g.name) + "'>" + APPS[k][0] + "</button>";
      }).join("") + "</div>" : "") +
      "<button class='btn full' data-act='settle' data-g='" + d.g + "' data-from='" + d.from + "' data-to='" + d.to + "' data-amt='" + d.amt + "' id='pdone'>I've paid, mark settled</button></div></div>");
  }
  function openUpi(b) {
    var vpa = b.dataset.vpa, amt = +$("#pamt").value;
    if (!(amt >= 1) || !Number.isFinite(amt)) return toast("Enter an amount of at least ₹1", true);
    if (!vpa) {
      var phone = String(b.dataset.phone || "").replace(/\D/g, "");
      if (phone.length < 10) return toast("No valid mobile number is saved for this member.", true);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(phone).then(function () { toast("Number " + phone + " copied. Select the recipient and enter ₹" + amt.toFixed(2) + "."); })
          .catch(function () { toast("Open " + APPS[b.dataset.id][0] + " and enter the number " + phone + " manually."); });
      } else toast("Open " + APPS[b.dataset.id][0] + " and enter the number " + phone + " manually.");
      window.location.href = APPS[b.dataset.id][1]; return;
    }
    location.href = APPS[b.dataset.id][1] + "?pa=" + encodeURIComponent(vpa) + "&pn=" + encodeURIComponent(b.dataset.name) +
      "&am=" + amt.toFixed(2) + "&cu=INR&tn=" + encodeURIComponent("Settlement - " + b.dataset.note);
  }
  document.addEventListener("input", function (ev) { if (ev.target.id === "pamt") $("#pdone").dataset.amt = Math.round(ev.target.value * 100); });
  var stat = function (l, v, c) { return "<div class='card'><span class='mu'>" + l + "</span><b class='" + (c || "") + "'>" + v + "</b></div>"; };
  var invites = function () {
    return D.invites.filter(function (i) { return i.invitee_id === me.id; }).map(function (i) {
      return row(esc(i.inviter_name) + " invited you to <b>" + esc(i.group_name) + "</b>", btn("accept", i.id, "Join", "btn") + " " + btn("decline", i.id, "Decline"));
    }).join("");
  };
  function dashboard() {
    var total = 0, paid = 0, owe = 0, owed = 0, people = {}, recent = [], pend = [];
    D.groups.forEach(function (g) {
      g.members.forEach(function (m) { people[m.user_id] = 1; });
      g.exps.forEach(function (e) { total += P(e.amount); if (e.paid_by === me.id) paid += P(e.amount); recent.push([g, e]); });
      var b = g.bal[me.id].balance; if (b < 0) owe -= b; else owed += b;
      g.pay.forEach(function (p) { if (p.from === me.id || p.to === me.id) pend.push(payRow(g, p)); });
    });
    recent.sort(function (a, b) { return b[1].spent_on.localeCompare(a[1].spent_on); });
    var hour = new Date().getHours(), first = String((D.names[me.id] || {}).full_name || "").split(" ")[0];
    return "<div class='top'><div><h2>Good " + (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") + "!</h2><div class='mu'>" + esc(first) + "</div></div><a href='#profile' aria-label='Profile'>" + av(me.id) + "</a></div>" + invites() +
      "<div class='money'><div><span>↓ You will receive</span><b>" + money(owed) + "</b></div><div><span>↑ You need to pay</span><b>" + money(owe) + "</b></div></div>" +
      (owed + owe ? "<div class='split' aria-hidden='true'><i style='flex:" + owed + "'></i><i style='flex:" + owe + "'></i></div>" : "") +
      "<div class='grid2'>" + stat("🧾 Total group expenses", money(total)) + stat("💳 Your contribution", money(paid)) + stat("👥 Total groups", D.groups.length) + stat("🙂 Group members", Object.keys(people).length) +
      "</div><h3>Pending settlements</h3>" + list(pend, "🎉 All settled. Nothing is pending.") +
      "<h3>Recent transactions</h3>" + list(recent.slice(0, 8).map(function (x) { return expRow(x[0], x[1]); }), "No expenses yet. Open My Groups to add one.");
  }
  function groupsPage() {
    return "<div class='sec'><h3>My Groups</h3><button class='btn' style='color:#fff;padding:10px 16px' data-act='newgroup'>+ Add group</button></div>" + invites() + list(D.groups.map(function (g) {
      var b = g.bal[me.id], total = g.exps.reduce(function (n, e) { return n + P(e.amount); }, 0), c = b.balance < 0 ? "neg" : b.balance > 0 ? "pos" : "";
      return "<a href='#group/" + g.id + "' style='color:inherit;text-decoration:none'>" + card("<div class='tx'><div class='who'><span class='av'>" + esc(g.name.charAt(0).toUpperCase()) + "</span><div><b>" + esc(g.name) + "</b><div class='mu'>Members: " + g.members.length + "</div></div></div><span class='amt " + c + "'>" + (c === "neg" ? "You owe" : c ? "You get back" : "Settled") + "</span></div>" +
        figs([["Total expenses", money(total)], ["You paid", money(b.paid)], ["Your balance", money(b.balance), c]])) + "</a>";
    }), "You're not in a group yet. Create one, or join with a code from a friend.") +
      card("<form data-form='join'>" + field("Join code", "code", "text", "", "required minlength='8' maxlength='8' autocapitalize='characters' autocomplete='off' placeholder='8-character code'") + "<button class='btn'>Join group</button></form>") +
      card("<form data-form='group'>" + field("New group name", "name", "text", "", "required minlength='2' maxlength='60'") + "<button class='btn'>Create group</button></form>");
  }
  function expenseForm(g, e) {
    var split = {}; if (e) e.expense_splits.forEach(function (s) { split[s.user_id] = s.share; });
    return card("<h3>" + (e ? "Edit expense" : "Add expense") + "</h3><form data-form='expense' data-id='" + (e ? e.id : "") + "'>" +
      field("Description", "description", "text", e && e.description, "required maxlength='200'") +
      "<div class='two'>" + field("Amount (₹)", "amount", "number", e && e.amount, "required min='0.01' step='0.01'") + field("Date", "date", "date", e ? e.spent_on : new Date().toLocaleDateString("en-CA")) + "</div>" +
      "<div class='two'><label>Category<select name='category'>" + options(CATS.map(function (c) { return [c, c]; }), e && e.category) + "</select></label>" +
      "<label>Paid by<select name='paid'>" + options(g.members.map(function (m) { return [m.user_id, name(m.user_id)]; }), e ? e.paid_by : me.id) + "</select></label></div>" +
      "<p class='mu'>Split between the ticked members. Leave all shares blank to split equally.</p>" +
      g.members.map(function (m) {
        var id = m.user_id;
        return "<div class='two'><label class='chk'><input type='checkbox' name='in' value='" + id + "'" + (!e || id in split ? " checked" : "") + ">" + name(id) + "</label>" +
          "<input type='number' step='0.01' min='0' name='s_" + id + "' placeholder='Share' value='" + (id in split ? split[id] : "") + "'></div>";
      }).join("") + "<p><button class='btn full'>Save expense</button></p></form>");
  }
  function groupPage(g, tab, editId) {
    var admin = g.members.some(function (m) { return m.user_id === me.id && m.role === "admin"; });
    var h = "<div class='sec'><h3>" + esc(g.name) + "</h3><a href='#group/" + g.id + "/expenses'>+ Add expense</a></div>" + card("<b>Join code</b><p><span class='code'>" + g.group_code + "</span> " + btn("copycode", g.group_code, "Copy code") +
      (admin ? " " + btn("newcode", g.id, "New code") : "") + "</p><p class='mu'>Anyone with this code can join the group and see its expenses and members' phone numbers.</p>") + "<div class='chips tabs'>" +
      [["", "Details"], ["expenses", "Expenses"], ["members", "Members"], ["settlements", "Settlements"]].map(function (t) {
        return "<a class='ghost' " + (t[0] === tab ? "aria-current='page'" : "") + " href='#group/" + g.id + "/" + t[0] + "'>" + t[1] + "</a>";
      }).join("") + "</div>";
    if (tab === "expenses") return h + expenseForm(g, g.exps.find(function (e) { return e.id === editId; })) + "<h3>History</h3>" + list(g.exps.map(function (e) { return expRow(g, e, true); }), "No expenses yet.");
    if (tab === "members") return h + list(g.members.map(function (m) {
      var p = D.names[m.user_id] || {};
      return row("<b>" + name(m.user_id) + "</b><div class='mu'>" + esc(p.phone || "") + ", ID " + esc(p.user_code) + "</div>",
        m.role === "admin" ? "Admin" : admin || m.user_id === me.id ? btn("remove", m.user_id, m.user_id === me.id ? "Leave" : "Remove") : "");
    }), "") + (admin ? card("<form data-form='invite'>" + field("Invite by User ID or email", "who", "text", "") + "<button class='btn'>Send invitation</button></form>") : "");
    if (tab === "settlements") return h + "<h3>Suggested payments</h3>" + list(g.pay.map(function (p) { return payRow(g, p); }), "Everyone is settled up.") +
      "<h3>History</h3>" + list(g.sets.map(function (s) {
        return row(name(s.from_user) + " paid " + name(s.to_user) + "<div class='mu'>" + s.settled_on + "</div>", money(P(s.amount)) + (s.created_by === me.id ? " " + btn("unsettle", s.id, "Undo", "ic") : ""));
      }), "No settlements recorded.");
    return h + card("<h3>Email date-specific report</h3><p class='mu'>Choose an expense date. Only expenses from that date will be included and emailed to active group members.</p><label>Expense date<input type='date' id='group-report-date' value='" + new Date().toLocaleDateString("en-CA") + "'></label><button class='btn full' data-act='groupreport' data-id='" + g.id + "'>Send report to group</button>") + "<div class='card'><table><tr><th>Member</th><th>Paid</th><th>Share</th><th>Balance</th></tr>" + Object.keys(g.bal).map(function (id) {
      var b = g.bal[id];
      return "<tr><td>" + name(id) + "</td><td>" + money(b.paid) + "</td><td>" + money(b.share) + "</td><td class='" + (b.balance < 0 ? "neg" : "pos") + "'>" + money(b.balance) + "</td></tr>";
    }).join("") + "</table></div><p class='mu'>A positive balance means the member should receive money.</p>" +
      (admin ? btn("delgroup", g.id, "Delete group") : "");
  }
  function profilePage() {
    var p = D.names[me.id], currentEmail = (me.email || "").toLowerCase();
    return "<h3>Profile</h3>" + card("<div class='who'>" + av(me.id) + "<b>" + esc(p.full_name) + "</b></div><p>Your User ID <span class='code'>" + p.user_code + "</span></p><p class='mu'>Phone: " + esc(p.phone || me.phone || "") + "</p>" +
      "<p class='mu'>Current email: <b>" + esc(currentEmail || "No email set") + "</b></p><form data-form='profile'>" +
      field("Full name", "full_name", "text", p.full_name, "required minlength='2' maxlength='60'") +
      field("Your UPI ID (optional)", "upi_id", "text", p.upi_id || "", "placeholder='name@bank' autocomplete='off'") +
      "<p class='mu'>Friends can use this ID to open their UPI app with a settlement amount prefilled.</p><button class='btn'>Save profile</button></form>") +
      card("<h3>Change email address</h3><form data-form='changeEmail'>" +
        field("New email address", "new_email", "email", "", "required maxlength='254' autocomplete='email'") +
        "<p class='mu'>Supabase will send a confirmation email. Your account keeps its current email until the new address is verified.</p>" +
        "<button class='btn'>Send confirmation email</button></form>") +
      card("<h3>Email expense report</h3><p class='mu'>Email a text summary of your group expenses, shares, settlements and balance to your verified account address.</p>" +
        "<button class='btn full' data-act='report'>Send my expense report</button><p class='mu'>Reports are sent only when you request them.</p>") +
      card("<h3>Privacy</h3><p><a class='lnk' href='privacy.html'>Read the privacy policy</a></p>") + "<div class='row'>" + btn("logout", "", "Log out") + btn("deleteaccount", "", "Delete account", "ghost neg") + "</div>";
  }
  function authPage() {
    var m = authMode, title = { login: "Log in", register: "Create account" }[m];
    return "<div class='welcome'><h2>Expense Tracker</h2><p class='mu'>Your personal and shared expenses</p><form data-form='" + m + "'>" +
      (m === "register" ? field("Full name", "full_name", "text", "", "required minlength='2' maxlength='60' autocomplete='name'") : "") +
      field("Phone number (include country code)", "phone", "tel", "", "required placeholder='+919876543210' autocomplete='tel'") +
      field("Secret code (at least 8 characters)", "password", "password", "", "required minlength='8' autocomplete='" + (m === "login" ? "current-password" : "new-password") + "'") +
      "<button class='btn full'>" + title + "</button></form>" +
      [["login", "Log in"], ["register", "Create account"]].filter(function (x) { return x[0] !== m; }).map(function (x) { return btn("mode", x[0], x[1], "linkbtn"); }).join(" ") + "</div>";
  }
  async function render(reload, editId) {
    var run = ++seq, gate = !me || recovering;
    $("#app").className = gate ? "gate" : "";
    if (gate) { view.innerHTML = authPage(); return; }
    var h = location.hash.slice(1).split("/");
    $("#nav").innerHTML = [["", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>', "Dashboard"], ["groups", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-8 12-8 12 0z"/><path d="M16 5a3.5 3.5 0 010 7M18 15c2 1 3 2.500 3 5"/></svg>', "My Groups"], ["profile", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-9 16-9 16 0z"/></svg>', "Profile"]].map(function (n) {
      return "<button data-act='go' data-id='" + n[0] + "' class='" + ((h[0] === "group" ? "groups" : h[0]) === n[0] ? "on" : "") + "'>" + n[1] + n[2] + "</button>";
    }).join("");
    try {
      if (reload || !D) { view.innerHTML = "<div class='empty'>Loading…</div>"; await load(); }
      if (run !== seq || !me) return;
      var g = D.groups.find(function (x) { return x.id === h[1]; });
      view.innerHTML = h[0] === "group" && g ? groupPage(g, h[2] || "", editId) : h[0] === "groups" || h[0] === "group" ? groupsPage() : h[0] === "profile" ? profilePage() : dashboard();
    } catch (e) { view.innerHTML = "<div class='empty'>Couldn't load your data: " + esc(e.message) + "<br>" + btn("retry", "", "Try again") + "</div>"; }
  }
  var forms = {
    login: async function (v) {
      var phone = v.phone.replace(/[\s()-]/g, "");
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Enter phone in international format, e.g. +919876543210");
      ok(await sb.auth.signInWithPassword({ phone: phone, password: v.password }));
    },
    register: async function (v) {
      var phone = v.phone.replace(/[\s()-]/g, "");
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Enter phone in international format, e.g. +919876543210");
      ok(await sb.auth.signUp({ phone: phone, password: v.password, options: { data: { full_name: v.full_name.trim() } } }));
      return "Account created. You can now log in with your phone number and secret code.";
    },
    profile: async function (v) {
      var upi = (v.upi_id || "").trim();
      if (upi && !/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(upi)) throw new Error("Enter a valid UPI ID, e.g. name@bank");
      ok(await sb.from("ga_profiles").update({ full_name: v.full_name.trim(), upi_id: upi || null }).eq("id", me.id));
      return "Profile saved";
    },
    changeEmail: async function (v) {
      var email = String(v.new_email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) throw new Error("Enter a valid email address.");
      if (email === String(me.email || "").toLowerCase()) throw new Error("That is already your current email address.");
      ok(await sb.auth.updateUser({ email: email }));
      return "Confirmation email sent to " + email + ". Your email address will change after verification.";
    },
    join: async function (v) { location.hash = "group/" + ok(await sb.rpc("ga_join_group", { p_code: v.code })); return "You're in the group"; },
    group: async function (v) { location.hash = "group/" + ok(await sb.rpc("ga_create_group", { p_name: v.name })) + "/members"; },
    invite: async function (v, f, gid) { ok(await sb.rpc("ga_invite_member", { p_group: gid, p_who: v.who })); return "Invitation sent"; },
    expense: async function (v, f, gid) {
      var ids = new FormData(f).getAll("in"), total = P(v.amount), splits = {};
      if (!ids.length) throw new Error("Tick at least one member");
      if (ids.every(function (i) { return !v["s_" + i]; })) splits = Settle.equalSplit(total, ids);
      else ids.forEach(function (i) { splits[i] = P(v["s_" + i]); });
      if (ids.reduce(function (a, i) { return a + splits[i]; }, 0) !== total) throw new Error("Shares must add up to the amount");
      ids.forEach(function (i) { splits[i] = Settle.fromP(splits[i]); });
      ok(await sb.rpc("ga_save_expense", { p_id: f.dataset.id || null, p_group: gid, p_paid_by: v.paid, p_amount: Settle.fromP(total), p_category: v.category, p_description: v.description, p_date: v.date, p_splits: splits }));
      return "Expense saved";
    }
  };
  document.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var f = ev.target, b = f.querySelector("button"), v = Object.fromEntries(new FormData(f));
    b.disabled = true;
    try {
      var msg = await forms[f.dataset.form](v, f, location.hash.split("/")[1]);
      if (msg) toast(msg);
      if (me && !["login", "register", "otp", "changeEmail"].includes(f.dataset.form)) await render(true);
    } catch (e) { toast(e.message, true); }
    b.disabled = false;
  });
  // Edge Function errors carry the real message in the response body.
  async function fnError(e, fallback) {
    try { return (await e.context.json()).error || e.message || fallback; }
    catch (_) { return e.message || fallback; }
  }
  document.addEventListener("click", async function (ev) {
    var b = ev.target.closest("[data-act]"); if (!b) return;
    var a = b.dataset.act, id = b.dataset.id, gid = location.hash.split("/")[1];
    if (a === "go") { location.hash = id; return; }
    if (a === "groupreport") {
      var reportDate = $("#group-report-date").value;
      if (!reportDate) return toast("Choose an expense date first.", true);
      if (!confirm("Send this group report for " + reportDate + " to all active members?")) return;
      b.disabled = true; b.textContent = "Preparing and sending…";
      try { var sent = await sb.functions.invoke("email-expense-report", { body: { group_id: id, expense_date: reportDate } }); if (sent.error) throw sent.error; toast("Report sent to " + sent.data.recipient_count + " group members."); }
      catch (e) { toast(await fnError(e, "Could not send group report."), true); }
      finally { b.disabled = false; b.textContent = "Send report to group"; } return;
    }
    if (a === "report") {
      b.disabled = true;
      b.textContent = "Preparing and sending…";
      try {
        var report = await sb.functions.invoke("email-expense-report");
        if (report.error) throw report.error;
        toast("Expense report sent to " + ((report.data && report.data.email) || "your email") + ".");
      } catch (e) { toast(await fnError(e, "Could not send the expense report. Please try again."), true); } finally {
        b.disabled = false;
        b.textContent = "Send my expense report";
      }
      return;
    }
    if (a === "pay") return paySheet(b.dataset);
    if (a === "close") return closeSheet();
    if (a === "upi") return openUpi(b);
    if (a === "copycode") {
      try { await navigator.clipboard.writeText(id); toast("Join code copied"); }
      catch (e) { toast("Copy this code: " + id); }
      return;
    }
    if (a === "newcode" && !confirm("Create a new join code? The old code will stop working.")) return;
    if (a === "mode") { authMode = id; return render(); }
    if (a === "retry") return render(true);
    if (a === "edit") { await render(false, id); return scrollTo(0, 0); }
    if (["del", "remove", "unsettle", "settle"].includes(a) && !confirm(a === "settle" ? "Mark " + money(+b.dataset.amt) + " as paid?" : "Are you sure?")) return;
    if (a === "settle") closeSheet();
    if (a === "newgroup") { var f = $("form[data-form='group'] input"); f.scrollIntoView({ block: "center" }); f.focus(); return; }
    if (a === "delgroup") {
      var dg = D.groups.find(function (x) { return x.id === id; });
      if (!confirm("Delete \"" + dg.name + "\" for every member? All its expenses and settlements will be erased. This cannot be undone." +
        (dg.pay.length ? "\n\nWarning: this group still has unsettled balances." : ""))) return;
    }
    b.disabled = true;
    try {
      if (a === "deleteaccount") {
        var answer = prompt("To permanently delete your account, type DELETE. Your profile and authentication account will be removed. Group expense and settlement history may remain de-identified for other members.");
        if (answer !== "DELETE") { b.disabled = false; return; }
        var deletion = await sb.functions.invoke("delete-account", { body: { confirmation: "DELETE" } });
        if (deletion.error) throw deletion.error;
        await sb.auth.signOut({ scope: "local" });
        me = null; D = null; location.hash = "";
        toast("Your account deletion request has been completed.");
        return render(true);
      }
      if (a === "logout") ok(await sb.auth.signOut());
      else {
        var r = a === "del" ? sb.from("ga_group_expenses").delete().eq("id", id) :
          a === "unsettle" ? sb.from("ga_settlements").delete().eq("id", id) :
          a === "delgroup" ? sb.rpc("ga_delete_group", { p_group: id }) :
          a === "newcode" ? sb.rpc("ga_new_code", { p_group: id }) :
          a === "remove" ? sb.rpc("ga_remove_member", { p_group: gid, p_user: id }) :
          a === "settle" ? sb.rpc("ga_settle", { p_group: b.dataset.g, p_from: b.dataset.from, p_to: b.dataset.to, p_amount: +b.dataset.amt / 100 }) :
          sb.rpc("ga_answer_invite", { p_id: id, p_accept: a === "accept" });
        ok(await r);
        if (a === "settle") toast("✓ Marked as settled");
        if (a === "delgroup") { toast("Group deleted"); D = null; }
        if (a === "delgroup" || (a === "remove" && id === me.id)) location.hash = "groups";
        await render(true);
      }
    } catch (e) { toast(e.message, true); b.disabled = false; }
  });
  addEventListener("hashchange", function () { closeSheet(); render(true); });
  sb.auth.onAuthStateChange(function (event, session) {
    var before = me && me.id; me = session && session.user;
    if (event === "PASSWORD_RECOVERY") recovering = true;
    if (!me) D = null;
    if (event === "INITIAL_SESSION" || event === "PASSWORD_RECOVERY" || before !== (me && me.id)) setTimeout(function () { D = null; render(true); });
  });
})();