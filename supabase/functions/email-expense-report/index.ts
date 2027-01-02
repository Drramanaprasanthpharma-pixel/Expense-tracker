import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const rupees = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in to request a report." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  const fromEmail = Deno.env.get("REPORT_FROM_EMAIL");
  if (!url || !anonKey || !serviceKey) return json({ error: "Report service is not configured." }, 503);
  if (!brevoKey || !fromEmail) return json({
    error: "Email delivery is not configured yet. Add BREVO_API_KEY and REPORT_FROM_EMAIL to Supabase Edge Function secrets.",
    setup_required: true,
  }, 503);

  try {
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Your session expired. Sign in again." }, 401);
    const recipient = String(user.email || "").trim().toLowerCase();
    if (!recipient) return json({ error: "Add and verify an email address in Profile before requesting a report." }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const requestBody = await req.json().catch(() => ({}));
    if (requestBody.group_id || requestBody.expense_date) {
      const groupId = String(requestBody.group_id || "");
      const expenseDate = String(requestBody.expense_date || "");
      if (!groupId || !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) return json({ error: "Choose a group and valid expense date." }, 400);
      const { data: member, error: memberError } = await admin.from("ga_group_members").select("user_id").eq("group_id", groupId).eq("user_id", user.id).eq("active", true).maybeSingle();
      if (memberError) throw memberError; if (!member) return json({ error: "You must be an active group member." }, 403);
      const [gr, mr, er] = await Promise.all([admin.from("ga_groups").select("id,name").eq("id", groupId).maybeSingle(), admin.from("ga_group_members").select("user_id,ga_profiles(full_name,email)").eq("group_id", groupId).eq("active", true), admin.from("ga_group_expenses").select("id,paid_by,amount,category,description,spent_on").eq("group_id", groupId).eq("spent_on", expenseDate).order("id")]);
      if (gr.error) throw gr.error; if (mr.error) throw mr.error; if (er.error) throw er.error; if (!gr.data) return json({ error: "Group not found." }, 404);
      const recipients = (mr.data || []).map((m: any) => ({ email: String(m.ga_profiles?.email || "").trim().toLowerCase(), name: String(m.ga_profiles?.full_name || "Group member") })).filter((m: any) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email));
      if (!recipients.length) return json({ error: "No active group members have a valid email address." }, 400);
      const expenses = er.data || []; const total = expenses.reduce((n: number, e: any) => n + Number(e.amount || 0), 0);
      // Include former members so their past payments still show a name.
      const everyone = await admin.from("ga_group_members").select("user_id,ga_profiles(full_name)").eq("group_id", groupId);
      if (everyone.error) throw everyone.error;
      const names = new Map((everyone.data || []).map((m: any) => [m.user_id, String(m.ga_profiles?.full_name || "Group member")]));
      const lines = ["GROUP EXPENSE REPORT", "", "Group: " + gr.data.name, "Expense date: " + expenseDate, "Total: " + rupees(total), "Number of expenses: " + expenses.length, ""];
      expenses.forEach((e: any, i: number) => lines.push((i + 1) + ". " + String(e.description || "Expense") + " - " + rupees(Number(e.amount)), "   " + String(e.category || "Other") + " | Paid by " + (names.get(e.paid_by) || "Group member")));
      if (!expenses.length) lines.push("No expenses were recorded for this date.");
      const textContent = lines.join("\n");
      const failed: string[] = [];
      for (const r of recipients) { const sent = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": brevoKey, "Content-Type": "application/json" }, body: JSON.stringify({ sender: { email: fromEmail }, to: [{ email: r.email, name: r.name }], subject: "Group expense report - " + gr.data.name + " - " + expenseDate, textContent }) }); if (!sent.ok) { console.error("Brevo error", sent.status, await sent.text()); failed.push(r.email); } }
      if (failed.length) return json({ error: "Some emails could not be sent.", sent_count: recipients.length - failed.length, failed_count: failed.length }, 502);
      return json({ success: true, recipient_count: recipients.length, expense_count: expenses.length, expense_date: expenseDate });
    }
    const { data: profile, error: profileError } = await admin.from("ga_profiles")
      .select("full_name,email").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;

    const { data: memberships, error: memberError } = await admin.from("ga_group_members")
      .select("group_id").eq("user_id", user.id).eq("active", true);
    if (memberError) throw memberError;
    const groupIds = [...new Set((memberships || []).map((m: { group_id: string }) => m.group_id))];
    let groups: any[] = [], expenses: any[] = [], splits: any[] = [], settlements: any[] = [];
    if (groupIds.length) {
      const [g, e, st] = await Promise.all([
        admin.from("ga_groups").select("id,name").in("id", groupIds).order("name"),
        admin.from("ga_group_expenses").select("id,group_id,paid_by,amount,category,description,spent_on").in("group_id", groupIds).order("spent_on", { ascending: false }),
        admin.from("ga_settlements").select("group_id,from_user,to_user,amount,settled_on").in("group_id", groupIds).order("settled_on", { ascending: false }),
      ]);
      if (g.error) throw g.error; if (e.error) throw e.error; if (st.error) throw st.error;
      groups = g.data || []; expenses = e.data || []; settlements = st.data || [];
      const expenseIds = expenses.map(x => x.id);
      if (expenseIds.length) {
        const { data, error } = await admin.from("ga_expense_splits").select("expense_id,user_id,share").in("expense_id", expenseIds);
        if (error) throw error;
        splits = data || [];
      }
    }

    const groupName = new Map(groups.map(g => [g.id, g.name]));
    const profileName = String(profile?.full_name || user.user_metadata?.full_name || "Expense Tracker user");
    const byExpense = new Map<string, any[]>();
    for (const s of splits) byExpense.set(s.expense_id, [...(byExpense.get(s.expense_id) || []), s]);
    const totalExpense = expenses.reduce((n, e) => n + Number(e.amount || 0), 0);
    const paidByMe = expenses.filter(e => e.paid_by === user.id).reduce((n, e) => n + Number(e.amount || 0), 0);
    const shareForMe = splits.filter(s => s.user_id === user.id).reduce((n, s) => n + Number(s.share || 0), 0);
    const paidByMeAmount = paidByMe;
    const settledPaid = settlements.filter(s => s.from_user === user.id).reduce((n, s) => n + Number(s.amount || 0), 0);
    const settledReceived = settlements.filter(s => s.to_user === user.id).reduce((n, s) => n + Number(s.amount || 0), 0);
    const netBalance = paidByMeAmount - shareForMe + settledPaid - settledReceived;

    const lines = [
      "EXPENSE REPORT", "",
      "Prepared for: " + profileName,
      "Generated: " + new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " (IST)", "",
      "SUMMARY",
      "Total recorded group expenses: " + rupees(totalExpense),
      "Expenses paid by you: " + rupees(paidByMe),
      "Your allocated shares: " + rupees(shareForMe),
      "Settlements paid: " + rupees(settledPaid),
      "Settlements received: " + rupees(settledReceived),
      "Net position (positive means you are ahead): " + rupees(netBalance), "",
      "GROUP BREAKDOWN",
    ];
    if (!groups.length) lines.push("You are not currently an active member of any group.");
    for (const group of groups) {
      const ge = expenses.filter(e => e.group_id === group.id);
      lines.push(group.name + " - " + ge.length + " expenses - " + rupees(ge.reduce((n, e) => n + Number(e.amount || 0), 0)));
    }
    lines.push("", "EXPENSE DETAILS");
    if (!expenses.length) lines.push("No group expenses recorded yet.");
    for (const e of expenses) {
      lines.push(e.spent_on + " | " + (groupName.get(e.group_id) || "Group") + " | " + rupees(Number(e.amount)),
        "   " + (e.description || "Expense") + " (" + (e.category || "Other") + ")" + (e.paid_by === user.id ? " - paid by you" : " - paid by another member"));
      const mine = (byExpense.get(e.id) || []).find(s => s.user_id === user.id);
      if (mine) lines.push("   Your share: " + rupees(Number(mine.share)));
    }
    lines.push("", "SETTLEMENT HISTORY");
    if (!settlements.length) lines.push("No settlements recorded.");
    for (const s of settlements) {
      lines.push(s.settled_on + " | " + (groupName.get(s.group_id) || "Group") + " | " + rupees(Number(s.amount)) +
        (s.from_user === user.id ? " paid by you" : s.to_user === user.id ? " received by you" : ""));
    }
    const mail = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey, "Content-Type": "application/json", "accept": "application/json" },
      body: JSON.stringify({
        sender: { email: fromEmail },
        to: [{ email: recipient }],
        subject: "Your Expense Tracker report",
        textContent: lines.join("\n"),
      }),
    });
    const mailResult = await mail.json().catch(() => ({}));
    if (!mail.ok) {
      console.error("Report email provider error", mail.status, mailResult);
      return json({ error: "The report was prepared, but the email provider could not send it. Check the email provider configuration and try again." }, 502);
    }
    return json({ success: true, email: recipient, expense_count: expenses.length, group_count: groups.length });
  } catch (error) {
    console.error("Expense report failed", error);
    return json({ error: "Could not generate your expense report. Please try again." }, 500);
  }
});
