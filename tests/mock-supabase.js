// In-memory stand-in for Supabase Auth (phone OTP) and the functions in supabase/setup.sql + setup-login.sql.
module.exports = function mockSupabase(opts) {
  opts = opts || {};
  const users = new Map(), otps = new Map(), passwords = new Map(), access = new Map(), refresh = new Map();   // phone->user, phone->code, token->uid
  const profiles = new Map(), members = new Set(), rows = new Map(), personal = new Map(); let seq = 0, n = 0;
  const calls = [], T = { now: () => Math.floor(Date.now() / 1000), ttl: 3600 };
  const res = (status, j) => ({ ok: status < 400, status, text: async () => (j === undefined ? "" : JSON.stringify(j)), json: async () => j });
  const err = (m) => res(400, { message: m });
  const session = (uid, phone) => { const a = "at-" + ++n, r = "rt-" + n; access.set(a, uid); refresh.set(r, { uid, phone }); return { access_token: a, refresh_token: r, expires_in: T.ttl, expires_at: T.now() + T.ttl, user: { id: uid, phone: phone.replace(/\D/g, "") } }; };
  const hasGroup = (c) => rows.has(c + "|group|group");
  async function fetch(url, o) {
    o = o || {}; const path = url.split(".supabase.co")[1] || url, body = o.body ? JSON.parse(o.body) : {}, h = o.headers || {};
    calls.push(path.split("?")[0]);
    if (path === "/auth/v1/settings") return res(200, { external: { phone: opts.phoneEnabled !== false } });
    if (path === "/auth/v1/otp") {
      if (opts.rateLimit) return res(429, { error_code: "over_sms_send_rate_limit", msg: "rate limit" });
      if (opts.smsFails) return res(500, { error_code: "sms_send_failed", msg: "Error sending sms" });
      otps.set(body.phone, "123456"); return res(200, {});
    }
    if (path === "/auth/v1/verify") {
      if (otps.get(body.phone) !== body.token) return res(403, { error_code: "otp_expired", msg: "Token has expired or is invalid" });
      otps.delete(body.phone); if (!users.has(body.phone)) users.set(body.phone, "u-" + (users.size + 1));
      return res(200, session(users.get(body.phone), body.phone));
    }
    if (path === "/auth/v1/token?grant_type=password") { const uid = users.get(body.phone); if (!uid || passwords.get(uid) !== body.password) return res(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }); return res(200, session(uid, body.phone)); }
    if (path === "/auth/v1/user" && h.Authorization) { const uid = access.get(h.Authorization.replace("Bearer ", "")); if (!uid) return err("not_signed_in"); passwords.set(uid, body.password); const ph = [...users].find(([, id]) => id === uid)[0]; return res(200, { id: uid, phone: ph }); }
    if (path.startsWith("/auth/v1/token")) { const r = refresh.get(body.refresh_token); if (!r) return res(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }); refresh.delete(body.refresh_token); return res(200, session(r.uid, r.phone)); }
    if (path.startsWith("/auth/v1/logout")) return res(204);
    // ---- database functions
    const fn = path.split("/rpc/")[1], b = body, tok = (h.Authorization || "").replace("Bearer ", ""), uid = access.get(tok);
    if (/^et2_/.test(fn)) {
      if (!uid) return err("not_signed_in");
      if (tok && access.has(tok) && opts.expired && opts.expired.has(tok)) return res(401, { message: "JWT expired" });
      const member = (c) => members.has(uid + "|" + c);
      if (fn === "et2_me") return res(200, { profile: profiles.get(uid) || null, codes: [...members].filter((k) => k.startsWith(uid + "|")).map((k) => k.split("|")[1]) });
      if (fn === "et2_set_profile") { if (String(b.p_name).trim().length < 2) return err("bad_name"); const ph = [...users].find(([, id]) => id === uid)[0]; profiles.set(uid, { name: b.p_name.trim(), phone: ph }); return res(200); }
      if (fn === "et2_create") { if (hasGroup(b.p_code)) return err("code_taken"); rows.set(b.p_code + "|group|group", { kind: "group", id: "group", data: b.p_data, del: false, seq: ++seq }); members.add(uid + "|" + b.p_code); return res(200); }
      if (fn === "et2_join") { const g = rows.get(b.p_code + "|group|group"); if (!g || g.del) return err("no_group"); members.add(uid + "|" + b.p_code); return res(200); }
      if (fn === "et2_leave") { members.delete(uid + "|" + b.p_code); return res(200); }
      if (fn === "et2_push" || fn === "et2_pull") {
        if (!member(b.p_code)) return err("not_member"); if (!hasGroup(b.p_code)) return err("no_group");
        if (fn === "et2_push") { for (const r of b.p_rows) { const k = b.p_code + "|" + r.kind + "|" + r.id, old = rows.get(k); if (old && old.kind === "group" && old.del) continue; rows.set(k, { kind: r.kind, id: r.id, data: JSON.parse(JSON.stringify(r.data)), del: !!r.del, seq: ++seq }); } return res(200); }
        return res(200, [...rows.entries()].filter(([k, r]) => k.startsWith(b.p_code + "|") && r.seq > b.p_since).map(([, r]) => r).sort((x, y) => x.seq - y.seq));
      }
      if (fn === "et2_p_push") { for (const r of b.p_rows) personal.set(uid + "|" + r.kind + "|" + r.id, { kind: r.kind, id: r.id, data: JSON.parse(JSON.stringify(r.data)), del: !!r.del, seq: ++seq }); return res(200); }
      if (fn === "et2_p_pull") return res(200, [...personal.entries()].filter(([k, r]) => k.startsWith(uid + "|") && r.seq > b.p_since).map(([, r]) => r).sort((x, y) => x.seq - y.seq));
    }
    // v1 (anyone with the anon key + invite code)
    if (fn === "et_create") { if (hasGroup(b.p_code)) return err("code_taken"); rows.set(b.p_code + "|group|group", { kind: "group", id: "group", data: b.p_data, del: false, seq: ++seq }); return res(200); }
    if (!hasGroup(b.p_code)) return err("no_group");
    if (fn === "et_push") { for (const r of b.p_rows) rows.set(b.p_code + "|" + r.kind + "|" + r.id, { kind: r.kind, id: r.id, data: JSON.parse(JSON.stringify(r.data)), del: !!r.del, seq: ++seq }); return res(200); }
    if (fn === "et_pull") return res(200, [...rows.entries()].filter(([k, r]) => k.startsWith(b.p_code + "|") && r.seq > b.p_since).map(([, r]) => r).sort((x, y) => x.seq - y.seq));
    return err("unknown_function " + fn);
  }
  return { fetch, calls, T, otps, users, passwords, profiles, members, personal, expire: (tok) => { (opts.expired = opts.expired || new Set()).add(tok); } };
};
