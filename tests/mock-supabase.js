// In-memory stand-in for Supabase Auth (email one-time codes, plus the old phone + secret-code accounts) and the functions in
// supabase/setup.sql + setup-login.sql + setup-email-login.sql.
module.exports = function mockSupabase(opts) {
  opts = opts || {};
  const users = new Map(), byEmail = new Map(), byPhone = new Map(), otps = new Map(), changes = new Map(), access = new Map(), refresh = new Map();
  const profiles = new Map(), members = new Set(), rows = new Map(), personal = new Map(), emails = []; let seq = 0, n = 0;
  const calls = [], T = { now: () => Math.floor(Date.now() / 1000), ttl: 3600 };
  const res = (status, j) => ({ ok: status < 400, status, text: async () => (j === undefined ? "" : JSON.stringify(j)), json: async () => j });
  const err = (m) => res(400, { message: m });
  const newUser = (o) => { const id = "u-" + (users.size + 1); users.set(id, Object.assign({ id, email: "", phone: "", password: null, meta: {} }, o)); if (o.email) byEmail.set(o.email, id); if (o.phone) byPhone.set(o.phone, id); return id; };
  const session = (uid) => { const u = users.get(uid), a = "at-" + ++n, r = "rt-" + n; access.set(a, uid); refresh.set(r, uid); return { access_token: a, refresh_token: r, expires_in: T.ttl, expires_at: T.now() + T.ttl, user: { id: uid, email: u.email, phone: u.phone.replace(/\D/g, ""), user_metadata: u.meta } }; };
  const hasGroup = (c) => rows.has(c + "|group|group");
  async function fetch(url, o) {
    o = o || {}; const path = url.split(".supabase.co")[1] || url, body = o.body ? JSON.parse(o.body) : {}, h = o.headers || {}, method = o.method || "GET";
    calls.push(path.split("?")[0]);
    if (path === "/auth/v1/otp") {
      const em = String(body.email || "").toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return res(400, { error_code: "email_address_invalid", msg: "Email address is invalid" });
      if (opts.rateLimit) return res(429, { error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" });
      if (opts.notAuthorized) return res(400, { error_code: "email_address_not_authorized", msg: "Email address not authorized" });
      if (opts.smtpFails) return res(500, { error_code: "unexpected_failure", msg: "Error sending magic link email" });
      if (!byEmail.has(em)) {
        if (!body.create_user) return res(422, { error_code: "otp_disabled", msg: "Signups not allowed for otp" });
        if (opts.requireDisplayName && !(body.data && body.data.display_name)) return res(500, { error_code: "unexpected_failure", msg: "Database error saving new user" });
        newUser({ email: em, meta: body.data || {} });
      }
      otps.set(em, "123456"); emails.push({ to: em, code: "123456" }); return res(200, {});
    }
    if (path === "/auth/v1/verify") {
      const em = String(body.email || "").toLowerCase();
      if (body.type === "email_change") { const c = changes.get(em); if (!c || c.code !== body.token) return res(403, { error_code: "otp_expired", msg: "Token has expired or is invalid" }); users.get(c.uid).email = em; byEmail.set(em, c.uid); changes.delete(em); return res(200, session(c.uid)); }
      if (opts.signupOnly && body.type === "email") return res(403, { error_code: "otp_expired", msg: "Token has expired or is invalid" });
      if (!["email", "signup"].includes(body.type) || otps.get(em) !== body.token) return res(403, { error_code: "otp_expired", msg: "Token has expired or is invalid" });
      otps.delete(em); return res(200, session(byEmail.get(em)));
    }
    if (path === "/auth/v1/user" && method === "PUT") {
      const uid = access.get((h.Authorization || "").replace("Bearer ", "")); if (!uid) return err("not_signed_in");
      const em = String(body.email || "").toLowerCase(); if (byEmail.has(em) && byEmail.get(em) !== uid) return res(422, { error_code: "email_exists", msg: "A user with this email address has already been registered" });
      changes.set(em, { uid, code: "654321" }); emails.push({ to: em, code: "654321" }); return res(200, { id: uid });
    }
    if (path === "/auth/v1/token?grant_type=password") { const uid = byPhone.get(body.phone), u = users.get(uid); if (!u || u.password !== body.password) return res(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }); return res(200, session(uid)); }
    if (path.startsWith("/auth/v1/token")) { const uid = refresh.get(body.refresh_token); if (!uid) return res(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }); refresh.delete(body.refresh_token); return res(200, session(uid)); }
    if (path.startsWith("/auth/v1/logout")) return res(204);
    // ---- database functions
    const fn = path.split("/rpc/")[1], b = body, tok = (h.Authorization || "").replace("Bearer ", ""), uid = access.get(tok);
    if (/^et2_/.test(fn)) {
      if (!uid) return err("not_signed_in");
      if (opts.expired && opts.expired.has(tok)) return res(401, { message: "JWT expired" });
      const member = (c) => members.has(uid + "|" + c), u = users.get(uid);
      if (fn === "et2_me") { const p = profiles.get(uid); return res(200, { email: u.email || null, codes: [...members].filter((k) => k.startsWith(uid + "|")).map((k) => k.split("|")[1]), profile: p ? { name: p.name, phone: p.phone, email: u.email || null } : null }); }
      if (fn === "et2_set_profile") {
        if (opts.profileError) return err(opts.profileError);
        const nm = String(b.p_name || "").trim(); if (nm.length < 2 || nm.length > 40) return err("bad_name");
        const ph = b.p_phone != null ? String(b.p_phone).trim() : (u.phone ? "+" + u.phone.replace(/\D/g, "") : null); if (!ph || !/^\+[1-9][0-9]{6,14}$/.test(ph)) return err("bad_phone");
        profiles.set(uid, { name: nm, phone: ph, email: u.email }); return res(200);
      }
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
  // an account made by the old phone + secret-code login, with a profile and expenses already stored
  const addLegacyUser = (phone, password, name, expenses) => {
    const id = newUser({ phone: phone.replace(/\D/g, ""), password }); byPhone.set(phone, id); users.get(id).phone = phone.replace(/\D/g, "");
    if (name) profiles.set(id, { name, phone, email: null });
    (expenses || []).forEach((x) => personal.set(id + "|exp|" + x.id, { kind: "exp", id: x.id, data: x, del: false, seq: ++seq })); return id;
  };
  return { fetch, calls, T, users, byEmail, emails, profiles, members, rows, personal, addLegacyUser, expire: (tok) => { (opts.expired = opts.expired || new Set()).add(tok); } };
};
