// Run: node tests/account-sync.test.js   Accounts: same number on two devices, two people, groups made before login.
const assert = require("node:assert/strict");
const { create: createSync } = require("../js/sync.js");
const { create: createAuth } = require("../js/auth.js");
const mock = require("./mock-supabase.js");
const cfg = { url: "https://x.supabase.co", key: "sb_publishable_x" };
const mem = () => { const s = {}; return { getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; } }; };

async function device(srv, phone) {
  const store = { db: { expenses: [], groups: [], gexp: [], sets: [], sync: { snap: {}, seq: {} } }, save() {}, code: () => "ABCD2345" };
  const auth = createAuth({ cfg, fetch: srv.fetch, storage: mem(), now: Date.now });
  if (phone) { await auth.sendOtp(phone); await auth.verify(phone, "123456"); }
  const sync = createSync({ store, auth, cfg, fetch: srv.fetch });
  return { store, auth, sync };
}
const exp = (id, amount) => ({ id, title: "Item " + id, amount, category: "Food", date: "2026-12-01", type: "expense" });
const grp = (code) => ({ id: "g1", name: "Flat", desc: "", code, sync: true, members: [{ id: "m1", name: "Arun" }, { id: "m2", name: "Kumar" }] });

(async () => {
  const srv = mock(), ALICE = "+919876543210", BOB = "+919000000001";

  // Alice's phone: personal expenses + a synced group are saved to her account
  const a1 = await device(srv, ALICE);
  a1.store.db.expenses.push(exp("e1", 100), exp("e2", 200));
  a1.store.db.groups.push(grp("KMQ7X9ZR")); a1.store.db.gexp.push({ id: "x1", gid: "g1", title: "Rent", amount: 1000, category: "Rent", date: "2026-12-02", paidBy: "m1", split: { m1: 500, m2: 500 }, type: "equal" });
  await a1.sync.run(); assert.equal(a1.sync.status().state, "ok");

  // Same number on a second device = the same account: expenses AND group appear, no code needed
  const a2 = await device(srv, ALICE);
  await a2.sync.run();
  assert.deepEqual(a2.store.db.expenses.map((x) => x.id).sort(), ["e1", "e2"]);
  assert.equal(a2.store.db.groups.length, 1); assert.equal(a2.store.db.gexp.length, 1); assert.equal(a2.store.db.groups[0].code, "KMQ7X9ZR");

  // edits and deletes travel both ways
  a2.store.db.expenses.find((x) => x.id === "e1").amount = 150; a2.store.db.expenses = a2.store.db.expenses.filter((x) => x.id !== "e2"); a2.store.db.expenses.push(exp("e3", 30));
  await a2.sync.run(); await a1.sync.run();
  assert.deepEqual(a1.store.db.expenses.map((x) => x.id + ":" + x.amount).sort(), ["e1:150", "e3:30"]);

  // Bob is a different account: sees none of Alice's personal data and cannot read her group without the code
  const b = await device(srv, BOB); await b.sync.run();
  assert.equal(b.store.db.expenses.length, 0); assert.equal(b.store.db.groups.length, 0);
  const bobTok = await b.auth.getToken();
  const direct = await srv.fetch(cfg.url + "/rest/v1/rpc/et2_pull", { method: "POST", headers: { Authorization: "Bearer " + bobTok }, body: JSON.stringify({ p_code: "KMQ7X9ZR", p_since: 0 }) });
  assert.equal(direct.status, 400); assert.match(await direct.text(), /not_member/);
  const noLogin = await srv.fetch(cfg.url + "/rest/v1/rpc/et2_p_pull", { method: "POST", headers: { apikey: cfg.key }, body: JSON.stringify({ p_since: 0 }) });
  assert.match(await noLogin.text(), /not_signed_in/);
  // with the invite code he can join; his own expenses stay private
  b.store.db.expenses.push(exp("b1", 5));
  const g = await b.sync.join("kmq7x9zr"); assert.equal(g.name, "Flat"); assert.equal(b.store.db.gexp.length, 1);
  await b.sync.run(); await a1.sync.run(); assert.equal(a1.store.db.expenses.some((x) => x.id === "b1"), false);
  await assert.rejects(b.sync.join("ZZZZZZZZ"), /No group found/);

  // profile: name is saved once on the account; the phone comes from the verified login
  assert.equal((await a1.sync.account()).profile, null);
  await a1.sync.setName("Arun Kumar"); const me = await a2.sync.account();
  assert.equal(me.profile.name, "Arun Kumar"); assert.equal(me.profile.phone, ALICE); assert.deepEqual(me.codes, ["KMQ7X9ZR"]);
  await assert.rejects(a1.sync.setName("x"), /bad_name/);

  // a group that existed BEFORE login (made with the old invite-code-only sync) is claimed on first login
  const legacy = await device(srv, null); legacy.store.db.groups.push(Object.assign(grp("LEGACY22"), { id: "g9" }));
  await legacy.sync.run();
  const c = await device(srv, "+919000000002");
  c.store.db.groups.push(Object.assign(grp("LEGACY22"), { id: "g9" })); c.store.db.sync = JSON.parse(JSON.stringify(legacy.store.db.sync));
  c.store.db.gexp.push({ id: "n1", gid: "g9", title: "Tea", amount: 10, category: "Food", date: "2026-12-03", paidBy: "m1", split: { m1: 5, m2: 5 }, type: "equal" });
  await c.sync.run(); assert.equal(c.sync.status().state, "ok");
  await legacy.sync.run(); assert.equal(legacy.store.db.gexp.some((x) => x.id === "n1"), true);

  // login required but not signed in: nothing is sent
  const out = await device(srv, null); out.sync = createSync({ store: out.store, auth: Object.assign({}, out.auth, { required: () => true, signedIn: () => false }), cfg, fetch: srv.fetch });
  out.store.db.expenses.push(exp("z", 1)); srv.calls.length = 0; await out.sync.run();
  assert.equal(srv.calls.length, 0); assert.equal(out.sync.status().state, "off");

  // "Data on this device": pending counts, and a full re-upload repairs a device whose records were never uploaded
  const p1 = await device(srv, "+919111111111"); p1.store.db.expenses.push(exp("p1", 1), exp("p2", 2));
  assert.equal(p1.sync.pending().personal, 2); await p1.sync.run(); assert.equal(p1.sync.pending().personal, 0);
  p1.store.db.expenses.push(exp("p3", 3)); assert.equal(p1.sync.pending().personal, 1);
  p1.store.db.sync = { snap: {}, seq: {} };            // simulate a phone that lost track of what it uploaded
  await p1.sync.resync(); assert.equal(p1.sync.pending().personal, 0);
  const p2 = await device(srv, "+919111111111"); await p2.sync.run(); assert.deepEqual(p2.store.db.expenses.map((x) => x.id).sort(), ["p1", "p2", "p3"]);

  // logging out on a phone does not delete anything from the account
  a1.auth.logout(); a1.sync.reset();
  const a3 = await device(srv, ALICE); await a3.sync.run();
  assert.equal(a3.store.db.expenses.length, 2); assert.equal(a3.store.db.groups.length, 1);
  console.log("account sync: all tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
