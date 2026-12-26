/* Phone login (SMS code) through Supabase Auth, plain fetch, no library. One verified phone number = one account.
   Works in the browser and in Node tests. */
(function (root) {
  var KEY = "expense-tracker:auth", PKEY = "expense-tracker:phone-login";
  function create(env) {
    var sess = null, enabled = null, rp = null, cfg = env.cfg || {};
    try { sess = JSON.parse(env.storage.getItem(KEY)); } catch (e) { }
    try { var c = env.storage.getItem(PKEY); enabled = c === "1" ? true : c === "0" ? false : null; } catch (e) { }
    var cfgOk = function () { return !!(cfg.url && cfg.key); };
    var mode = function () { return cfg.phoneLogin === undefined ? "auto" : cfg.phoneLogin; };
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
      var m = String(e && e.message || ""), c = String(e && e.code || "");
      if (e && e.net) return "No connection. Check your internet and try again.";
      if (e && (e.status === 429 || /rate_limit/.test(c))) return "Please wait a minute before asking for another code.";
      if (/otp_expired|otp_invalid|invalid/i.test(c + m) || (e && (e.status === 400 || e.status === 403) && /token|otp|expired/i.test(m))) return "That code is wrong or has expired. Ask for a new one.";
      if (/phone_provider_disabled|otp_disabled|unsupported phone provider|phone.*(signup|login).*disabled/i.test(c + " " + m)) return "Phone login is not switched on for this project yet.";
      if (/sms_send_failed|sending.*(sms|otp)|confirmation otp|to provider/i.test(c + " " + m)) return "The text message could not be sent. While testing, the number must be added as a test number in Supabase (Authentication, Phone, Test phone numbers). Details: " + m;
      if (/phone/i.test(m) && /invalid/i.test(m)) return "That phone number is not valid.";
      return m || "Something went wrong. Please try again.";
    }
    function setSession(j) {
      var u = j.user || {}, ph = String(u.phone || "").replace(/\D/g, "");
      sess = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(env.now() / 1000) + (j.expires_in || 3600), user: { id: u.id, phone: ph ? "+" + ph : "" } };
      persist(); return sess;
    }
    function clear() { var had = !!sess; sess = null; persist(); if (had && env.onSignOut) env.onSignOut(); }
    function refresh() {
      if (rp) return rp;
      if (!sess) return Promise.resolve();
      rp = call("/token?grant_type=refresh_token", { refresh_token: sess.refresh_token }).then(setSession, function (e) { if (e.net) throw e; clear(); }).then(function () { rp = null; }, function (e) { rp = null; throw e; });
      return rp;
    }
    function probe() {   // is the Phone provider switched on in this Supabase project?
      var t = new Promise(function (res) { setTimeout(function () { res(null); }, 4000); });
      var f = env.fetch(base() + "/settings", { headers: headers() }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (j && j.external) { enabled = j.external.phone === true; try { env.storage.setItem(PKEY, enabled ? "1" : "0"); } catch (e) { } }
      }, function () { });
      return Promise.race([f, t]);
    }
    return {
      explain: explain,
      required: function () { if (!cfgOk()) return false; var v = mode(); if (v === true) return true; if (v === false) return false; return enabled === true || !!sess; },
      ready: function () { if (!cfgOk() || mode() !== "auto") return Promise.resolve(); var p = probe(); return enabled === null ? p : Promise.resolve(); },
      signedIn: function () { return !!sess; },
      user: function () { return sess && sess.user; },
      sendOtp: function (phone) { return call("/otp", { phone: phone, channel: "sms" }).then(function () { }); },
      verify: function (phone, code) { return call("/verify", { type: "sms", phone: phone, token: code }).then(setSession); },
      signInWithSecret: function (phone, secret) { return call("/token?grant_type=password", { phone: phone, password: secret }).then(setSession); },
      setSecret: function (secret) { if (!sess) return Promise.reject(new Error("not_signed_in")); return call("/user", { password: secret }, sess.access_token, "PUT").then(function (j) { if (j && j.id) sess.user.id = j.id; persist(); return sess; }); },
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
