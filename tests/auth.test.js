// Run: node tests/auth.test.js   Phone-login client against the mock Supabase.
const assert = require("node:assert/strict");
const { create } = require("../js/auth.js");
const mock = require("./mock-supabase.js");
const mem = () => { const s = {}; return { getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; }, s }; };
const cfg = { url: "https://x.supabase.co", key: "sb_publishable_x" };
(async () => {
  const srv = mock(), storage = mem(); let signedOut = 0, now = Date.now();
  const mk = (o) => create({ cfg: Object.assign({}, cfg, o && o.cfg), fetch: (o && o.fetch) || srv.fetch, storage: (o && o.storage) || storage, now: () => now, onSignOut: () => signedOut++ });
  let A = mk();
  // login required only when the Phone provider is on (auto), and the answer is remembered
  assert.equal(A.required(), false); await A.ready(); assert.equal(A.required(), true);
  assert.equal(mk().required(), true);                                   // cached for the next page load
  assert.equal(mk({ cfg: { phoneLogin: false } }).required(), false);
  assert.equal(mk({ cfg: { phoneLogin: true }, storage: mem() }).required(), true);
  assert.equal(create({ cfg: {}, fetch: srv.fetch, storage: mem(), now: () => now }).required(), false);   // no Supabase config = no login
  const off = mk({ fetch: mock({ phoneEnabled: false }).fetch, storage: mem() }); await off.ready(); assert.equal(off.required(), false);

  // send code, wrong code, right code
  await A.sendOtp("+919876543210");
  await assert.rejects(A.verify("+919876543210", "000000"), (e) => /wrong or has expired/.test(A.explain(e)));
  assert.equal(A.signedIn(), false);
  await A.verify("+919876543210", "123456");
  assert.equal(A.signedIn(), true); assert.equal(A.user().phone, "+919876543210"); const uid = A.user().id;
  await A.setSecret("safe-secret-2026");
  assert.equal(srv.passwords.get(uid), "safe-secret-2026"); // mock represents the Auth password store
  const passwordLogin = mk({ storage: mem() });
  await passwordLogin.signInWithSecret("+919876543210", "safe-secret-2026");
  assert.equal(passwordLogin.user().id, uid);
  await assert.rejects(mk({ storage: mem() }).signInWithSecret("+919876543210", "wrong-secret"), (e) => /invalid_credentials/.test(e.code));
  assert.equal(mk().signedIn(), true);                                   // session survives a reload

  // the same number always gives the same account
  const B = mk({ storage: mem() }); await B.sendOtp("+919876543210"); await B.verify("+919876543210", "123456"); assert.equal(B.user().id, uid);
  const C = mk({ storage: mem() }); await C.sendOtp("+919000000001"); await C.verify("+919000000001", "123456"); assert.notEqual(C.user().id, uid);

  // token refresh near expiry, and sign-out when the refresh token is rejected
  const t1 = await A.getToken(); now += 3600 * 1000;
  const t2 = await A.getToken(); assert.notEqual(t1, t2); assert.equal(A.signedIn(), true);
  A = mk({ storage: (() => { const s = mem(); s.setItem("expense-tracker:auth", JSON.stringify({ access_token: "x", refresh_token: "revoked", expires_at: 1, user: { id: "u-1", phone: "+91" } })); return s; })() });
  assert.equal(await A.getToken(), null); assert.equal(A.signedIn(), false); assert.equal(signedOut, 1);

  // friendly errors
  assert.match(mk().explain({ status: 429, code: "over_sms_send_rate_limit", message: "x" }), /wait a minute/);
  assert.match(mk().explain({ net: true, message: "No connection" }), /No connection/);
  const rl = mk({ fetch: mock({ rateLimit: true }).fetch, storage: mem() }); await assert.rejects(rl.sendOtp("+919876543210"), (e) => /wait a minute/.test(rl.explain(e)));
  const sf = mk({ fetch: mock({ smsFails: true }).fetch, storage: mem() }); await assert.rejects(sf.sendOtp("+919876543210"), (e) => /could not be sent/.test(sf.explain(e)));
  const down = mk({ fetch: async () => { throw new TypeError("offline"); }, storage: mem() }); await assert.rejects(down.sendOtp("+919876543210"), (e) => e.net === true);

  // a failed SMS must not be reported as "phone login is off" (the message contains the word "provider")
  const a2 = mk({ storage: mem() });
  assert.match(a2.explain({ status: 500, code: "", message: "Error sending confirmation OTP to provider: Authenticate" }), /could not be sent.*test number/);
  assert.match(a2.explain({ status: 400, code: "phone_provider_disabled", message: "Unsupported phone provider" }), /not switched on/);

  // logout clears the session
  const L = mk({ storage: mem() }); await L.sendOtp("+919876543210"); await L.verify("+919876543210", "123456"); L.logout(); assert.equal(L.signedIn(), false);
  console.log("auth: all tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
