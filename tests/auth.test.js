// Run: node tests/auth.test.js   Email-code login client against the mock Supabase.
const assert = require("node:assert/strict");
const { create } = require("../js/auth.js");
const mock = require("./mock-supabase.js");
const mem = () => { const s = {}; return { getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; }, s }; };
const cfg = { url: "https://x.supabase.co", key: "sb_publishable_x" };
(async () => {
  let srv = mock(), storage = mem(), now = Date.now(), signedOut = 0;
  const mk = (o) => create({ cfg: Object.assign({}, cfg, o && o.cfg), fetch: (o && o.fetch) || srv.fetch, storage: (o && o.storage) || storage, now: () => now, onSignOut: () => signedOut++ });
  let A = mk();

  // accounts are mandatory once Supabase is configured; the app stays local without it
  assert.equal(A.required(), true); assert.equal(mk({ cfg: { login: false } }).required(), false);
  assert.equal(create({ cfg: {}, fetch: srv.fetch, storage: mem(), now: () => now }).required(), false);
  assert.equal(A.validEmail("a@b.co"), true); assert.equal(A.validEmail("a@b"), false); assert.equal(A.validEmail("not an email"), false); assert.equal(A.validEmail(""), false);

  // logging in with an email that has no account says to register first
  await assert.rejects(A.sendEmailCode("new@example.com", { create: false }), (e) => /register first/.test(A.explain(e)));
  await assert.rejects(A.sendEmailCode("nonsense", { create: true }), (e) => /valid email/.test(A.explain(e)));

  // register: code is emailed, wrong code rejected, right code signs in; name/phone travel as metadata
  await A.sendEmailCode("arun@example.com", { create: true, data: { full_name: "Arun Kumar", display_name: "Arun Kumar", phone: "+919876543210" } });
  assert.deepEqual(srv.emails.at(-1), { to: "arun@example.com", code: "123456" });
  await assert.rejects(A.verifyEmail("arun@example.com", "000000"), (e) => /wrong or has expired/.test(A.explain(e)));
  assert.equal(A.signedIn(), false);
  await A.verifyEmail("arun@example.com", "123456");
  assert.equal(A.signedIn(), true); assert.equal(A.user().email, "arun@example.com"); assert.equal(A.user().name, "Arun Kumar"); assert.equal(A.user().phone, "+919876543210");
  const uid = A.user().id; assert.equal(mk().signedIn(), true);                                  // session survives a reload

  // the same email always gives the same account, so no duplicates are created
  const B = mk({ storage: mem() }); await B.sendEmailCode("ARUN@example.com", { create: false }); await B.verifyEmail("arun@example.com", "123456");
  assert.equal(B.user().id, uid); assert.equal(srv.users.size, 1);
  await B.sendEmailCode("arun@example.com", { create: true, data: { full_name: "Someone Else" } }); await B.verifyEmail("arun@example.com", "123456"); assert.equal(srv.users.size, 1);

  // some Supabase versions only accept the "signup" type for a brand-new account: the client retries
  const s2 = mock({ signupOnly: true }), C = create({ cfg, fetch: s2.fetch, storage: mem(), now: () => now });
  await C.sendEmailCode("c@example.com", { create: true }); await C.verifyEmail("c@example.com", "123456"); assert.equal(C.signedIn(), true);

  // token refresh near expiry; sign-out when the refresh token is rejected
  const t1 = await A.getToken(); now += 3600 * 1000; const t2 = await A.getToken(); assert.notEqual(t1, t2); assert.equal(A.signedIn(), true);
  const bad = storage; bad.setItem("expense-tracker:auth", JSON.stringify({ access_token: "x", refresh_token: "revoked", expires_at: 1, user: { id: uid, email: "arun@example.com" } }));
  const R = mk(); assert.equal(await R.getToken(), null); assert.equal(R.signedIn(), false); assert.equal(signedOut, 1);

  // upgrade an old phone + secret-code account: same account id, email added and verified with a code
  srv = mock(); const legacy = srv.addLegacyUser("+919000000001", "my-secret-1", "Ravi", [{ id: "x1" }]);
  const U = create({ cfg, fetch: srv.fetch, storage: mem(), now: () => now });
  await assert.rejects(U.signInWithSecret("+919000000001", "wrong"), (e) => /incorrect/.test(U.explain(e)));
  await U.signInWithSecret("+919000000001", "my-secret-1"); assert.equal(U.user().id, legacy); assert.equal(U.user().email, "");
  await U.addEmail("ravi@example.com"); assert.deepEqual(srv.emails.at(-1), { to: "ravi@example.com", code: "654321" });
  await assert.rejects(U.verifyEmailChange("ravi@example.com", "111111"), (e) => /wrong or has expired/.test(U.explain(e)));
  await U.verifyEmailChange("ravi@example.com", "654321"); assert.equal(U.user().email, "ravi@example.com"); assert.equal(U.user().id, legacy);
  const V = create({ cfg, fetch: srv.fetch, storage: mem(), now: () => now });                                  // from now on: email code only
  await V.sendEmailCode("ravi@example.com", { create: false }); await V.verifyEmail("ravi@example.com", "123456");
  assert.equal(V.user().id, legacy); assert.equal(srv.users.size, 1);
  const W = create({ cfg, fetch: srv.fetch, storage: mem(), now: () => now }); await W.sendEmailCode("other@example.com", { create: true }); await W.verifyEmail("other@example.com", "123456");
  await assert.rejects(W.addEmail("ravi@example.com"), (e) => /already registered/.test(W.explain(e)));

  // friendly messages for the problems people will really hit
  const t = (opts, email) => { const s = mock(opts), c = create({ cfg, fetch: s.fetch, storage: mem(), now: () => now }); return c.sendEmailCode(email || "z@example.com", { create: true }).then(() => null, (e) => c.explain(e)); };
  assert.match(await t({ rateLimit: true }), /wait a minute/);
  assert.match(await t({ notAuthorized: true }), /SMTP/);
  assert.match(await t({ smtpFails: true }), /could not be sent.*Error sending magic link email/);
  assert.match(await t({ requireDisplayName: true }), /database rule.*Database error saving new user/);
  const down = create({ cfg, fetch: async () => { throw new TypeError("offline"); }, storage: mem(), now: () => now }); await assert.rejects(down.sendEmailCode("a@b.co", {}), (e) => e.net === true && /No connection/.test(down.explain(e)));

  // logout clears the session
  const L2 = create({ cfg, fetch: mock().fetch, storage: mem(), now: () => now }); await L2.sendEmailCode("q@example.com", { create: true }); await L2.verifyEmail("q@example.com", "123456"); L2.logout(); assert.equal(L2.signedIn(), false);
  console.log("auth: all tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
