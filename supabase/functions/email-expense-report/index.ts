import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const rupees = (n: number) => "INR " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const safe = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in to request a report." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail = Deno.env.get("REPORT_FROM_EMAIL");
  if (!url || !anonKey || !serviceKey) return json({ error: "Report service is not configured." }, 503);
  if (!resendKey || !fromEmail) return json({
    error: "Email delivery is not configured yet. Add RESEND_API_KEY and REPORT_FROM_EMAIL to Supabase Edge Function secrets.",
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

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ink = rgb(0.08, 0.13, 0.22), muted = rgb(0.38, 0.43, 0.50), green = rgb(0.02, 0.58, 0.40);
    let y = 800;
    const line = (text: string, size = 10, isBold = false, color = ink) => {
      if (y < 48) return;
      page.drawText(text.slice(0, 105), { x: 42, y, size, font: isBold ? bold : font, color });
      y -= size + 7;
    };
    line("EXPENSE TRACKER", 19, true, green);
    line("Expense report", 15, true);
    line("Prepared for: " + profileName, 10, true);
    line("Email: " + recipient, 9, false, muted);
    line("Generated: " + new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " (IST)", 9, false, muted);
    y -= 8;
    line("SUMMARY", 12, true, green);
    line("Total recorded group expenses: " + rupees(totalExpense), 10, true);
    line("Expenses paid by you: " + rupees(paidByMe), 10);
    line("Your allocated shares: " + rupees(shareForMe), 10);
    line("Settlements paid: " + rupees(settledPaid) + " | received: " + rupees(settledReceived), 10);
    line("Net position (positive means you are ahead): " + rupees(netBalance), 10, true);
    y -= 8;
    line("GROUP BREAKDOWN", 12, true, green);
    if (!groups.length) line("You are not currently an active member of any group.", 10, false, muted);
    for (const group of groups) {
      const ge = expenses.filter(e => e.group_id === group.id);
      const gt = ge.reduce((n, e) => n + Number(e.amount || 0), 0);
      line(String(group.name) + " — " + ge.length + " expenses — " + rupees(gt), 10, true);
    }
    y -= 8;
    line("EXPENSE DETAILS", 12, true, green);
    if (!expenses.length) line("No group expenses recorded yet.", 10, false, muted);
    for (const e of expenses) {
      line(String(e.spent_on) + " | " + String(groupName.get(e.group_id) || "Group") + " | " + rupees(Number(e.amount)), 9, true);
      line(String(e.description || "Expense") + " (" + String(e.category || "Other") + ")" +
        (e.paid_by === user.id ? " — paid by you" : " — paid by another member"), 9, false, muted);
      const mine = (byExpense.get(e.id) || []).find(s => s.user_id === user.id);
      if (mine) line("Your share: " + rupees(Number(mine.share)), 8, false, muted);
    }
    y -= 8;
    line("SETTLEMENT HISTORY", 12, true, green);
    if (!settlements.length) line("No settlements recorded.", 9, false, muted);
    for (const s of settlements) {
      line(String(s.settled_on) + " | " + String(groupName.get(s.group_id) || "Group") + " | " + rupees(Number(s.amount)) +
        (s.from_user === user.id ? " paid by you" : s.to_user === user.id ? " received by you" : ""), 9);
    }
    line("This report includes group records visible to your active memberships.", 8, false, muted);
    const pdfBytes = await pdf.save();
    const summary = [
      "Total recorded group expenses: " + rupees(totalExpense),
      "Expenses paid by you: " + rupees(paidByMe),
      "Your allocated shares: " + rupees(shareForMe),
      "Settlements paid: " + rupees(settledPaid),
      "Settlements received: " + rupees(settledReceived),
      "Net position: " + rupees(netBalance),
      "Active groups: " + groups.length,
      "Expense entries: " + expenses.length,
    ];
    const html = "<h2>Your Expense Tracker report</h2><p>Hello " + safe(profileName) + ",</p><p>Your requested report is attached as a PDF.</p><ul>" +
      summary.map(x => "<li>" + safe(x) + "</li>").join("") + "</ul><p>Generated securely from your Expense Tracker account.</p>";
    const mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipient],
        subject: "Your Expense Tracker report",
        html,
        text: "Your Expense Tracker report is attached.\n\n" + summary.join("\n"),
        attachments: [{ filename: "expense-report.pdf", content: base64(pdfBytes) }],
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
