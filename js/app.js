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
  function render(keep) {
    var db = Store.db, nav = NAV[db.mode];
    if (S.page !== "set" && !nav.some(function (n) { return n[0] === S.page; })) S.page = "dash";
    $("#nav").innerHTML = nav.map(function (n) { return '<button data-act="go" data-page="' + n[0] + '" class="' + (S.page === n[0] ? "on" : "") + '"><span>' + n[1] + "</span>" + n[2] + "</button>"; }).join("");
    $$("#mode button").forEach(function (b) { b.classList.toggle("on", b.dataset.mode === db.mode); b.setAttribute("aria-selected", b.dataset.mode === db.mode); });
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
  document.addEventListener("focusout", function () { if (pend) setTimeout(refresh, 80); });
  acts.go = function (el) { S.page = el.dataset.page; render(); };
  acts.mode = function (el) { Store.db.mode = el.dataset.mode; S.page = "dash"; Store.save(); render(); };
  document.addEventListener("click", function (e) { var t = e.target.closest("[data-act]"); if (t && acts[t.dataset.act]) acts[t.dataset.act](t, e); });
  document.addEventListener("input", function (e) { var t = e.target.closest("[data-in]"); if (t && acts[t.dataset.in]) acts[t.dataset.in](t, e); });
  w.App = {
    $: $, $$: $$, esc: esc, inr: inr, today: today, fdate: fdate, S: S, toast: toast, modal: modal, close: close, confirmBox: confirmBox, commit: commit, render: render, refresh: refresh,
    page: function (n, fn) { pages[n] = fn; }, act: function (n, fn) { acts[n] = fn; },
    view: function (html) { $("#view").innerHTML = html; },
    start: function () { Store.load(); render(); if (w.Sync) w.Sync.start(); }
  };
})(window);
