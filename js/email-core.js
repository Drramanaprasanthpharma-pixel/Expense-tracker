/* Settlement e-mail composition and a duplicate-safe, retrying outbox. Pure logic: the Gmail API call itself is made by native code. */
(function (root) {
  var inr = function (p) { return "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
  var clean = function (s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); };   // blocks header injection
  function settlementEmail(o) {
    var rem = o.previousP - o.paidP, status = rem <= 0 ? "Fully Settled" : "Partially Settled";
    return { subject: "Settlement Payment Recorded – " + inr(o.paidP),
      body: "Hello " + clean(o.payeeName) + ",\n\n" + clean(o.payerName) + " has recorded a settlement payment.\n\nGroup: " + clean(o.groupName) + "\n\nPaid amount: " + inr(o.paidP) + "\n\nPrevious balance: " + inr(o.previousP) +
        "\n\nRemaining balance: " + inr(Math.max(rem, 0)) + "\n\nStatus: " + status + ".\n\nThis is a record entered in Expense Tracker. It does not confirm that money was transferred.\n\nExpense Tracker." };
  }
  var b64url = function (s) { return (typeof Buffer !== "undefined" ? Buffer.from(s, "utf8").toString("base64") : btoa(unescape(encodeURIComponent(s)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  var b64 = function (s) { return typeof Buffer !== "undefined" ? Buffer.from(s, "utf8").toString("base64") : btoa(unescape(encodeURIComponent(s))); };
  // RFC 5322 message, UTF-8 subject (RFC 2047) and body, base64url as the Gmail API expects.
  function rfc822(from, to, subject, body) {
    var raw = ["From: " + clean(from), "To: " + clean(to), "Subject: =?UTF-8?B?" + b64(clean(subject)) + "?=", "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64(body)].join("\r\n");
    return b64url(raw);
  }
  // Outbox: one entry per dedupe key, so saving/retrying the same settlement can never send two e-mails.
  function enqueue(q, item) {
    if (q.some(function (x) { return x.key === item.key; })) return { status: "duplicate" };
    q.push(Object.assign({ state: "pending", tries: 0, nextAt: 0, lastError: null }, item)); return { status: "queued" };
  }
  var due = function (q, now) { return q.filter(function (x) { return x.state === "pending" && x.nextAt <= now; }); };
  function markSent(q, key, now) { var x = q.find(function (y) { return y.key === key; }); if (x) { x.state = "sent"; x.sentAt = now; x.lastError = null; } }
  function markFailed(q, key, err, now, max) {
    var x = q.find(function (y) { return y.key === key; }); if (!x) return;
    x.tries += 1; x.lastError = String(err).slice(0, 200);
    if (x.tries >= (max || 5)) x.state = "failed"; else x.nextAt = now + Math.min(60 * 60 * 1000, 30000 * Math.pow(2, x.tries));   // exponential backoff, max 1 h
  }
  var api = { inr: inr, settlementEmail: settlementEmail, rfc822: rfc822, enqueue: enqueue, due: due, markSent: markSent, markFailed: markFailed };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.EmailCore = api;
})(this);
