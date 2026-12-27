/* Email-code login through Supabase Auth (plain fetch, no library). No password: a one-time code is emailed, the person types it.
   The phone number is a profile detail only. Old phone + secret-code accounts can be upgraded once (same account id, data stays linked).
   Works in the browser and in Node tests. */
(function (root) {
  var KEY = "expense-tracker:auth";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function create(env) {
    var sess = null, rp = null, cfg = env.cfg || {};
    try { sess = JSON.parse(env.storage.getItem(KEY)); } catch (e) { }
    var cfgOk = function () { return !!(cfg.url && cfg.key); };
    var base = function () { return cfg.url.replace(/\/+$/, "") + "/auth/v1"; };
    var persist = function () { try { if (sess) env.storage.setItem(KEY, JSON.stringify(sess)); else env.storage.removeItem(KEY); } catch (e) { } };
    var headers = function (tok) { var h = { "Content-Type": "application/json", apikey: cfg.key }; if (tok) h.Authorization = "Bearer " + tok; return h; };

    function call(path, body, tok, method) {
      return env.fetch(base() + path, { method: method || "POST", headers: headers(tok), body: JSON.stringify(body || {}) }).then(function (r) {
        return r.text().then(function (t) {
          var j = {}; try { j = t ? JSON.parse(t) : {}; } catch (e) { }
          if (!r.ok) { var e = new Error(j.msg || j.message || j.error_description || "HTTP " + r.status); e.status = r.status; e.code = j.error_code || j.code || ""; throw e; }
          return j;
        });
      }, function () { var e = new Error("No connection"); e.net = true; throw e; });
    }
    function explain(e) {
      var m = String(e && e.message || ""), c = String(e && e.code || ""), all = c + " " + m;
      if (e && e.net) return "No connection. Check your internet and try again.";
      if (/not authorized|not_authorized/i.test(all)) return "This project can only email its own team members until an email service (SMTP) is connected in Supabase. Ask the app owner to set it up.";
      if (/otp_disabled|signups? not allowed|user not found/i.test(all)) return "No account found for this email. Please register first.";
      if (/email_exists|already (been )?registered|already exists/i.test(all)) return "This email is already registered. Log in with it instead.";
      if (/over_email_send_rate_limit|email rate limit|rate limit/i.test(all) || (e && e.status === 429)) return "Too many emails were requested. Please wait a minute or two and try again.";
      if (/otp_expired|otp_invalid|invalid.*(token|otp)|token.*(expired|invalid)|has expired/i.test(all)) return "That code is wrong or has expired. Ask for a new one.";
      if (/email_address_invalid|invalid.*email|email.*invalid/i.test(all)) return "Enter a valid email address.";
      if (/invalid.login.credentials|invalid_credentials/i.test(all)) return "Phone number or secret code is incorrect.";
      if (/database error saving new user/i.test(all)) return "The account could not be created because of a database rule in this Supabase project. Details: " + m;
      if (/error sending|unexpected_failure|smtp|sending .*email/i.test(all)) return "The email could not be sent. Please try again later. Details: " + m;
      return m || "Something went wrong. Please try again.";
    }
    function setSession(j) {
      var u = j.user || {}, ph = String(u.phone || "").replace(/\D/g, ""), md = u.user_metadata || {};
      sess = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(env.now() / 1000) + (j.expires_in || 3600),
        user: { id: u.id, email: String(u.email || "").toLowerCase(), phone: ph ? "+" + ph : String(md.phone || ""), name: String(md.full_name || md.name || "") } };
      persist(); return sess;
    }
    function clear() { var had = !!sess; sess = null; persist(); if (had && env.onSignOut) env.onSignOut(); }
    function refresh() {
      if (rp) return rp;
      if (!sess) return Promise.resolve();
      rp = call("/token?grant_type=refresh_token", { refresh_token: sess.refresh_token }).then(function (j) { var old = sess.user; setSession(j); if (!sess.user.email) sess.user = Object.assign({}, old, sess.user, { email: old.email }); persist(); }, function (e) { if (e.net) throw e; clear(); }).then(function () { rp = null; }, function (e) { rp = null; throw e; });
      return rp;
    }
    return {
      explain: explain, validEmail: function (e) { return EMAIL_RE.test(String(e || "").trim()) && String(e).length <= 254; },
      required: function () { return cfgOk() && cfg.login !== false && cfg.phoneLogin !== false; },   // Supabase configured = accounts are mandatory
      ready: function () { return Promise.resolve(); },
      signedIn: function () { return !!sess; },
      user: function () { return sess && sess.user; },
      // 1) send a one-time code to the email. create=true registers a new account (name/phone are stored as metadata), create=false only logs in.
      sendEmailCode: function (email, o) { o = o || {}; return call("/otp", { email: email, create_user: !!o.create, data: o.data || {} }).then(function () { }); },
      // 2) check the code. New accounts may be confirmed as "signup", existing ones as "email": try both.
      verifyEmail: function (email, code) {
        return call("/verify", { type: "email", email: email, token: code }).then(setSession, function (e) {
          if (e.net || e.status === 429) throw e;
          return call("/verify", { type: "signup", email: email, token: code }).then(setSession, function () { throw e; });
        });
      },
      // old accounts (phone + secret code): sign in once, add an email, confirm it with a code. The account id never changes.
      signInWithSecret: function (phone, secret) { return call("/token?grant_type=password", { phone: phone, password: secret }).then(setSession); },
      addEmail: function (email) { if (!sess) return Promise.reject(new Error("not_signed_in")); return call("/user", { email: email }, sess.access_token, "PUT").then(function () { }); },
      verifyEmailChange: function (email, code) {
        return call("/verify", { type: "email_change", email: email, token: code }).then(function (j) { setSession(j); if (!sess.user.email) { sess.user.email = email.toLowerCase(); persist(); } return sess; });
      },
      getToken: function () {
        if (!sess) return Promise.resolve(null);
        if (sess.expires_at - env.now() / 1000 > 60) return Promise.resolve(sess.access_token);
        return refresh().then(function () { return sess ? sess.access_token : null; });
      },
      refresh: refresh,
      logout: function () { var t = sess && sess.access_token; sess = null; persist(); if (t) call("/logout?scope=local", {}, t).then(null, function () { }); }
    };
  }
  var api = { create: create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Auth = create({ cfg: root.ET_CONFIG, fetch: function (u, o) { return root.fetch(u, o); }, storage: root.localStorage, now: Date.now, onSignOut: function () { if (root.Store && root.Sync) root.Sync.reset(); if (root.App) root.App.render(); } });
})(this);
