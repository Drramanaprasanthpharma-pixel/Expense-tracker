"use client";
import { useEffect, useState, useCallback } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { Trash2, Copy, RefreshCw, UserMinus, ArrowLeft } from "lucide-react";
import { supabase, todayIST, fmtDate, inr } from "@/lib/supabase";
import { toP, fromP, equalSplitP, computeBalances, suggestSettlements, monthStats } from "@/lib/groups";

const GCATS = ["Food", "Groceries", "Rent", "Electricity", "Water", "Travel", "Other"];
const COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"];
const uuid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (Math.random() * 16) >> (c / 4)).toString(16)));

export default function Groups({ uid }) {
  const [list, setList] = useState([]), [sel, setSel] = useState(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: "", desc: "", max: 4, code: "" });
  const load = useCallback(async () => {
    const { data } = await supabase.from("group_members").select("role, groups(*)").eq("user_id", uid).is("left_at", null);
    setList((data || []).filter((r) => r.groups).map((r) => ({ ...r.groups, role: r.role })));
  }, [uid]);
  useEffect(() => { load(); }, [load]);
  async function run(fn) { setBusy(true); setErr(""); const { error } = await fn(); setBusy(false); if (error) setErr(error.message); else { await load(); } return !error; }
  async function create() {
    if (!f.name.trim()) return setErr("Enter a group name.");
    const max = Math.max(2, Math.min(50, Number(f.max) || 4));
    const ok = await run(() => supabase.rpc("create_group", { gname: f.name, gdesc: f.desc, max_members: max }));
    if (ok) setF({ ...f, name: "", desc: "" });
  }
  async function join() {
    if (!f.code.trim()) return setErr("Enter the group code.");
    const ok = await run(() => supabase.rpc("join_group", { gcode: f.code }));
    if (ok) setF({ ...f, code: "" });
  }
  const g = list.find((x) => x.id === sel);
  if (g) return <GroupView g={g} uid={uid} back={() => { setSel(null); load(); }} />;
  return (
    <div className="space-y-4">
      <div className="card space-y-2"><p className="font-semibold">Create a group</p>
        <input className="inp" placeholder="Group name (e.g. Room 101)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="inp" placeholder="Description (optional)" value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} />
        <div className="flex gap-2 items-center"><label className="text-sm opacity-70 whitespace-nowrap">Members</label><input className="inp" type="number" min="2" max="50" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></div>
        <button className="btn w-full" disabled={busy} onClick={create}>Create group</button></div>
      <div className="card space-y-2"><p className="font-semibold">Join with a code</p>
        <input className="inp uppercase" placeholder="Group code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        <button className="btn w-full" disabled={busy} onClick={join}>Join group</button></div>
      {err && <p className="text-sm text-red-500">{err}</p>}
      <p className="font-semibold">Your groups</p>
      {list.length === 0 && <p className="text-sm opacity-60">You are not in any group yet.</p>}
      {list.map((x) => <button key={x.id} onClick={() => setSel(x.id)} className="card w-full text-left"><p className="font-medium">{x.name}</p><p className="text-xs opacity-70">Code {x.code} · {x.role}</p></button>)}
    </div>
  );
}

function GroupView({ g, uid, back }) {
  const admin = g.role === "admin";
  const [members, setMembers] = useState([]), [names, setNames] = useState({}), [exp, setExp] = useState([]), [sets, setSets] = useState([]);
  const [month, setMonth] = useState(todayIST().slice(0, 7)), [adding, setAdding] = useState(false), [err, setErr] = useState(""), [code, setCode] = useState(g.code);
  const load = useCallback(async () => {
    const [m, e, s] = await Promise.all([
      supabase.from("group_members").select("user_id, role, left_at").eq("group_id", g.id),
      supabase.from("group_expenses").select("*, expense_splits(user_id, share)").eq("group_id", g.id).order("spent_on", { ascending: false }).order("created_at", { ascending: false }),
      supabase.from("settlements").select("*").eq("group_id", g.id).order("settled_on", { ascending: false }).order("created_at", { ascending: false }),
    ]);
    setMembers(m.data || []); setExp(e.data || []); setSets(s.data || []);
    const { data: p } = await supabase.from("profiles").select("id, display_name");
    setNames(Object.fromEntries((p || []).map((x) => [x.id, x.display_name])));
  }, [g.id]);
  useEffect(() => { load(); }, [load]);
  const nm = (id) => (id === uid ? "You" : names[id] || "Member");
  const active = members.filter((m) => !m.left_at);
  const allIds = [...new Set([...active.map((m) => m.user_id), ...exp.flatMap((e) => [e.paid_by, ...(e.expense_splits || []).map((s) => s.user_id)]), ...sets.flatMap((s) => [s.from_user, s.to_user])])];
  const bal = computeBalances(allIds, exp, sets, month), sug = suggestSettlements(bal);
  const ms = monthStats(exp, month), perHead = active.length ? ms.total / active.length : 0;
  const mShare = computeBalances(allIds, exp.filter((e) => e.spent_on.startsWith(month)), []);
  const months = [...new Set([todayIST().slice(0, 7), ...exp.map((e) => e.spent_on.slice(0, 7)), ...sets.map((s) => s.settled_on.slice(0, 7))])].sort().reverse();
  const cat = Object.entries(ms.byCat).map(([name, v]) => ({ name, value: fromP(v) }));
  async function rpc(name, args) { setErr(""); const { error } = await supabase.rpc(name, args); if (error) setErr(error.message); else await load(); return !error; }
  const tone = (b) => (b > 0 ? "text-emerald-600" : b < 0 ? "text-red-500" : "text-blue-500");
  const hist = [...exp.map((e) => ({ ...e, t: "expense", d: e.spent_on })), ...sets.map((s) => ({ ...s, t: "settlement", d: s.settled_on }))].filter((x) => x.d.startsWith(month)).sort((a, b) => (a.d < b.d ? 1 : -1));
  return (
    <div className="space-y-4">
      <button className="flex items-center gap-1 text-sm" onClick={back}><ArrowLeft size={16} /> All groups</button>
      <div className="card space-y-1"><p className="text-lg font-bold">{g.name}</p>{g.description && <p className="text-sm opacity-70">{g.description}</p>}
        <div className="flex items-center gap-2 text-sm">Code <b>{code}</b>
          <button aria-label="Copy code" onClick={() => navigator.clipboard?.writeText(code)}><Copy size={14} /></button>
          {admin && <button aria-label="New code" onClick={async () => { const { data, error } = await supabase.rpc("regenerate_group_code", { gid: g.id }); if (error) setErr(error.message); else setCode(data); }}><RefreshCw size={14} /></button>}</div>
        <div className="grid grid-cols-3 gap-2 pt-2 text-center"><div><p className="text-xs opacity-70">Month total</p><p className="font-bold">{inr(fromP(ms.total))}</p></div>
          <div><p className="text-xs opacity-70">Members</p><p className="font-bold">{active.length}/{g.member_limit}</p></div>
          <div><p className="text-xs opacity-70">Per person</p><p className="font-bold">{inr(fromP(Math.round(perHead)))}</p></div></div></div>
      <select className="inp" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m}>{m}</option>)}</select>
      <div className="grid grid-cols-2 gap-3">{allIds.map((id) => { const r = bal[id], left = !active.some((m) => m.user_id === id); return (
        <div key={id} className="card"><p className="text-sm font-medium">{nm(id)}{left ? " (left)" : ""}</p>
          <p className={`text-lg font-bold ${tone(r.balance)}`}>{r.balance > 0 ? "Gets " : r.balance < 0 ? "Owes " : "Settled "}{r.balance ? inr(fromP(Math.abs(r.balance))) : ""}</p>
          <p className="text-xs opacity-70">Paid {inr(fromP(ms.byPayer[id] || 0))} · Share {inr(fromP(mShare[id]?.share || 0))}</p>
          {admin && !left && <button className="mt-1 text-xs opacity-70 flex items-center gap-1" onClick={() => rpc("remove_member", { gid: g.id, uid: id })}><UserMinus size={12} /> Remove</button>}
          {!admin && id === uid && <button className="mt-1 text-xs opacity-70" onClick={async () => { if (await rpc("remove_member", { gid: g.id, uid })) back(); }}>Leave group</button>}</div>); })}</div>
      <div className="card space-y-2"><p className="text-sm font-medium">Who pays whom (outstanding up to {month})</p>
        {sug.length === 0 && <p className="text-sm text-blue-500">Everyone is settled.</p>}
        {sug.map((s, i) => <div key={i} className="flex justify-between items-center text-sm"><span>{nm(s.from)} → {nm(s.to)}: <b>{inr(fromP(s.amountP))}</b></span>
          <button className="rounded-lg bg-slate-200 dark:bg-slate-700 px-2 py-1 text-xs" onClick={() => rpc("record_settlement", { gid: g.id, p_from: s.from, p_to: s.to, p_amount: fromP(s.amountP), p_date: todayIST(), p_client: uuid() })}>Mark paid</button></div>)}</div>
      <div className="card h-64"><p className="text-sm font-medium">{month} by category</p>
        {cat.length ? <ResponsiveContainer><PieChart><Pie data={cat} dataKey="value" nameKey="name" outerRadius={70}>{cat.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={inr} /></PieChart></ResponsiveContainer> : <p className="text-sm opacity-60 mt-8">No expenses this month.</p>}</div>
      <div className="card space-y-1"><p className="text-sm font-medium">Spending by member</p>
        {allIds.map((id) => <div key={id} className="text-xs"><div className="flex justify-between"><span>{nm(id)}</span><span>{inr(fromP(ms.byPayer[id] || 0))}</span></div>
          <div className="h-2 rounded bg-slate-200 dark:bg-slate-700"><div className="h-2 rounded bg-emerald-500" style={{ width: `${ms.total ? ((ms.byPayer[id] || 0) / ms.total) * 100 : 0}%` }} /></div></div>)}</div>
      {err && <p className="text-sm text-red-500">{err}</p>}
      <button className="btn w-full" onClick={() => setAdding(!adding)}>{adding ? "Close" : "Add expense"}</button>
      {adding && <ExpenseForm g={g} active={active} nm={nm} uid={uid} onSave={async (a) => { const ok = await rpc("add_group_expense", a); if (ok) setAdding(false); return ok; }} />}
      <p className="font-semibold">History · {month}</p>
      {hist.length === 0 && <p className="text-sm opacity-60">Nothing recorded this month.</p>}
      {hist.map((x) => <div key={x.t + x.id} className="card flex justify-between items-center"><div>
        <p className="font-medium">{x.t === "expense" ? x.title : `${nm(x.from_user)} paid ${nm(x.to_user)}`}</p>
        <p className="text-xs opacity-70">{fmtDate(x.d)} · {x.t === "expense" ? `${x.category} · paid by ${nm(x.paid_by)} · ${x.split_type}` : "Settlement"} · added by {nm(x.added_by)}</p></div>
        <div className="flex items-center gap-2"><span className={x.t === "settlement" ? "text-blue-500" : ""}>{inr(x.amount)}</span>
          {(x.added_by === uid || admin) && <button aria-label="Delete" onClick={() => rpc("delete_group_entry", { kind: x.t, eid: x.id })}><Trash2 size={16} /></button>}</div></div>)}
    </div>
  );
}

function ExpenseForm({ g, active, nm, uid, onSave }) {
  const [f, setF] = useState({ title: "", amount: "", category: "Groceries", paid_by: uid, date: todayIST(), split: "equal", desc: "" });
  const [shares, setShares] = useState({}), [err, setErr] = useState(""), [cid, setCid] = useState(uuid), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const total = toP(f.amount), used = active.reduce((s, m) => s + toP(shares[m.user_id]), 0);
  async function save() {
    if (!(total > 0) || !f.title.trim()) return setErr("Enter a title and a positive amount.");
    if (f.split === "custom" && used !== total) return setErr(`Custom shares add up to ${inr(fromP(used))}; they must equal ${inr(fromP(total))}.`);
    setBusy(true); setErr("");
    const splits = f.split === "custom" ? active.map((m) => ({ user_id: m.user_id, share: Number(shares[m.user_id] || 0) })) : null;
    const ok = await onSave({ gid: g.id, p_title: f.title, p_amount: fromP(total), p_category: f.category, p_paid_by: f.paid_by, p_date: f.date, p_split_type: f.split, p_desc: f.desc, p_client: cid, p_splits: splits });
    setBusy(false); if (ok) setCid(uuid()); else setErr("Could not save. See the message above.");
  }
  const eq = total > 0 && active.length ? equalSplitP(total, active.map((m) => m.user_id)) : null;
  return (
    <div className="card space-y-2">
      <input className="inp" placeholder="Expense title" value={f.title} onChange={set("title")} />
      <input className="inp text-xl" inputMode="decimal" placeholder="₹ Amount" value={f.amount} onChange={set("amount")} />
      <div className="flex gap-2"><select className="inp" value={f.category} onChange={set("category")}>{GCATS.map((c) => <option key={c}>{c}</option>)}</select>
        <input className="inp" type="date" value={f.date} onChange={set("date")} /></div>
      <select className="inp" value={f.paid_by} onChange={set("paid_by")}>{active.map((m) => <option key={m.user_id} value={m.user_id}>Paid by {nm(m.user_id)}</option>)}</select>
      <div className="flex gap-2">{["equal", "custom"].map((k) => <button key={k} onClick={() => setF({ ...f, split: k })} className={`flex-1 rounded-xl py-2 ${f.split === k ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-slate-700"}`}>{k === "equal" ? "Equal split" : "Custom split"}</button>)}</div>
      {f.split === "equal" && eq && <p className="text-xs opacity-70">{active.map((m) => `${nm(m.user_id)} ${inr(fromP(eq[m.user_id]))}`).join(" · ")}</p>}
      {f.split === "custom" && active.map((m) => <div key={m.user_id} className="flex items-center gap-2"><span className="w-24 text-sm">{nm(m.user_id)}</span>
        <input className="inp" inputMode="decimal" placeholder="₹ share" value={shares[m.user_id] || ""} onChange={(e) => setShares({ ...shares, [m.user_id]: e.target.value })} /></div>)}
      <input className="inp" placeholder="Description (optional)" value={f.desc} onChange={set("desc")} />
      {err && <p className="text-sm text-red-500">{err}</p>}
      <button className="btn w-full" disabled={busy} onClick={save}>Save expense</button>
    </div>
  );
}
