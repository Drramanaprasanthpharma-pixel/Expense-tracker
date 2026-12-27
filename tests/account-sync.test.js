// Run: node tests/account-sync.test.js   Accounts: same email on two devices, two people, old groups, upgraded old accounts.
const assert = require("node:assert/strict");
const { create: createSync } = require("../js/sync.js");
const { create: createAuth } = require("../js/auth.js");
const mock = require("./mock-supabase.js");
const cfg = { url: "https://x.supabase.co", key: "sb_publishable_x" };
const mem = () => { const s = {}; return { getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; } }; };

async function device(srv, email, name) {
  const store = { db: { expenses: [], groups: [], gexp: [], sets: [], sync: { snap: {}, seq: {} } }, save() {}, code: () => "ABCD2345" };
  const auth = createAuth({ cfg, fetch: srv.fetch, storage: mem(), now: Date.now });
  if (email) { await auth.sendEmailCode(email, { create: true, data: { full_name: name || "Test User" } }); await auth.verifyEmail(email, "123456"); }
  const sync = createSync({ store, auth, cfg, fetch: srv.fetch });
  return { store, auth, sync };
}
const exp = (id, amount) => ({ id, title: "Item " + id, amount, category: "Food", date: "2026-12-01", type: "expense" });
const grp = (code, id) => ({ id: id || "g1", name: "Flat", desc: "", code, sync: true, members: [{ id: "m1", name: "Arun" }, { id: "m2", name: "Kumar" }] });
const post = (srv, fn, tok, body) => srv.fetch(cfg.url + "/rest/v1/rpc/" + fn, { method: "POST", headers: tok ? { Authorization: "Bearer " + tok } : { apikey: cfg.key }, body: JSON.stringify(body || {}) });

(async () => {
  const srv = mock(), ALICE = "alice@example.com", BOB = "bob@example.com";

  // Alice's phone: personal expenses + a synced group are saved to her account
  const a1 = await device(srv, ALICE, "Alice");
  a1.store.db.expenses.push(exp("e1", 100), exp("e2", 200));
  a1.store.db.groups.push(grp("KMQ7X9ZR")); a1.store.db.gexp.push({ id: "x1", gid: "g1", title: "Rent", amount: 1000, category: "Rent", date: "2026-12-02", paidBy: "m1", split: { m1: 500, m2: 500 }, type: "equal" });
  await a1.sync.run(); assert.equal(a1.sync.status().state, "ok");

  // Same email on a second device = the same account: expenses AND group appear, no code needed
  const a2 = await device(srv, ALICE); await a2.sync.run();
  assert.deepEqual(a2.store.db.expenses.map((x) => x.id).sort(), ["e1", "e2"]);
  assert.equal(a2.store.db.groups.length, 1); assert.equal(a2.store.db.gexp.length, 1); assert.equal(a2.store.db.groups[0].code, "KMQ7X9ZR");
  assert.equal(srv.users.size, 1);                                                  // still one account

  // edits and deletes travel both ways
  a2.store.db.expenses.find((x) => x.id === "e1").amount = 150; a2.store.db.expenses = a2.store.db.expenses.filter((x) => x.id !== "e2"); a2.store.db.expenses.push(exp("e3", 30));
  await a2.sync.run(); await a1.sync.run();
  assert.deepEqual(a1.store.db.expenses.map((x) => x.id + ":" + x.amount).sort(), ["e1:150", "e3:30"]);

  // Bob is a different account: sees none of Alice's data and cannot read her group without joining
  const b = await device(srv, BOB, "Bob"); await b.sync.run();
  assert.equal(b.store.db.expenses.length, 0); assert.equal(b.store.db.groups.length, 0);
  const bobTok = await b.auth.getToken();
  assert.match(await (await post(srv, "et2_pull", bobTok, { p_code: "KMQ7X9ZR", p_since: 0 })).text(), /not_member/);
  assert.match(await (await post(srv, "et2_p_pull", null, { p_since: 0 })).text(), /not_signed_in/);      // the anon key alone gets nothing
  b.store.db.expenses.push(exp("b1", 5));
  const g = await b.sync.join("kmq7x9zr"); assert.equal(g.name, "Flat"); assert.equal(b.store.db.gexp.length, 1);
  await b.sync.run(); await a1.sync.run(); assert.equal(a1.store.db.expenses.some((x) => x.id === "b1"), false);
  await assert.rejects(b.sync.join("ZZZZZZZZ"), /No group found/);

  // profile: name + phone from registration, email from the verified login
  assert.equal((await a1.sync.account()).profile, null);
  await a1.sync.setProfile("Alice Kumar", "+919876543210"); const me = await a2.sync.account();
  assert.deepEqual(me.profile, { name: "Alice Kumar", phone: "+919876543210", email: ALICE }); assert.deepEqual(me.codes, ["KMQ7X9ZR"]); assert.equal(me.email, ALICE);
  await assert.rejects(a1.sync.setProfile("x", "+919876543210"), /bad_name/);
  await assert.rejects(a1.sync.setProfile("Alice", "9876543210"), /bad_phone/);
  await assert.rejects(a1.sync.setProfile("Alice", "+91123"), /bad_phone/);

  // a group made BEFORE accounts existed (old invite-code-only sync) is claimed on first login; nothing is lost
  const old = await device(srv, null); old.sync = createSync({ store: old.store, cfg, fetch: srv.fetch });   // the old app: no login layer, invite code only
  old.store.db.groups.push(grp("LEGACY22", "g9")); await old.sync.run();
  const c = await device(srv, "carol@example.com");
  c.store.db.groups.push(grp("LEGACY22", "g9")); c.store.db.sync = JSON.parse(JSON.stringify(old.store.db.sync));
  c.store.db.gexp.push({ id: "n1", gid: "g9", title: "Tea", amount: 10, category: "Food", date: "2026-12-03", paidBy: "m1", split: { m1: 5, m2: 5 }, type: "equal" });
  await c.sync.run(); assert.equal(c.sync.status().state, "ok"); await old.sync.run(); assert.equal(old.store.db.gexp.some((x) => x.id === "n1"), true);

  // OLD PHONE + SECRET-CODE ACCOUNT: upgrade keeps the same account id, so its stored expenses stay linked; no duplicate account
  const before = srv.users.size, legacyId = srv.addLegacyUser("+919000000001", "my-secret-1", "Ravi", [exp("r1", 11), exp("r2", 22)]);
  assert.equal(srv.users.size, before + 1);
  const r1 = await device(srv, null); await r1.auth.signInWithSecret("+919000000001", "my-secret-1"); await r1.auth.addEmail("ravi@example.com"); await r1.auth.verifyEmailChange("ravi@example.com", "654321");
  assert.equal(r1.auth.user().id, legacyId); r1.store.db.expenses.push(exp("local1", 7));                      // a record that only existed on the phone
  await r1.sync.setProfile("Ravi", "+919000000001"); await r1.sync.run();
  const r2 = await device(srv, null); await r2.auth.sendEmailCode("ravi@example.com", { create: false }); await r2.auth.verifyEmail("ravi@example.com", "123456");   // now: email code only
  assert.equal(r2.auth.user().id, legacyId); await r2.sync.run();
  assert.deepEqual(r2.store.db.expenses.map((x) => x.id).sort(), ["local1", "r1", "r2"]);                         // old records + the phone-only record
  assert.equal(srv.users.size, before + 1);                                                                       // no duplicate account was created
  assert.equal((await r2.sync.account()).profile.email, "ravi@example.com");

  // a device that already held another account's data keeps it and uploads it to the new account (the login screen resets the sync memory, nothing is wiped)
  const d1 = await device(srv, "dave@example.com"); d1.store.db.expenses.push(exp("d1", 1)); await d1.sync.run();
  const e1 = await device(srv, "erin@example.com"); e1.store.db.expenses.push(exp("d1", 1)); e1.store.db.sync = { snap: {}, seq: {} }; await e1.sync.run();
  assert.equal(e1.store.db.expenses.length, 1); const e2 = await device(srv, "erin@example.com"); await e2.sync.run(); assert.equal(e2.store.db.expenses.length, 1);

  // login required but not signed in: nothing is sent
  const out = await device(srv, null); out.sync = createSync({ store: out.store, auth: Object.assign({}, out.auth, { required: () => true, signedIn: () => false }), cfg, fetch: srv.fetch });
  out.store.db.expenses.push(exp("z", 1)); srv.calls.length = 0; await out.sync.run(); assert.equal(srv.calls.length, 0); assert.equal(out.sync.status().state, "off");

  // "Data on this device": pending counts, and a full re-upload repairs a device whose records were never uploaded
  const p1 = await device(srv, "pat@example.com"); p1.store.db.expenses.push(exp("p1", 1), exp("p2", 2));
  assert.equal(p1.sync.pending().personal, 2); await p1.sync.run(); assert.equal(p1.sync.pending().personal, 0);
  p1.store.db.expenses.push(exp("p3", 3)); assert.equal(p1.sync.pending().personal, 1);
  p1.store.db.sync = { snap: {}, seq: {} }; await p1.sync.resync(); assert.equal(p1.sync.pending().personal, 0);
  const p2 = await device(srv, "pat@example.com"); await p2.sync.run(); assert.deepEqual(p2.store.db.expenses.map((x) => x.id).sort(), ["p1", "p2", "p3"]);

  // logging out on a phone does not delete anything from the account
  a1.auth.logout(); a1.sync.reset();
  const a3 = await device(srv, ALICE); await a3.sync.run(); assert.equal(a3.store.db.expenses.length, 2); assert.equal(a3.store.db.groups.length, 1);
  console.log("account sync: all tests passed");
})().catch((e) => { console.error(e); process.exit(1); });

// A server that still has the old phone-verification rule must not lock anyone out; the profile is saved later automatically.
(async () => {
  const o = { profileError: "phone_not_verified" }, srv = mock(o), cfg = { url: "https://x.supabase.co", key: "sb_publishable_x" };
  const store = { db: { expenses: [{ id: "k1", title: "Kept", amount: 5, category: "Food", date: "2026-12-01", type: "expense" }], groups: [], gexp: [], sets: [], sync: { snap: {}, seq: {} }, profile: { name: "Pat", phone: "+919876543210", email: "pat@example.com", unsynced: true } }, save() {}, code: () => "ABCD2345" };
  const auth = createAuth({ cfg, fetch: srv.fetch, storage: mem(), now: Date.now }); await auth.sendEmailCode("pat@example.com", { create: true }); await auth.verifyEmail("pat@example.com", "123456");
  const sync = createSync({ store, auth, cfg, fetch: srv.fetch });
  await sync.run(); assert.equal(sync.status().state, "ok"); assert.equal(store.db.profile.unsynced, true); assert.equal([...srv.personal.values()].length, 1);   // data syncs, profile still pending
  o.profileError = null; await sync.run(); assert.equal(store.db.profile.unsynced, undefined); assert.equal((await sync.account()).profile.name, "Pat");
  console.log("pending-profile retry: passed");
})().catch((e) => { console.error(e); process.exit(1); });
