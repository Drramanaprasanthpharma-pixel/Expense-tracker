/* Core: helpers, modal/toast UI, navigation and rendering. Feature files register pages and actions. */
(function (w) {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var inr = function (n) { return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
  var today = function () { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var fdate = function (d) { return d.split("-").reverse().join("-"); };
  var pages = {}, acts = {}, S = { page: "dash", gid: null, q: "", fc: "", fm: "", fd: "", gm: today().slice(0, 7) };
  var NAV = {
    individual: [["dash", "🏠", "Home"], ["ind", "💸", "Expenses"], ["rep", "📊", "Reports"]],
    group: [["dash", "🏠", "Home"], ["groups", "👥", "Groups"], ["gexp", "🧾", "Expenses"], ["sett", "🤝", "Settle"], ["rep", "📊", "Reports"]]
  };
  var tt;
  function toast(msg, bad) {
    var t = $("#toast"); t.textContent = msg; t.className = "show" + (bad ? " bad" : "");
    clearTimeout(tt); tt = setTimeout(function () { t.className = ""; }, 2200);
  }
  function close() { var o = $("#ov"); if (o) o.remove(); }
  // body: form HTML. onOk(FormData) returns an error string to keep the dialog open, otherwise it closes.
  function modal(title, body, onOk, label) {
    close();
    var m = document.createElement("div"); m.className = "ov"; m.id = "ov";
    m.innerHTML = '<div class="mod" role="dialog" aria-modal="true"><h3>' + esc(title) + '</h3><form id="mf" novalidate>' + body + '<p class="err" id="merr" hidden></p><div class="row"><button type="button" class="ghost" data-close>Cancel</button><button class="btn">' + esc(label || "Save") + "</button></div></form></div>";
    document.body.appendChild(m);
    $("#mf").addEventListener("submit", function (e) {
      e.preventDefault();
      var r = onOk(new FormData(e.target));
      if (typeof r === "string") { var x = $("#merr"); x.textContent = r; x.hidden = false; } else close();
    });
    m.addEventListener("click", function (e) { if (e.target === m || e.target.hasAttribute("data-close")) close(); });
    var f = $("input,select", m); if (f) f.focus();
  }
  function confirmBox(msg, fn, label) { modal("Please confirm", "<p>" + esc(msg) + "</p><br>", function () { fn(); }, label || "Delete"); }
  function commit(msg) {
    if (!Store.save()) toast("Could not save: browser storage is unavailable or full.", true); else if (msg) toast(msg);
    render();
  }
  // ---- profile (name + phone), asked once before the app opens. Stored on this device only. ----
  function checkProfile(name, phone) {
    name = String(name || "").trim(); var p = String(phone || "").replace(/[\s\-().]/g, "");
    if (name.length < 2) return { err: "Enter your name." };
    if (/^\+91/.test(p)) p = p.slice(3); else if (/^(91)?[6-9]\d{9}$/.test(p) && p.length === 12) p = p.slice(2); else if (/^0[6-9]\d{9}$/.test(p)) p = p.slice(1);
    if (/^[6-9]\d{9}$/.test(p)) return { name: name, phone: "+91" + p };
    if (/^\+\d{8,15}$/.test(String(phone).replace(/[\s\-().]/g, "")) && !/^\+91/.test(String(phone).replace(/\s/g, ""))) return { name: name, phone: String(phone).replace(/[\s\-().]/g, "") };
    return { err: "Enter a valid 10-digit mobile number." };
  }
  var fphone = function (p) { return /^\+91\d{10}$/.test(p) ? "+91 " + p.slice(3, 8) + " " + p.slice(8) : p; };
  function gate() {
    $("#app").classList.add("gate"); $("#nav").innerHTML = "";
    view('<div class="welcome"><div class="logo">₹</div><h2>Welcome</h2><p class="mu">Tell us who you are to get started.</p><form id="pf" novalidate><label>Your name<input id="pn" maxlength="40" autocomplete="name" placeholder="e.g. Arun Kumar"></label><label>Mobile number<input id="pp" type="tel" inputmode="tel" maxlength="18" autocomplete="tel" placeholder="98765 43210"></label><p class="err" id="perr" hidden></p><button class="btn full">Continue</button></form><p class="mu">Saved only on this device. It is not uploaded or shared.</p></div>');
    $("#pn").focus();
  }
  // Phone WITH country code, e.g. +91 98765 43210. Indian numbers must be 10 digits starting 6-9; others 7-15 digits.
  function checkIntlPhone(raw) {
    var p = String(raw || "").replace(/[\s\-().]/g, ""); if (/^00/.test(p)) p = "+" + p.slice(2);
    if (!/^\+/.test(p)) return { err: "Start with the country code, for example +91 98765 43210." };
    if (/^\+91/.test(p)) return /^\+91[6-9]\d{9}$/.test(p) ? { phone: p } : { err: "Indian numbers need 10 digits after +91, starting with 6, 7, 8 or 9." };
    return /^\+[1-9]\d{6,14}$/.test(p) ? { phone: p } : { err: "Enter a valid phone number with country code." };
  }
  var checkName = function (n) { n = String(n || "").trim().replace(/\s+/g, " "); return n.length >= 2 && n.length <= 40 && /[A-Za-z\u00C0-\uFFFF]/.test(n) ? { name: n } : { err: "Enter your full name (2 to 40 characters)." }; };
  var checkPhone = function (phone) { var r = checkProfile("xx", phone); return r.err ? { err: r.err } : { phone: r.phone }; };
  function view(html) { $("#view").innerHTML = html; }
  acts.psave = function () {
    var r = checkProfile($("#pn").value, $("#pp").value), e = $("#perr");
    if (r.err) { e.textContent = r.err; e.hidden = false; return; }
    Store.db.profile = { name: r.name, phone: r.phone }; Store.save(); $("#app").classList.remove("gate"); S.page = "dash"; render();
  };
  document.addEventListener("submit", function (e) { if (e.target.id === "pf") { e.preventDefault(); acts.psave(); } });
  acts.pedit = function () {
    var p = Store.db.profile;
    if (w.Auth && Auth.signedIn()) {   // account: the email is the verified login; name and phone can be corrected
      return modal("Edit profile", '<label>Full name<input name="n" maxlength="40" value="' + esc(p.name) + '"></label><label>Phone number (with country code)<input name="p" type="tel" inputmode="tel" maxlength="20" value="' + esc(fphone(p.phone)) + '"></label><p class="mu">Email (verified): <b>' + esc(p.email || Auth.user().email) + '</b></p>', function (fd) {
        var n = checkName(fd.get("n")), ph = checkIntlPhone(fd.get("p")); if (n.err) return n.err; if (ph.err) return ph.err;
        Sync.setProfile(n.name, ph.phone).then(function () { Store.db.profile = { name: n.name, phone: ph.phone, email: p.email || Auth.user().email }; commit("Profile updated"); }, function (e) { toast(e.message === "bad_phone" ? "Enter a valid phone number with country code." : e.message, true); });
        return "Saving…";
      });
    }
    modal("Edit profile", '<label>Your name<input name="n" maxlength="40" value="' + esc(p.name) + '"></label><label>Mobile number<input name="p" type="tel" inputmode="tel" maxlength="18" value="' + esc(fphone(p.phone)) + '"></label>', function (fd) {
      var r = checkProfile(fd.get("n"), fd.get("p")); if (r.err) return r.err;
      Store.db.profile = { name: r.name, phone: r.phone }; commit("Profile updated");
    });
  };
  function render(keep) {
    var db = Store.db, nav = NAV[db.mode];
    if (w.Auth && Auth.required()) { if (!Auth.signedIn() || !Auth.user().email || !db.profile || !db.profile.email) return w.Login.render(); }   // accounts on: registered, email-verified and profile complete
    else if (!db.profile) return gate();
    $("#app").classList.remove("gate");
    if (S.page !== "set" && S.page !== "data" && !nav.some(function (n) { return n[0] === S.page; })) S.page = "dash";
    $("#nav").innerHTML = nav.map(function (n) { return '<button data-act="go" data-page="' + n[0] + '" class="' + (S.page === n[0] ? "on" : "") + '"><span>' + n[1] + "</span>" + n[2] + "</button>"; }).join("");
    $$("#mode button").forEach(function (b) { b.classList.toggle("on", b.dataset.mode === db.mode); b.setAttribute("aria-selected", b.dataset.mode === db.mode); });
    $("#fab").hidden = S.page === "set" || S.page === "data";
    $("#fab").textContent = db.mode === "group" ? "＋ Add group expense" : "＋ Add expense";
    (pages[S.page] || pages.dash)();
    if (!keep) window.scrollTo(0, 0);
  }
  // Re-render after a background sync without losing scroll position or a half-typed field.
  var pend = false;
  function refresh() {
    var a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && $("#view").contains(a)) { pend = true; return; }
    pend = false; render(true);
  }
  document.addEventListener("keydown", function (e) {   // make card-buttons work with the keyboard
    var t = e.target; if ((e.key === "Enter" || e.key === " ") && t.matches && t.matches("[role=button][data-act]")) { e.preventDefault(); t.click(); }
  });
  document.addEventListener("focusout", function () { if (pend) setTimeout(refresh, 80); });
  acts.go = function (el) { S.page = el.dataset.page; render(); };
  acts.mode = function (el) { Store.db.mode = el.dataset.mode; S.page = "dash"; Store.save(); render(); };
  document.addEventListener("click", function (e) { var t = e.target.closest("[data-act]"); if (t && acts[t.dataset.act]) acts[t.dataset.act](t, e); });
  document.addEventListener("input", function (e) { var t = e.target.closest("[data-in]"); if (t && acts[t.dataset.in]) acts[t.dataset.in](t, e); });
  w.App = {
    $: $, $$: $$, esc: esc, inr: inr, today: today, fdate: fdate, S: S, toast: toast, modal: modal, close: close, fphone: fphone, checkPhone: checkPhone, checkIntlPhone: checkIntlPhone, checkName: checkName, view: view, confirmBox: confirmBox, commit: commit, render: render, refresh: refresh,
    page: function (n, fn) { pages[n] = fn; }, act: function (n, fn) { acts[n] = fn; },
    view: function (html) { $("#view").innerHTML = html; },
    start: function () {
      Store.load(); view('<div class="empty">Loading…</div>');
      (w.Auth ? Auth.ready() : Promise.resolve()).then(function () { render(); if (w.Sync) w.Sync.start(); });
    }
  };
})(window);
