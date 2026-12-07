-- Run in Supabase SQL editor. Timezone handling: dates stored as IST calendar dates.
create table families(id uuid primary key default gen_random_uuid(), name text not null,
  created_by uuid not null default auth.uid() references auth.users, created_at timestamptz default now());
create table family_members(family_id uuid references families on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null default 'member' check (role in ('admin','member','viewer')),
  primary key(family_id,user_id));
create table categories(id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users, name text not null, unique(owner_id,name));
create table transactions(id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users,
  family_id uuid references families on delete set null,
  kind text not null check (kind in ('expense','income')),
  amount numeric(12,2) not null check (amount>0), title text not null, category text not null default 'Other',
  paid_on date not null default (now() at time zone 'Asia/Kolkata')::date, paid_time time,
  method text not null default 'UPI', scope text not null default 'personal' check (scope in ('personal','shared')),
  notes text, created_at timestamptz default now());
create index on transactions(owner_id,paid_on); create index on transactions(family_id,paid_on);
create table budgets(id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users, family_id uuid references families,
  category text, monthly_limit numeric(12,2) not null check (monthly_limit>0));

create function is_member(fid uuid) returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from family_members where family_id=fid and user_id=auth.uid()) $$;
create function member_role(fid uuid) returns text language sql security definer stable set search_path=public as
$$ select role from family_members where family_id=fid and user_id=auth.uid() $$;
create function create_family(fname text) returns uuid language plpgsql security definer set search_path=public as $$
declare fid uuid; begin
  insert into families(name,created_by) values (fname,auth.uid()) returning id into fid;
  insert into family_members values (fid,auth.uid(),'admin'); return fid; end $$;

alter table families enable row level security; alter table family_members enable row level security;
alter table categories enable row level security; alter table transactions enable row level security;
alter table budgets enable row level security;
create policy fam_sel on families for select using (is_member(id));
create policy fm_sel on family_members for select using (is_member(family_id));
create policy fm_adm on family_members for all using (member_role(family_id)='admin') with check (member_role(family_id)='admin');
create policy cat_own on categories for all using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy tx_sel on transactions for select using (owner_id=auth.uid() or (scope='shared' and family_id is not null and is_member(family_id)));
create policy tx_ins on transactions for insert with check (owner_id=auth.uid() and (family_id is null or member_role(family_id) in ('admin','member')));
create policy tx_upd on transactions for update using (owner_id=auth.uid() or member_role(family_id)='admin') with check (owner_id=auth.uid() or member_role(family_id)='admin');
create policy tx_del on transactions for delete using (owner_id=auth.uid() or member_role(family_id)='admin');
create policy bud_own on budgets for all using (owner_id=auth.uid() or (family_id is not null and is_member(family_id)))
  with check (owner_id=auth.uid());
