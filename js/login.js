/* Register / log in with an emailed one-time code. Registration needs full name, phone (with country code) and email;
   the email is verified by the code. Login = email + code (no password). Old phone + secret-code accounts are upgraded once. */
(function (w) {
  var A = App, esc = A.esc, $ = A.$, timer = null;
  var L = { mode: "login", step: "form", kind: "login", email: "", name: "", phone: "+91 ", reg: null, busy: false, resendAt: 0 };

  function shell(inner) { $("#app").classList.add("gate"); $("#nav").innerHTML = ""; A.view('<div class="welcome"><div class="logo">₹</div>' + inner + "</div>"); }
  function show(msg) { var e = $("#lerr"); if (e) { e.textContent = msg; e.hidden = false; } var i = $("#linfo"); if (i) i.hidden = true; L.busy = false; }
  function info(msg) { var e = $("#linfo"); if (e) { e.textContent = msg; e.hidden = false; } var r = $("#lerr"); if (r) r.hidden = true; }
  function busy(on, label) { L.busy = on; var b = document.querySelector(".welcome .btn"); if (b) { b.disabled = on; b.textContent = on ? "Please wait…" : label; } }
  var val = function (id) { var e = $("#" + id); return e ? e.value : ""; };
  var field = function (id, label, attrs, value) { return "<label>" + label + '<input id="' + id + '" ' + attrs + ' value="' + esc(value || "") + '"></label>'; };
  var fName = function (v) { return field("ln", "Full name", 'maxlength="40" autocomplete="name" placeholder="e.g. Arun Kumar"', v); };
  var fPhone = function (v) { return field("lph", "Phone number (with country code)", 'type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="+91 98765 43210"', v); };
  var fEmail = function (v) { return field("le", "Email address", 'type="email" inputmode="email" maxlength="254" autocomplete="email" autocapitalize="none" placeholder="you@example.com"', v); };
  var err = '<p class="err" id="lerr" hidden></p>';

  function render() {
    var signed = Auth.signedIn(), u = Auth.user(), pr = Store.db.profile || {};
    if (signed) { if (L.step !== "code") L.step = !u.email ? "addemail" : "profile"; } else if (L.step === "profile" || L.step === "addemail") L.step = "form";
    clearInterval(timer);
    if (L.step === "code") {
      shell('<h2>Check your email</h2><p class="mu">We sent a one-time code to <b>' + esc(L.email) + '</b>. Enter it below to verify your email.</p><form id="lcode" novalidate><label>Verification code<input id="lcv" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="······"></label><p class="ok" id="linfo" hidden></p>' + err + '<button class="btn full">Verify</button></form><details class="help"><summary>Did not get the code?</summary><ul><li>Look in your spam or promotions folder.</li><li>Wait a minute, then tap Resend (a new code can be requested once a minute).</li><li>Check the email address above. Tap Change email if it is wrong.</li><li>If the email has a link but no code, the app owner needs to add the code to the email template in Supabase.</li></ul></details><p class="mu sub"><button class="linkbtn" id="lres" data-act="lresend" disabled></button> · <button class="linkbtn" data-act="lchange">Change email</button></p>');
      $("#lcv").focus(); tick();
    } else if (L.step === "addemail") {
      shell('<h2>Add your email</h2><p class="mu">Accounts now sign in with an emailed code. Add and verify your email to keep using your account. <b>Your data stays as it is.</b></p><form id="la" novalidate>' + fName(L.name || pr.name || u.name) + fPhone(L.phone.length > 5 ? L.phone : (pr.phone || u.phone || "+91 ")) + fEmail(L.email) + err + '<button class="btn full">Send verification code</button></form>');
      $("#le").focus();
    } else if (L.step === "profile") {
      shell('<h2>Complete your profile</h2><p class="mu">Email verified ✓ <b>' + esc(u.email) + "</b><br>Name and phone number are required.</p>" + '<form id="lp" novalidate>' + fName(L.name || pr.name || u.name) + fPhone(L.phone.length > 5 ? L.phone : (pr.phone || u.phone || "+91 ")) + err + '<button class="btn full">Save and continue</button></form>');
      $("#ln").focus();
    } else if (L.mode === "register") {
      shell('<h2>Create your account</h2><p class="mu">All three details are required. We email a code to verify your address.</p><form id="lr" novalidate>' + fName(L.name) + fPhone(L.phone) + fEmail(L.email) + err + '<button class="btn full">Send verification code</button></form><p class="mu sub">Already registered? <button class="linkbtn" data-act="lmode" data-m="login">Log in</button></p>');
      $("#ln").focus();
    } else if (L.mode === "legacy") {
      shell('<h2>Upgrade your account</h2><p class="mu">Sign in once with your phone number and secret code, then add your email. After that you only need an emailed code. Your data stays with your account.</p><form id="lg" novalidate>' + fPhone(L.phone) + field("lsec", "Secret code", 'type="password" autocomplete="current-password" placeholder="Your secret code"') + fEmail(L.email) + err + '<button class="btn full">Continue</button></form><p class="mu sub"><button class="linkbtn" data-act="lmode" data-m="login">Back to log in</button></p>');
      $("#lph").focus();
    } else {
      shell('<h2>Log in</h2><p class="mu">Enter your email address. We will email you a one-time code. No password needed.</p><form id="lf" novalidate>' + fEmail(L.email) + err + '<button class="btn full">Send code</button></form><div class="tabs"><button class="ghost" data-act="lmode" data-m="register">Create a new account</button></div><p class="mu sub"><button class="linkbtn" data-act="lmode" data-m="legacy">I had an account with phone + secret code</button></p>');
      $("#le").focus();
    }
  }
  function tick() {
    var upd = function () { var b = $("#lres"); if (!b) return clearInterval(timer); var s = Math.ceil((L.resendAt - Date.now()) / 1000); b.disabled = s > 0; b.textContent = s > 0 ? "Resend code in " + s + "s" : "Resend code"; };
    upd(); timer = setInterval(upd, 1000);
  }
  function toCode(kind, email, reg) { L.kind = kind; L.email = email; L.reg = reg; L.step = "code"; L.busy = false; L.resendAt = Date.now() + 60000; render(); info("Code sent to " + email + ". It can take a minute. Check your spam folder too."); }
  var email = function () { return val("le").trim().toLowerCase(); };
  function checkAll(needName, needPhone, needEmail) {
    var r = {}, n, p;
    if (needName) { n = A.checkName(val("ln")); if (n.err) return n.err; r.name = n.name; }
    if (needPhone) { p = A.checkIntlPhone(val("lph")); if (p.err) return p.err; r.phone = p.phone; }
    if (needEmail) { r.email = email(); if (!Auth.validEmail(r.email)) return "Enter a valid email address."; }
    return r;
  }

  function doLogin() {
    var r = checkAll(false, false, true); if (typeof r === "string") return show(r); L.email = r.email; busy(true);
    Auth.sendEmailCode(r.email, { create: false }).then(function () { toCode("login", r.email, null); }, function (e) { show(Auth.explain(e)); busy(false, "Send code"); });
  }
  function doRegister() {
    var r = checkAll(true, true, true); if (typeof r === "string") return show(r); L.name = r.name; L.phone = r.phone; L.email = r.email; busy(true);
    Auth.sendEmailCode(r.email, { create: true, data: { full_name: r.name, name: r.name, display_name: r.name, phone: r.phone } }).then(function () { toCode("register", r.email, { name: r.name, phone: r.phone }); }, function (e) { show(Auth.explain(e)); busy(false, "Send verification code"); });
  }
  function doAddEmail() {
    var r = checkAll(true, true, true); if (typeof r === "string") return show(r); L.name = r.name; L.phone = r.phone; L.email = r.email; busy(true);
    Auth.addEmail(r.email).then(function () { toCode("addemail", r.email, { name: r.name, phone: r.phone }); }, function (e) { show(Auth.explain(e)); busy(false, "Send verification code"); });
  }
  function doLegacy() {
    var r = checkAll(false, true, true); if (typeof r === "string") return show(r); var sec = val("lsec"); if (!sec) return show("Enter your secret code.");
    L.phone = r.phone; L.email = r.email; busy(true);
    Auth.signInWithSecret(r.phone, sec).then(function () {
      return Sync.account().then(function (me) { if (me && me.profile) L.name = me.profile.name; }, function () { }).then(function () { return Auth.addEmail(r.email); });
    }).then(function () { toCode("addemail", r.email, { name: L.name, phone: r.phone }); }, function (e) {
      var m = Auth.explain(e);
      if (Auth.signedIn()) { L.step = "addemail"; render(); show(m); } else { show(m); busy(false, "Continue"); }
    });
  }
  function verify() {
    var code = val("lcv").replace(/\D/g, ""); if (L.busy) return;
    if (code.length < 6 || code.length > 10) return show("Enter the code from the email (6 to 10 digits).");
    L.busy = true; busy(true);
    (L.kind === "addemail" ? Auth.verifyEmailChange(L.email, code) : Auth.verifyEmail(L.email, code)).then(finish, function (e) { show(Auth.explain(e)); busy(false, "Verify"); var c = $("#lcv"); if (c) c.select(); });
  }
  function done(msg) { L.mode = "login"; L.step = "form"; L.kind = "login"; L.reg = null; L.email = ""; L.busy = false; clearInterval(timer); Store.save(); A.render(); A.toast(msg); }
  function fail(e) {
    var m = String(e && e.message || "");
    if (/phone_not_verified/i.test(m)) m = "Your email is verified, but the server still has the old phone-verification rule. Run supabase/setup-email-login.sql in Supabase, then log in again.";
    else if (/could not find the function|et2_|schema cache/i.test(m)) m = "The server login setup is incomplete. Run supabase/setup-email-login.sql in Supabase.";
    L.busy = false; L.step = "form"; Auth.logout(); render(); show(m || "Could not finish. Please try again.");
  }
  function save(name, phone) {   // the email always comes from the verified login
    var u = Auth.user(), d = Store.db;
    Sync.setProfile(name, phone).then(function () { d.profile = { name: name, phone: phone, email: u.email }; done("✓ Email verified. Welcome, " + name.split(" ")[0] + "!"); },
      function (e) {
        var m = String(e && e.message);
        if (/bad_phone|bad_name/.test(m)) { L.name = name; L.phone = phone; L.step = "profile"; render(); show("Please check your name and phone number (with country code)."); }
        else if (/not signed in|signed out/i.test(m)) fail(e);
        else { d.profile = { name: name, phone: phone, email: u.email, unsynced: true }; done("✓ Email verified. Welcome, " + name.split(" ")[0] + "! Your profile could not be saved on the server yet; it will be saved automatically once the database is updated."); }   // never lock the person out because of a server-side profile problem
      });
  }
  function finish() {   // verified: attach this device to the account without touching any data
    var u = Auth.user(), d = Store.db;
    if (d.account && d.account.uid && d.account.uid !== u.id) d.sync = { snap: {}, seq: {} };   // another account was here: keep the data and upload it to this one
    d.account = { uid: u.id }; Store.save(true);
    Sync.account().then(function (me) {
      var p = me && me.profile, reg = L.reg || {}, local = d.profile || {}, existing = L.kind === "register" && p && p.name && p.phone;
      var name = existing ? p.name : reg.name || (p && p.name) || local.name || u.name || "", phone = existing ? p.phone : reg.phone || (p && p.phone) || local.phone || u.phone || "";
      L.name = name; L.phone = phone || "+91 ";
      if (A.checkName(name).name && A.checkIntlPhone(phone).phone) return save(A.checkName(name).name, A.checkIntlPhone(phone).phone);
      L.busy = false; L.step = "profile"; render();   // ask only for what is missing
    }, fail);
  }
  function saveProfile() {
    var r = checkAll(true, true, false); if (typeof r === "string") return show(r); busy(true); save(r.name, r.phone);
  }

  document.addEventListener("submit", function (e) {
    var id = e.target.id; if (["lf", "lr", "lg", "la", "lp", "lcode"].indexOf(id) < 0) return; e.preventDefault(); if (L.busy) return;
    ({ lf: doLogin, lr: doRegister, lg: doLegacy, la: doAddEmail, lp: saveProfile, lcode: verify })[id]();
  });
  A.act("lmode", function (el) { L.mode = el.dataset.m; L.step = "form"; L.busy = false; render(); });
  A.act("lchange", function () { L.step = "form"; L.busy = false; if (Auth.signedIn()) L.step = "addemail"; render(); });
  A.act("lresend", function () {
    if (Date.now() < L.resendAt || L.busy) return; L.busy = true;
    var p = L.kind === "addemail" ? Auth.addEmail(L.email) : Auth.sendEmailCode(L.email, L.kind === "register" ? { create: true, data: { full_name: L.reg.name, name: L.reg.name, display_name: L.reg.name, phone: L.reg.phone } } : { create: false });
    p.then(function () { L.busy = false; L.resendAt = Date.now() + 60000; tick(); info("A new code was sent to " + L.email + "."); }, function (e) { show(Auth.explain(e)); });
  });
  w.Login = { render: render };
})(window);
