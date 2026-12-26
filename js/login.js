/* Login: phone + secret code for normal use. One-time SMS verification is only used to set up a code. */
(function (w) {
  var A = App, esc = A.esc, L = { step: "login", phone: "", busy: false, resendAt: 0 }, timer = null, $ = A.$;
  function shell(inner) { $("#app").classList.add("gate"); $("#nav").innerHTML = ""; A.view('<div class="welcome"><div class="logo">₹</div>' + inner + "</div>"); }
  function show(msg) { var e = $("#lerr"); if (e) { e.textContent = msg; e.hidden = false; } L.busy = false; }
  function busy(on, label) { var b = document.querySelector(".welcome .btn"); if (b) { b.disabled = on; b.textContent = on ? "Please wait…" : label; } }
  function render() {
    var signed = Auth.signedIn();
    if (signed && !Store.db.profile && L.step !== "setsecret" && L.step !== "name") L.step = "name";
    if (L.step === "otp") {
      shell('<h2>Verify your number once</h2><p class="mu">A one-time code was sent to <b>' + esc(A.fphone(L.phone)) + '</b>. This is only needed to create your secret code.</p><form id="lfotp" novalidate><label>SMS code<input id="lc" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></label><p class="err" id="lerr" hidden></p><button class="btn full">Verify number</button></form><p class="mu sub"><button class="linkbtn" id="lres" disabled></button> · <button class="linkbtn" data-act="lchange">Change number</button></p>');
      $("#lc").focus(); tick();
    } else if (L.step === "setsecret") {
      shell('<h2>Create your secret code</h2><p class="mu">Choose a private code with at least 8 characters. Supabase stores it as a secure password hash, never as plain text.</p><form id="lfsecret" novalidate><label>Your name<input id="ln" maxlength="40" autocomplete="name" placeholder="Your name"></label><label>Secret code<input id="ls1" type="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label><label>Confirm secret code<input id="ls2" type="password" minlength="8" autocomplete="new-password" placeholder="Enter it again"></label><p class="err" id="lerr" hidden></p><button class="btn full">Save secret code</button></form>');
      $("#ln").focus();
    } else if (L.step === "name") {
      shell('<h2>Complete your profile</h2><p class="mu">Enter the name to show on your account.</p><form id="lfname" novalidate><label>Your name<input id="ln" maxlength="40" autocomplete="name" placeholder="Your name"></label><p class="err" id="lerr" hidden></p><button class="btn full">Continue</button></form>');
      $("#ln").focus();
    } else {
      shell('<h2>Log in</h2><p class="mu">Use your registered mobile number and secret code. No SMS is needed for normal logins.</p><form id="lf" novalidate><label>Mobile number<input id="lp" type="tel" inputmode="tel" autocomplete="tel" maxlength="18" placeholder="98765 43210" value="' + esc(L.phone ? A.fphone(L.phone).replace("+91 ", "") : "") + '"></label><label>Secret code<input id="lpass" type="password" autocomplete="current-password" placeholder="Your secret code"></label><p class="err" id="lerr" hidden></p><button class="btn full">Log in</button></form><p class="mu">First time here, or changing from SMS login?</p><button class="ghost full" data-act="lsetup">Set up secret code (verify phone once)</button>');
      $("#lp").focus();
    }
  }
  function tick() {
    clearInterval(timer);
    var upd = function () { var b = $("#lres"); if (!b) return clearInterval(timer); var s = Math.ceil((L.resendAt - Date.now()) / 1000); b.disabled = s > 0; b.textContent = s > 0 ? "Resend code in " + s + "s" : "Resend code"; };
    upd(); timer = setInterval(upd, 1000);
  }
  function send(raw) {
    if (L.busy) return; var r = A.checkPhone(raw); if (r.err) return show(r.err);
    L.busy = true; busy(true);
    Auth.sendOtp(r.phone).then(function () { L.busy = false; L.phone = r.phone; L.step = "otp"; L.resendAt = Date.now() + 30000; render(); }, function (e) { show(Auth.explain(e)); busy(false, "Send code"); });
  }
  function verify() {
    var v = ($("#lc").value || "").replace(/\D/g, ""); if (L.busy) return;
    if (v.length !== 6) return show("Enter the 6-digit code.");
    L.busy = true; busy(true);
    Auth.verify(L.phone, v).then(function () { L.busy = false; L.step = "setsecret"; render(); }, function (e) { show(Auth.explain(e)); busy(false, "Verify number"); $("#lc").select(); });
  }
  function finish(name) {
    var u = Auth.user(), d = Store.db;
    if (d.account && d.account.uid && d.account.uid !== u.id) { Store.reset(); d = Store.db; }
    d.account = { uid: u.id }; Store.save(true);
    Sync.account().then(function (me) {
      var p = me && me.profile;
      if (p && p.name) { d.profile = { name: p.name, phone: u.phone }; done(); return; }
      var n = name || (d.profile && d.profile.name);
      if (!n) { L.busy = false; L.step = "name"; render(); return; }
      Sync.setName(n).then(function () { d.profile = { name: n, phone: u.phone }; done(); }, fail);
    }, fail);
  }
  function done() { L.busy = false; L.step = "login"; L.phone = ""; clearInterval(timer); Store.save(); A.render(); }
  function fail(e) {
    L.busy = false; var m = String(e && e.message || "");
    if (/could not find the function|et2_/i.test(m)) m = "The server login setup is incomplete. Please contact the app administrator.";
    L.step = "login"; Auth.logout(); render(); show(m || "Could not finish login. Please try again.");
  }
  function login() {
    if (L.busy) return; var r = A.checkPhone($("#lp").value), p = $("#lpass").value || "";
    if (r.err) return show(r.err); if (!p) return show("Enter your secret code.");
    L.busy = true; busy(true);
    Auth.signInWithSecret(r.phone, p).then(function () { L.phone = r.phone; finish(); }, function (e) {
      var m = Auth.explain(e);
      if (/invalid login credentials|invalid_credentials/i.test(String(e && (e.message + " " + e.code)))) m = "Phone number or secret code is incorrect. If you have not created a secret code yet, choose Set up secret code.";
      show(m); busy(false, "Log in");
    });
  }
  function saveSecret() {
    var n = ($("#ln").value || "").trim(), a = $("#ls1").value || "", b = $("#ls2").value || "";
    if (L.busy) return; if (n.length < 2) return show("Enter your name.");
    if (a.length < 8) return show("Use at least 8 characters for your secret code.");
    if (a !== b) return show("The secret codes do not match.");
    L.busy = true; busy(true);
    Auth.setSecret(a).then(function () { finish(n); }, function (e) { show(Auth.explain(e)); busy(false, "Save secret code"); });
  }
  function saveName() {
    var n = ($("#ln").value || "").trim(); if (L.busy) return; if (n.length < 2) return show("Enter your name.");
    L.busy = true; busy(true);
    Sync.setName(n).then(function () { Store.db.profile = { name: n, phone: Auth.user().phone }; done(); }, function (e) { show(Auth.explain(e)); busy(false, "Continue"); });
  }
  document.addEventListener("submit", function (e) {
    var id = e.target.id; if (!["lf","lfotp","lfsecret","lfname"].includes(id)) return; e.preventDefault();
    if (id === "lf") login(); else if (id === "lfotp") verify(); else if (id === "lfsecret") saveSecret(); else saveName();
  });
  document.addEventListener("input", function (e) { if (e.target.id !== "lc") return; e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); if (e.target.value.length === 6) verify(); });
  A.act("lsetup", function () { var raw = $("#lp") ? $("#lp").value : ""; L.step = "setup-phone"; shell('<h2>Set up secret code</h2><p class="mu">Verify that you own the mobile number. This is a one-time step.</p><form id="lfsetup" novalidate><label>Mobile number<input id="lsetupphone" type="tel" inputmode="tel" autocomplete="tel" maxlength="18" value="' + esc(raw) + '" placeholder="98765 43210"></label><p class="err" id="lerr" hidden></p><button class="btn full">Send one-time code</button></form>'); $("#lsetupphone").focus(); });
  document.addEventListener("submit", function (e) { if (e.target.id === "lfsetup") { e.preventDefault(); send($("#lsetupphone").value); } });
  A.act("lresend", function () { if (Date.now() >= L.resendAt) send(L.phone); });
  A.act("lchange", function () { L.step = "login"; L.busy = false; clearInterval(timer); render(); });
  w.Login = { render: render };
})(window);
