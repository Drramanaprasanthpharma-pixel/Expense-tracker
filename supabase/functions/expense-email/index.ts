import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const env = (k: string) => Deno.env.get(k)!;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

Deno.serve(async (req) => {
  const secret = env("WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-webhook-secret") !== secret) return new Response("forbidden", { status: 401 });

  const { type, record } = await req.json();
  // Read the saved row again, so the mail never relies on the request body.
  const { data: e, error } = await db.from("ga_group_expenses").select("*").eq("id", record.id).single();
  if (error) return new Response(error.message, { status: 500 });

  const [group, members, splits] = await Promise.all([
    db.from("ga_groups").select("name").eq("id", e.group_id).single(),
    db.from("ga_group_members").select("user_id").eq("group_id", e.group_id).eq("active", true),
    db.from("ga_expense_splits").select("user_id, share").eq("expense_id", e.id),
  ]);
  const ids = (members.data ?? []).map((m) => m.user_id);
  const { data: people } = await db.from("ga_profiles").select("id, full_name, email").in("id", [...ids, e.paid_by]);
  const payer = people?.find((p) => p.id === e.paid_by)?.full_name ?? "A member";
  const what = type === "UPDATE" ? "Expense updated" : "New expense";

  let sent = 0, failed = 0;
  // One mail per person, so addresses are not shown to each other.
  for (const p of people ?? []) {
    if (!p.email || !ids.includes(p.id)) continue;
    const share = splits.data?.find((s) => s.user_id === p.id)?.share ?? 0;
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env("BREVO_API_KEY"), "content-type": "application/json" },
      body: JSON.stringify({
        sender: { name: "Expense Tracker", email: env("SENDER_EMAIL") },
        to: [{ email: p.email, name: p.full_name }],
        subject: `${what} in ${group.data?.name}: ₹${e.amount}`,
        textContent: `Hi ${p.full_name},\n\n${what} in ${group.data?.name}\n` +
          `Details: ${e.description}\nAmount: ₹${e.amount}\nPaid by: ${payer}\nDate: ${e.spent_on}\nYour share: ₹${share}\n`,
      }),
    });
    if (res.ok) sent++;
    else { failed++; console.error("mail failed", res.status, await res.text()); }
  }
  return Response.json({ sent, failed });
});
