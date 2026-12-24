/* Login screens: phone number -> 6-digit SMS code -> (first time only) your name. One verified number = one account. */
(function (w) {
  var A = App, esc = A.esc, L = { step: "phone", phone: "", busy: false, resendAt: 0 }, timer = null;
  var $ = A.$;

  function shell(inner) { $("#app").classList.add("gate"); $("#nav").innerHTML = ""; A.view('<div class="welcome"><div class="logo">₹</div>' + inner + "</div>"); }
  function show(msg) { var e = $("#lerr"); if (e) { e.textContent = msg; e.hidden = false; } L.busy = false; }
  var btnBusy = function (on, label) { var b = document.querySelector(".welcome .btn"); if (b) { b.disabled = on; b.textContent = on ? "Please wait…" : label; } };

  function render() {
    var In = Auth.signedIn();
    if (In && !Store.db.profile) L.step = "name"; else if (!In && L.step === "name") L.step = "phone";
    if (L.step === "code") {
      shell('<h2>Enter the code</h2><p class="mu">We sent a 6-digit code to <b>' + esc(A.fphone(L.phone)) + '</b></p><form id="lf2" novalidate><label>Code<input id="lc" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></label><p class="err" id="lerr" hidden></p><button class="btn full">Verify</button></form><p class="mu sub"><button class="linkbtn" id="lres" data-act="lresend" disabled></button> · <button class="linkbtn" data-act="lchange">Change number</button></p>');
      $("#lc").focus(); tick();
    } else if (L.step === "name") {
      var u = Auth.user(), first = Store.db.profile && Store.db.profile.name || "";
      shell('<h2>Almost done</h2><p class="mu">Your number <b>' + esc(A.fphone(u.phone)) + '</b> is verified. What should we call you?</p><form id="lf3" novalidate><label>Your name<input id="ln" maxlength="40" autocomplete="name" placeholder="e.g. Arun Kumar" value="' + esc(first) + '"></label><p class="err" id="lerr" hidden></p><button class="btn full">Continue</button></form>');
      $("#ln").focus();
    } else {
      shell('<h2>Log in</h2><p class="mu">Enter your mobile number and we will text you a 6-digit code.</p><form id="lf" novalidate><label>Mobile number<input id="lp" type="tel" inputmode="tel" autocomplete="tel" maxlength="18" placeholder="98765 43210" value="' + esc(L.phone ? A.fphone(L.phone).replace("+91 ", "") : "") + '"></label><p class="err" id="lerr" hidden></p><button class="btn full">Send code</button></form><p class="mu">Each phone number is one account. Log in with the same number on any device to see your data there.</p>');
      $("#lp").focus();
    }
  }
  function tick() {
    clearInterval(timer);
    var upd = function () {
      var b = $("#lres"); if (!b) return clearInterval(timer);
      var s = Math.ceil((L.resendAt - Date.now()) / 1000);
      b.disabled = s > 0; b.textContent = s > 0 ? "Resend code in " + s + "s" : "Resend code";
    };
    upd(); timer = setInterval(upd, 1000);
  }
  function send(raw) {
    if (L.busy) return; var r = A.checkPhone(raw); if (r.err) return show(r.err);
    L.busy = true; btnBusy(true);
    Auth.sendOtp(r.phone).then(function () { L.busy = false; L.phone = r.phone; L.step = "code"; L.resendAt = Date.now() + 30000; render(); }, function (e) { show(Auth.explain(e)); btnBusy(false, "Send code"); });
  }
  function verify() {
    var v = ($("#lc").value || "").replace(/\D/g, ""); if (L.busy) return;
    if (v.length !== 6) return show("Enter the 6-digit code.");
    L.busy = true; btnBusy(true);
    Auth.verify(L.phone, v).then(finish, function (e) { show(Auth.explain(e)); btnBusy(false, "Verify"); $("#lc").select(); });
  }
  function done() { L.busy = false; L.step = "phone"; L.phone = ""; clearInterval(timer); Store.save(); A.render(); }
  function finish() {   // signed in: attach this device to the account
    var u = Auth.user(), d = Store.db;
    if (d.account && d.account.uid && d.account.uid !== u.id) { Store.reset(); d = Store.db; }   // leftovers of a different account
    d.account = { uid: u.id }; Store.save(true);
    Sync.account().then(function (me) {
      var p = me && me.profile;
      if (p) { d.profile = { name: p.name, phone: u.phone }; return done(); }
      var local = d.profile && d.profile.name;
      if (local) return Sync.setName(local).then(function () { d.profile = { name: local, phone: u.phone }; done(); }, function (e) { fail(e); });
      L.busy = false; L.step = "name"; render();
    }, fail);
  }
  function fail(e) {
    L.busy = false;
    var m = String(e && e.message || "");
    if (/could not find the function|et2_/i.test(m)) m = "The server is not set up for login yet. Run supabase/setup-login.sql in Supabase.";
    L.step = "phone"; Auth.logout(); render(); show(m || "Could not finish login. Please try again.");
  }
  function saveName() {
    var n = ($("#ln").value || "").trim(); if (L.busy) return; if (n.length < 2) return show("Enter your name.");
    L.busy = true; btnBusy(true);
    Sync.setName(n).then(function () { Store.db.profile = { name: n, phone: Auth.user().phone }; done(); }, function (e) { show(e.message === "bad_name" ? "Enter your name." : Auth.explain(e)); btnBusy(false, "Continue"); });
  }
  document.addEventListener("submit", function (e) {
    var id = e.target.id; if (id !== "lf" && id !== "lf2" && id !== "lf3") return; e.preventDefault();
    if (id === "lf") send($("#lp").value); else if (id === "lf2") verify(); else saveName();
  });
  document.addEventListener("input", function (e) {   // verify automatically after the 6th digit
    if (e.target.id !== "lc") return; e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); if (e.target.value.length === 6) verify();
  });
  A.act("lresend", function () { if (Date.now() >= L.resendAt) send(L.phone); });
  A.act("lchange", function () { L.step = "phone"; L.busy = false; render(); });
  w.Login = { render: render };
})(window);
