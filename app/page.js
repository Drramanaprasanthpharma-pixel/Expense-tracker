"use client";
import { useEffect, useState, useCallback } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { Home, PlusCircle, List, Users, LogOut, Trash2 } from "lucide-react";
import Groups from "./groups";
import { supabase, todayIST, fmtDate, inr } from "@/lib/supabase";

const CATS = ["Food & Groceries","Vegetables & Fruits","Milk & Dairy","Rent","Electricity","Water Bill","Gas","Internet & Mobile","Transportation","Petrol & Diesel","Medical & Healthcare","Education & School Fees","Shopping","Entertainment","Travel","Insurance","EMI & Loans","House Maintenance","Personal Expenses","Other"];
const INCOME = ["Salary","Business Income","Freelance Income","Rental Income","Interest","Other Income"];
const METHODS = ["Cash","UPI","Credit Card","Debit Card","Bank Transfer","Net Banking","Other"];
const COLORS = ["#10b981","#3b82f6","#f59e0b","#ef4444","#8b5cf6","#ec4899","#14b8a6","#f97316"];

function Auth() {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [msg, setMsg] = useState("");
  async function go() {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setMsg(error ? error.message : "");
  }
  return (
    <main className="mx-auto max-w-sm p-6 space-y-3">
      <h1 className="text-2xl font-bold">Smart Expense Tracker</h1>
      <input className="inp" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
      <input className="inp" type="password" placeholder="Password (min 6)" value={password} onChange={e => setPassword(e.target.value)} />
      <button className="btn w-full" onClick={go}>Sign in</button>
      {msg && <p className="text-sm text-red-500">{msg}</p>}
    </main>
  );
}

function Dashboard({ tx }) {
  const today = todayIST(), month = today.slice(0, 7);
  const sum = (f) => tx.filter(f).reduce((s, t) => s + Number(t.amount), 0);
  const stats = [
    ["Today's expenses", sum(t => t.kind === "expense" && t.paid_on === today)],
    ["Today's income", sum(t => t.kind === "income" && t.paid_on === today)],
    ["Month expenses", sum(t => t.kind === "expense" && t.paid_on.startsWith(month))],
    ["Month balance", sum(t => t.kind === "income" && t.paid_on.startsWith(month)) - sum(t => t.kind === "expense" && t.paid_on.startsWith(month))],
  ];
  const byCat = {};
  tx.filter(t => t.kind === "expense" && t.paid_on.startsWith(month)).forEach(t => byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount));
  const data = Object.entries(byCat).map(([name, value]) => ({ name, value }));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">{stats.map(([l, v]) => <div key={l} className="card"><p className="text-xs opacity-70">{l}</p><p className="text-xl font-bold">{inr(v)}</p></div>)}</div>
      <div className="card h-64"><p className="text-sm font-medium">This month by category</p>
        {data.length ? <ResponsiveContainer><PieChart><Pie data={data} dataKey="value" nameKey="name" outerRadius={70}>{data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={inr} /></PieChart></ResponsiveContainer> : <p className="text-sm opacity-60 mt-8">No expenses yet.</p>}</div>
    </div>
  );
}

function AddForm({ family, onSaved }) {
  const [f, setF] = useState({ kind: "expense", amount: "", title: "", category: "Food & Groceries", method: "UPI", scope: "personal", notes: "" });
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save() {
    if (!(Number(f.amount) > 0) || !f.title.trim()) return setErr("Enter a positive amount and a title.");
    setBusy(true); setErr("");
    const now = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" });
    const row = { ...f, amount: Number(f.amount), title: f.title.trim(), paid_on: todayIST(), paid_time: now, family_id: f.scope === "shared" && family ? family.id : null };
    if (f.scope === "shared" && !family) { setBusy(false); return setErr("Create a family first to add shared expenses."); }
    const { error } = await supabase.from("transactions").insert(row);
    setBusy(false);
    if (error) return setErr(error.message);
    setF({ ...f, amount: "", title: "", notes: "" }); onSaved();
  }
  const cats = f.kind === "expense" ? CATS : INCOME;
  return (
    <div className="card space-y-3">
      <div className="flex gap-2">{["expense", "income"].map(k => <button key={k} onClick={() => setF({ ...f, kind: k, category: k === "expense" ? CATS[0] : INCOME[0] })} className={`flex-1 rounded-xl py-2 ${f.kind === k ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-slate-700"}`}>{k === "expense" ? "Expense" : "Income"}</button>)}</div>
      <input className="inp text-2xl" inputMode="decimal" autoFocus placeholder="₹ Amount" value={f.amount} onChange={set("amount")} />
      <input className="inp" placeholder="Title" value={f.title} onChange={set("title")} />
      <select className="inp" value={f.category} onChange={set("category")}>{cats.map(c => <option key={c}>{c}</option>)}</select>
      <div className="flex gap-2"><select className="inp" value={f.method} onChange={set("method")}>{METHODS.map(c => <option key={c}>{c}</option>)}</select>
        <select className="inp" value={f.scope} onChange={set("scope")}><option value="personal">Personal</option><option value="shared">Shared</option></select></div>
      <input className="inp" placeholder="Notes (optional)" value={f.notes} onChange={set("notes")} />
      {err && <p className="text-sm text-red-500">{err}</p>}
      <button className="btn w-full" disabled={busy} onClick={save}>Save</button>
    </div>
  );
}

function Transactions({ tx, uid, onChange }) {
  const [q, setQ] = useState("");
  const rows = tx.filter(t => (t.title + t.category + t.method).toLowerCase().includes(q.toLowerCase()));
  async function del(id) { if (confirm("Delete this transaction?")) { await supabase.from("transactions").delete().eq("id", id); onChange(); } }
  return (
    <div className="space-y-2"><input className="inp" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
      {rows.map(t => <div key={t.id} className="card flex items-center justify-between">
        <div><p className="font-medium">{t.title}</p><p className="text-xs opacity-70">{fmtDate(t.paid_on)} · {t.category} · {t.method}{t.scope === "shared" ? " · Shared" : ""}{t.owner_id !== uid ? " · by member" : ""}</p></div>
        <div className="flex items-center gap-2"><span className={t.kind === "income" ? "text-emerald-600" : ""}>{t.kind === "income" ? "+" : "-"}{inr(t.amount)}</span>
          {t.owner_id === uid && <button onClick={() => del(t.id)}><Trash2 size={16} /></button>}</div></div>)}
    </div>
  );
}

function Family({ family, refresh }) {
  const [name, setName] = useState("");
  if (family) return <div className="card"><p className="font-semibold">{family.name}</p><p className="text-sm opacity-70 mt-1">Shared expenses are now visible to family members. Invitations, roles UI and member limits are the next build step.</p></div>;
  return (<div className="card space-y-2"><p className="font-semibold">Family mode</p>
    <input className="inp" placeholder="Family name" value={name} onChange={e => setName(e.target.value)} />
    <button className="btn" onClick={async () => { if (name.trim()) { await supabase.rpc("create_family", { fname: name.trim() }); refresh(); } }}>Create family</button></div>);
}

export default function App() {
  const [session, setSession] = useState(null), [ready, setReady] = useState(false), [tab, setTab] = useState("home");
  const [tx, setTx] = useState([]), [family, setFamily] = useState(null), [mode, setMode] = useState("individual");
  useEffect(() => { try { const m = localStorage.getItem("expense-mode"); if (m === "group" || m === "individual") setMode(m); } catch {} }, []);
  const pickMode = (m) => { setMode(m); try { localStorage.setItem("expense-mode", m); } catch {} };
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);
  const load = useCallback(async () => {
    const { data } = await supabase.from("transactions").select("*").order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(500);
    setTx(data || []);
    const { data: fam } = await supabase.from("families").select("*").limit(1);
    setFamily(fam?.[0] || null);
  }, []);
  useEffect(() => { if (session) load(); }, [session, load]);
  if (!ready) return null;
  if (!session) return <Auth />;
  const tabs = [["home", Home, "Dashboard"], ["add", PlusCircle, "Add"], ["tx", List, "Transactions"], ["fam", Users, "Family"]];
  return (
    <main className="mx-auto max-w-2xl p-4 pb-24 space-y-4">
      <div className="flex justify-between items-center"><h1 className="text-xl font-bold">₹ Expense Tracker</h1><button onClick={() => supabase.auth.signOut()} aria-label="Sign out"><LogOut size={18} /></button></div>
      <div className="flex gap-2" role="tablist" aria-label="Mode">{[["individual", "Individual"], ["group", "Group"]].map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} onClick={() => pickMode(k)} className={`flex-1 rounded-xl py-2 font-medium ${mode === k ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-slate-700"}`}>{l}</button>)}</div>
      {mode === "group" ? <Groups uid={session.user.id} /> : <>
      {tab === "home" && <Dashboard tx={tx} />}
      {tab === "add" && <AddForm family={family} onSaved={() => { load(); setTab("home"); }} />}
      {tab === "tx" && <Transactions tx={tx} uid={session.user.id} onChange={load} />}
      {tab === "fam" && <Family family={family} refresh={load} />}
      <nav className="fixed bottom-0 inset-x-0 flex justify-around bg-white dark:bg-slate-800 border-t py-2">
        {tabs.map(([k, Icon, l]) => <button key={k} onClick={() => setTab(k)} className={`flex flex-col items-center text-xs ${tab === k ? "text-emerald-600" : ""}`}><Icon size={20} />{l}</button>)}
      </nav>
      </>}
    </main>
  );
}
