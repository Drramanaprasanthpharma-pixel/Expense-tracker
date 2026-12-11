-- GROUP EXPENSES MIGRATION. Run once in the Supabase SQL editor AFTER schema.sql. Additive: existing tables are untouched.
create table if not exists profiles(id uuid primary key references auth.users on delete cascade, display_name text not null);
insert into profiles(id,display_name) select id, coalesce(raw_user_meta_data->>'name', split_part(email,'@',1)) from auth.users on conflict do nothing;
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1))) on conflict do nothing; return new; end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create table if not exists groups(id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60), description text,
  code text not null unique, member_limit int not null default 4 check (member_limit between 2 and 50),
  created_by uuid not null references auth.users, created_at timestamptz default now());
create table if not exists group_members(group_id uuid references groups on delete cascade, user_id uuid references auth.users on delete cascade,
  role text not null default 'member' check (role in ('admin','member')), joined_at timestamptz default now(), left_at timestamptz,
  primary key(group_id,user_id));
create table if not exists group_expenses(id uuid primary key default gen_random_uuid(), group_id uuid not null references groups on delete cascade,
  title text not null, amount numeric(12,2) not null check (amount>0), category text not null default 'Other',
  paid_by uuid not null references auth.users, spent_on date not null, split_type text not null default 'equal' check (split_type in ('equal','custom')),
  description text, added_by uuid not null references auth.users, client_id uuid, created_at timestamptz default now(), unique(group_id,client_id));
create table if not exists expense_splits(expense_id uuid references group_expenses on delete cascade, user_id uuid references auth.users,
  share numeric(12,2) not null check (share>=0), primary key(expense_id,user_id));
create table if not exists settlements(id uuid primary key default gen_random_uuid(), group_id uuid not null references groups on delete cascade,
  from_user uuid not null references auth.users, to_user uuid not null references auth.users, amount numeric(12,2) not null check (amount>0),
  settled_on date not null, added_by uuid not null references auth.users, client_id uuid, created_at timestamptz default now(),
  check (from_user<>to_user), unique(group_id,client_id));
create index if not exists ge_group_date on group_expenses(group_id,spent_on);
create index if not exists st_group_date on settlements(group_id,settled_on);

create or replace function is_group_member(gid uuid) returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null) $$;
create or replace function is_group_admin(gid uuid) returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null and role='admin') $$;
create or replace function shares_group(uid uuid) returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from group_members a join group_members b on a.group_id=b.group_id
   where a.user_id=auth.uid() and a.left_at is null and b.user_id=uid) $$;

alter table profiles enable row level security; alter table groups enable row level security; alter table group_members enable row level security;
alter table group_expenses enable row level security; alter table expense_splits enable row level security; alter table settlements enable row level security;
-- Reads only; ALL writes go through the security-definer functions below (no insert/update/delete policies = denied).
create policy pr_sel on profiles for select using (id=auth.uid() or shares_group(id));
create policy pr_upd on profiles for update using (id=auth.uid()) with check (id=auth.uid());
create policy gr_sel on groups for select using (is_group_member(id));
create policy gm_sel on group_members for select using (is_group_member(group_id));
create policy ge_sel on group_expenses for select using (is_group_member(group_id));
create policy es_sel on expense_splits for select using (exists(select 1 from group_expenses e where e.id=expense_id and is_group_member(e.group_id)));
create policy se_sel on settlements for select using (is_group_member(group_id));

create or replace function gen_group_code() returns text language plpgsql as $$
declare c text; begin loop c := upper(substr(md5(random()::text||clock_timestamp()::text),1,8));
  exit when not exists(select 1 from groups where code=c); end loop; return c; end $$;

create or replace function create_group(gname text, gdesc text default null, max_members int default 4) returns groups
language plpgsql security definer set search_path=public as $$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into groups(name,description,code,member_limit,created_by) values (trim(gname), nullif(trim(gdesc),''), gen_group_code(), max_members, auth.uid()) returning * into g;
  insert into group_members(group_id,user_id,role) values (g.id,auth.uid(),'admin'); return g; end $$;

create or replace function join_group(gcode text) returns uuid language plpgsql security definer set search_path=public as $$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from groups where code=upper(trim(gcode)) for update;
  if not found then raise exception 'Invalid group code'; end if;
  if exists(select 1 from group_members where group_id=g.id and user_id=auth.uid() and left_at is null) then return g.id; end if;
  if (select count(*) from group_members where group_id=g.id and left_at is null) >= g.member_limit then raise exception 'Group is full'; end if;
  insert into group_members(group_id,user_id) values (g.id,auth.uid()) on conflict (group_id,user_id) do update set left_at=null, joined_at=now(), role='member';
  return g.id; end $$;

create or replace function regenerate_group_code(gid uuid) returns text language plpgsql security definer set search_path=public as $$
declare c text; begin
  if not is_group_admin(gid) then raise exception 'Admin only'; end if;
  c := gen_group_code(); update groups set code=c where id=gid; return c; end $$;

-- Admin removes a member, or a member leaves (uid = self). History is kept; balances still count the person's past entries.
create or replace function remove_member(gid uuid, uid uuid) returns void language plpgsql security definer set search_path=public as $$
declare r text; nxt uuid; begin
  if not (is_group_admin(gid) or uid=auth.uid()) then raise exception 'Not allowed'; end if;
  select role into r from group_members where group_id=gid and user_id=uid and left_at is null;
  if not found then raise exception 'Not a member'; end if;
  update group_members set left_at=now() where group_id=gid and user_id=uid;
  if r='admin' and not exists(select 1 from group_members where group_id=gid and left_at is null and role='admin') then
    select user_id into nxt from group_members where group_id=gid and left_at is null order by joined_at limit 1;
    if nxt is not null then update group_members set role='admin' where group_id=gid and user_id=nxt; end if; end if;
end $$;

-- Equal split is computed in whole paise; leftover paise go to the first members (ordered by id), so shares always sum exactly to the amount.
create or replace function add_group_expense(gid uuid, p_title text, p_amount numeric, p_category text, p_paid_by uuid, p_date date,
  p_split_type text default 'equal', p_desc text default null, p_client uuid default null, p_splits jsonb default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare eid uuid; total bigint; n int; base bigint; rem int; i int := 0; m record; s jsonb; sum_p bigint := 0; begin
  if not is_group_member(gid) then raise exception 'Not a group member'; end if;
  if p_client is not null then select id into eid from group_expenses where group_id=gid and client_id=p_client; if found then return eid; end if; end if;
  if coalesce(trim(p_title),'')='' or p_amount is null or p_amount<=0 then raise exception 'Title and a positive amount are required'; end if;
  if not exists(select 1 from group_members where group_id=gid and user_id=p_paid_by and left_at is null) then raise exception 'Payer must be a current member'; end if;
  total := round(p_amount*100);
  insert into group_expenses(group_id,title,amount,category,paid_by,spent_on,split_type,description,added_by,client_id)
    values (gid,trim(p_title),total/100.0,coalesce(p_category,'Other'),p_paid_by,p_date,p_split_type,nullif(trim(p_desc),''),auth.uid(),p_client) returning id into eid;
  if p_split_type='custom' then
    for s in select * from jsonb_array_elements(coalesce(p_splits,'[]'::jsonb)) loop
      if not exists(select 1 from group_members where group_id=gid and user_id=(s->>'user_id')::uuid and left_at is null) then raise exception 'Split includes a non-member'; end if;
      sum_p := sum_p + round((s->>'share')::numeric*100);
      insert into expense_splits(expense_id,user_id,share) values (eid,(s->>'user_id')::uuid, round((s->>'share')::numeric*100)/100.0);
    end loop;
    if sum_p<>total then raise exception 'Custom shares must add up to the amount'; end if;
  else
    select count(*) into n from group_members where group_id=gid and left_at is null;
    base := total/n; rem := (total % n)::int;
    for m in select user_id from group_members where group_id=gid and left_at is null order by user_id loop
      i := i+1; insert into expense_splits(expense_id,user_id,share) values (eid,m.user_id,(base + case when i<=rem then 1 else 0 end)/100.0);
    end loop;
  end if;
  return eid; end $$;

create or replace function record_settlement(gid uuid, p_from uuid, p_to uuid, p_amount numeric, p_date date, p_client uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare sid uuid; begin
  if not is_group_member(gid) then raise exception 'Not a group member'; end if;
  if p_client is not null then select id into sid from settlements where group_id=gid and client_id=p_client; if found then return sid; end if; end if;
  if p_from=p_to or p_amount is null or p_amount<=0 then raise exception 'Invalid settlement'; end if;
  if (select count(*) from group_members where group_id=gid and left_at is null and user_id in (p_from,p_to))<>2 then raise exception 'Both people must be current members'; end if;
  insert into settlements(group_id,from_user,to_user,amount,settled_on,added_by,client_id) values (gid,p_from,p_to,round(p_amount,2),p_date,auth.uid(),p_client) returning id into sid;
  return sid; end $$;

create or replace function delete_group_entry(kind text, eid uuid) returns void language plpgsql security definer set search_path=public as $$
declare gid uuid; owner uuid; begin
  if kind='expense' then select group_id,added_by into gid,owner from group_expenses where id=eid;
  else select group_id,added_by into gid,owner from settlements where id=eid; end if;
  if gid is null or not is_group_member(gid) or not (owner=auth.uid() or is_group_admin(gid)) then raise exception 'Not allowed'; end if;
  if kind='expense' then delete from group_expenses where id=eid; else delete from settlements where id=eid; end if; end $$;

revoke all on function create_group, join_group, regenerate_group_code, remove_member, add_group_expense, record_settlement, delete_group_entry from public;
grant execute on function create_group, join_group, regenerate_group_code, remove_member, add_group_expense, record_settlement, delete_group_entry to authenticated;

-- Hardening: Supabase grants EXECUTE to anon by default, so revoke it explicitly. Signed-in users keep the RPCs and the RLS helper functions.
revoke execute on function
  create_group(text,text,int), join_group(text), regenerate_group_code(uuid), remove_member(uuid,uuid),
  add_group_expense(uuid,text,numeric,text,uuid,date,text,text,uuid,jsonb),
  record_settlement(uuid,uuid,uuid,numeric,date,uuid), delete_group_entry(text,uuid),
  is_group_member(uuid), is_group_admin(uuid), shares_group(uuid)
from anon, public;
revoke execute on function handle_new_user() from anon, authenticated, public;
alter function gen_group_code() set search_path = public;
revoke execute on function gen_group_code() from anon, authenticated, public;
