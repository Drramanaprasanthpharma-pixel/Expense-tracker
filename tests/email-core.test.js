// Run: node tests/email-core.test.js
const assert = require("node:assert/strict"); const E = require("../js/email-core.js");
const m = E.settlementEmail({ payerName: "Arun", payeeName: "Kumar", groupName: "Friends Trip", paidP: 60000, previousP: 100000 });
assert.equal(m.subject, "Settlement Payment Recorded – ₹600");
for (const t of ["Hello Kumar,", "Arun has recorded a settlement payment.", "Group: Friends Trip", "Paid amount: ₹600", "Previous balance: ₹1,000", "Remaining balance: ₹400", "Status: Partially Settled."]) assert.ok(m.body.includes(t), t);
assert.ok(E.settlementEmail({ payerName: "A", payeeName: "K", groupName: "G", paidP: 100000, previousP: 100000 }).body.includes("Status: Fully Settled."));
const raw = Buffer.from(E.rfc822("a@x.com", "k@x.com\r\nBcc: evil@x.com", m.subject, m.body).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
assert.ok(!/^Bcc:/mi.test(raw), "header injection blocked"); assert.ok(raw.includes("To: k@x.com Bcc: evil@x.com"));
const subj = /Subject: =\?UTF-8\?B\?(.+?)\?=/.exec(raw)[1]; assert.equal(Buffer.from(subj, "base64").toString(), m.subject);
const q = []; assert.equal(E.enqueue(q, { key: "settlement:s1:k@x.com", to: "k@x.com" }).status, "queued"); assert.equal(E.enqueue(q, { key: "settlement:s1:k@x.com" }).status, "duplicate"); assert.equal(q.length, 1);
assert.equal(E.due(q, 0).length, 1); E.markFailed(q, "settlement:s1:k@x.com", "offline", 1000); assert.equal(q[0].state, "pending"); assert.equal(E.due(q, 1000).length, 0); assert.equal(E.due(q, 1000 + 60000).length, 1);
for (let i = 0; i < 6; i++) E.markFailed(q, "settlement:s1:k@x.com", "x", 5000); assert.equal(q[0].state, "failed");
const q2 = []; E.enqueue(q2, { key: "k" }); E.markSent(q2, "k", 1); assert.equal(E.due(q2, 99).length, 0); assert.equal(E.enqueue(q2, { key: "k" }).status, "duplicate");
console.log("email-core: all tests passed");
