-- Objects that existed before the recorded history. Built from the live schema.
set check_function_bodies = off;

create extension if not exists pg_stat_statements with schema extensions;

create extension if not exists pgcrypto with schema extensions;

create extension if not exists supabase_vault with schema vault;

create extension if not exists "uuid-ossp" with schema extensions;

create sequence if not exists public.et_seq;

create table public.et_members (
  user_id uuid not null,
  code text not null,
  joined_at timestamp with time zone default now() not null
);

create table public.et_personal (
  user_id uuid not null,
  kind text not null,
  id text not null,
  data jsonb,
  del boolean default false not null,
  seq bigint default nextval('public.et_seq'::regclass) not null,
  updated_at timestamp with time zone default now() not null
);

create table public.et_profiles (
  user_id uuid not null,
  name text not null,
  phone text not null,
  updated_at timestamp with time zone default now() not null,
  email text
);

create table public.et_rows (
  code text not null,
  kind text not null,
  id text not null,
  data jsonb,
  del boolean default false not null,
  seq bigint default nextval('public.et_seq'::regclass) not null,
  updated_at timestamp with time zone default now() not null
);

create table public.expense_splits (
  expense_id uuid not null,
  user_id uuid not null,
  share numeric(12,2) not null
);

create table public.group_expenses (
  id uuid default gen_random_uuid() not null,
  group_id uuid not null,
  title text not null,
  amount numeric(12,2) not null,
  category text default 'Other'::text not null,
  paid_by uuid not null,
  spent_on date not null,
  split_type text default 'equal'::text not null,
  description text,
  added_by uuid not null,
  client_id uuid,
  created_at timestamp with time zone default now()
);

create table public.group_members (
  group_id uuid not null,
  user_id uuid not null,
  role text default 'member'::text not null,
  joined_at timestamp with time zone default now(),
  left_at timestamp with time zone
);

create table public.groups (
  id uuid default gen_random_uuid() not null,
  name text not null,
  description text,
  code text not null,
  member_limit integer default 4 not null,
  created_by uuid not null,
  created_at timestamp with time zone default now()
);

create table public.profiles (
  id uuid not null,
  display_name text not null
);

create table public.settlements (
  id uuid default gen_random_uuid() not null,
  group_id uuid not null,
  from_user uuid not null,
  to_user uuid not null,
  amount numeric(12,2) not null,
  settled_on date not null,
  added_by uuid not null,
  client_id uuid,
  created_at timestamp with time zone default now()
);

CREATE OR REPLACE FUNCTION public.add_group_expense(gid uuid, p_title text, p_amount numeric, p_category text, p_paid_by uuid, p_date date, p_split_type text DEFAULT 'equal'::text, p_desc text DEFAULT NULL::text, p_client uuid DEFAULT NULL::uuid, p_splits jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  return eid; end $function$
;

CREATE OR REPLACE FUNCTION public.create_group(gname text, gdesc text DEFAULT NULL::text, max_members integer DEFAULT 4)
 RETURNS public.groups
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into groups(name,description,code,member_limit,created_by) values (trim(gname), nullif(trim(gdesc),''), gen_group_code(), max_members, auth.uid()) returning * into g;
  insert into group_members(group_id,user_id,role) values (g.id,auth.uid(),'admin'); return g; end $function$
;

CREATE OR REPLACE FUNCTION public.create_shared_group(p_name text, p_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_group public.groups%rowtype; v_code text;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if length(trim(coalesce(p_name,''))) not between 1 and 60 then raise exception 'Group name must be 1 to 60 characters.'; end if;
 loop
   v_code := upper(substr(encode(gen_random_bytes(6),'hex'),1,6));
   exit when not exists(select 1 from public.groups where code=v_code);
 end loop;
 insert into public.groups(name,description,code,member_limit,created_by)
 values(trim(p_name),nullif(trim(coalesce(p_description,'')),''),v_code,50,auth.uid())
 returning * into v_group;
 insert into public.group_members(group_id,user_id,role) values(v_group.id,auth.uid(),'admin');
 return jsonb_build_object('id',v_group.id,'name',v_group.name,'description',v_group.description,'code',v_group.code);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.delete_group_entry(kind text, eid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare gid uuid; owner uuid; begin
  if kind='expense' then select group_id,added_by into gid,owner from group_expenses where id=eid;
  else select group_id,added_by into gid,owner from settlements where id=eid; end if;
  if gid is null or not is_group_member(gid) or not (owner=auth.uid() or is_group_admin(gid)) then raise exception 'Not allowed'; end if;
  if kind='expense' then delete from group_expenses where id=eid; else delete from settlements where id=eid; end if; end $function$
;

CREATE OR REPLACE FUNCTION public.et2_create(p_code text, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_join(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group' and not e.del) then raise exception 'no_group'; end if;
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_leave(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  delete from et_members m where m.user_id = v and m.code = p_code;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_me()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                declare v uuid := auth.uid(); p et_profiles; c jsonb; em text;
                begin
                  if v is null then raise exception 'not_signed_in'; end if;
                    select * into p from et_profiles where user_id = v;
                      select lower(u.email) into em from auth.users u where u.id = v;
                        select coalesce(jsonb_agg(m.code order by m.joined_at), '[]'::jsonb) into c from et_members m where m.user_id = v;
                          return jsonb_build_object('email', em, 'codes', c,
                              'profile', case when p.user_id is null then null else jsonb_build_object('name', p.name, 'phone', p.phone, 'email', em) end);
                              end $function$
;

CREATE OR REPLACE FUNCTION public.et2_p_pull(p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_personal r
    where r.user_id = v and r.seq > p_since order by r.seq limit 1000;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_p_push(p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_personal (user_id, kind, id, data, del)
  select v, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (user_id, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now();
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_pull(p_code text, p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_rows r
    where r.code = p_code and r.seq > p_since order by r.seq limit 1000;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_push(p_code text, p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_rows (code, kind, id, data, del)
  select p_code, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (code, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now()
    where not (et_rows.kind = 'group' and et_rows.del);
end $function$
;

CREATE OR REPLACE FUNCTION public.et_create(p_code text, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
end $function$
;

CREATE OR REPLACE FUNCTION public.et_pull(p_code text, p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from public.et_rows e where e.code = p_code and e.kind = 'group' and e.id = 'group' and not e.del) then
    raise exception 'no_group';
  end if;
  return query
    select r.kind, r.id, r.data, r.del, r.seq
    from public.et_rows r
    where r.code = p_code
      and ((r.kind = 'group' and r.id = 'group' and not r.del) or r.seq > p_since)
    order by r.seq
    limit 1000;
end $function$
;

CREATE OR REPLACE FUNCTION public.et_push(p_code text, p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_rows (code, kind, id, data, del)
  select p_code, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (code, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now()
    where not (et_rows.kind = 'group' and et_rows.del);
end $function$
;

CREATE OR REPLACE FUNCTION public.gen_group_code()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c text; begin loop c := upper(substr(md5(random()::text||clock_timestamp()::text),1,8));
  exit when not exists(select 1 from groups where code=c); end loop; return c; end $function$
;

CREATE OR REPLACE FUNCTION public.handle_expense_tracker_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 insert into public.profiles(id,display_name)
 values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''),split_part(new.email,'@',1)))
 on conflict(id) do update set display_name=excluded.display_name;
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_display_name text;
begin
  v_display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''),
    'User-' || left(new.id::text, 8)
  );

  insert into public.profiles (id, display_name)
  values (new.id, v_display_name)
  on conflict (id) do update
    set display_name = coalesce(
      nullif(btrim(public.profiles.display_name), ''),
      excluded.display_name
    );

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.is_group_admin(gid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null and role='admin') $function$
;

CREATE OR REPLACE FUNCTION public.is_group_member(gid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null) $function$
;

CREATE OR REPLACE FUNCTION public.join_group(gcode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from groups where code=upper(trim(gcode)) for update;
  if not found then raise exception 'Invalid group code'; end if;
  if exists(select 1 from group_members where group_id=g.id and user_id=auth.uid() and left_at is null) then return g.id; end if;
  if (select count(*) from group_members where group_id=g.id and left_at is null) >= g.member_limit then raise exception 'Group is full'; end if;
  insert into group_members(group_id,user_id) values (g.id,auth.uid()) on conflict (group_id,user_id) do update set left_at=null, joined_at=now(), role='member';
  return g.id; end $function$
;

CREATE OR REPLACE FUNCTION public.join_shared_group(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_group public.groups%rowtype; v_name text;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 select * into v_group from public.groups where code=upper(trim(p_code));
 if not found then raise exception 'No group found with this invite code.'; end if;
 if exists(select 1 from public.group_members where group_id=v_group.id and user_id=auth.uid() and left_at is null) then
   return jsonb_build_object('id',v_group.id,'name',v_group.name,'code',v_group.code,'already_member',true);
 end if;
 if (select count(*) from public.group_members where group_id=v_group.id and left_at is null) >= v_group.member_limit then
   raise exception 'This group has reached its member limit.';
 end if;
 insert into public.group_members(group_id,user_id,role,left_at) values(v_group.id,auth.uid(),'member',null)
 on conflict(group_id,user_id) do update set left_at=null,role='member';
 return jsonb_build_object('id',v_group.id,'name',v_group.name,'code',v_group.code,'already_member',false);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.profiles_fill_display_name()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.display_name is null then new.display_name := 'User'; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.record_settlement(gid uuid, p_from uuid, p_to uuid, p_amount numeric, p_date date, p_client uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sid uuid; begin
  if not is_group_member(gid) then raise exception 'Not a group member'; end if;
  if p_client is not null then select id into sid from settlements where group_id=gid and client_id=p_client; if found then return sid; end if; end if;
  if p_from=p_to or p_amount is null or p_amount<=0 then raise exception 'Invalid settlement'; end if;
  if (select count(*) from group_members where group_id=gid and left_at is null and user_id in (p_from,p_to))<>2 then raise exception 'Both people must be current members'; end if;
  insert into settlements(group_id,from_user,to_user,amount,settled_on,added_by,client_id) values (gid,p_from,p_to,round(p_amount,2),p_date,auth.uid(),p_client) returning id into sid;
  return sid; end $function$
;

CREATE OR REPLACE FUNCTION public.regenerate_group_code(gid uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c text; begin
  if not is_group_admin(gid) then raise exception 'Admin only'; end if;
  c := gen_group_code(); update groups set code=c where id=gid; return c; end $function$
;

CREATE OR REPLACE FUNCTION public.remove_member(gid uuid, uid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r text; nxt uuid; begin
  if not (is_group_admin(gid) or uid=auth.uid()) then raise exception 'Not allowed'; end if;
  select role into r from group_members where group_id=gid and user_id=uid and left_at is null;
  if not found then raise exception 'Not a member'; end if;
  update group_members set left_at=now() where group_id=gid and user_id=uid;
  if r='admin' and not exists(select 1 from group_members where group_id=gid and left_at is null and role='admin') then
    select user_id into nxt from group_members where group_id=gid and left_at is null order by joined_at limit 1;
    if nxt is not null then update group_members set role='admin' where group_id=gid and user_id=nxt; end if; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.shares_group(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members a join group_members b on a.group_id=b.group_id
   where a.user_id=auth.uid() and a.left_at is null and b.user_id=uid) $function$
;

alter table public.et_members add constraint et_members_pkey PRIMARY KEY (user_id, code);

alter table public.et_personal add constraint et_personal_kind_check CHECK ((kind = 'exp'::text));

alter table public.et_personal add constraint et_personal_pkey PRIMARY KEY (user_id, kind, id);

alter table public.et_profiles add constraint et_profiles_name_check CHECK (((char_length(name) >= 2) AND (char_length(name) <= 40)));

alter table public.et_profiles add constraint et_profiles_pkey PRIMARY KEY (user_id);

alter table public.et_rows add constraint et_rows_kind_check CHECK ((kind = ANY (ARRAY['group'::text, 'gexp'::text, 'set'::text])));

alter table public.et_rows add constraint et_rows_pkey PRIMARY KEY (code, kind, id);

alter table public.expense_splits add constraint expense_splits_pkey PRIMARY KEY (expense_id, user_id);

alter table public.expense_splits add constraint expense_splits_share_check CHECK ((share >= (0)::numeric));

alter table public.group_expenses add constraint group_expenses_amount_check CHECK ((amount > (0)::numeric));

alter table public.group_expenses add constraint group_expenses_group_id_client_id_key UNIQUE (group_id, client_id);

alter table public.group_expenses add constraint group_expenses_pkey PRIMARY KEY (id);

alter table public.group_expenses add constraint group_expenses_split_type_check CHECK ((split_type = ANY (ARRAY['equal'::text, 'custom'::text])));

alter table public.group_members add constraint group_members_pkey PRIMARY KEY (group_id, user_id);

alter table public.group_members add constraint group_members_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'member'::text])));

alter table public.groups add constraint groups_code_key UNIQUE (code);

alter table public.groups add constraint groups_member_limit_check CHECK (((member_limit >= 2) AND (member_limit <= 50)));

alter table public.groups add constraint groups_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 60)));

alter table public.groups add constraint groups_pkey PRIMARY KEY (id);

alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);

alter table public.settlements add constraint settlements_amount_check CHECK ((amount > (0)::numeric));

alter table public.settlements add constraint settlements_check CHECK ((from_user <> to_user));

alter table public.settlements add constraint settlements_group_id_client_id_key UNIQUE (group_id, client_id);

alter table public.settlements add constraint settlements_pkey PRIMARY KEY (id);

alter table public.et_members add constraint et_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.et_personal add constraint et_personal_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.et_profiles add constraint et_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.expense_splits add constraint expense_splits_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES public.group_expenses(id) ON DELETE CASCADE;

alter table public.expense_splits add constraint expense_splits_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);

alter table public.group_expenses add constraint group_expenses_added_by_fkey FOREIGN KEY (added_by) REFERENCES auth.users(id);

alter table public.group_expenses add constraint group_expenses_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE CASCADE;

alter table public.group_expenses add constraint group_expenses_paid_by_fkey FOREIGN KEY (paid_by) REFERENCES auth.users(id);

alter table public.group_members add constraint group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE CASCADE;

alter table public.group_members add constraint group_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.groups add constraint groups_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.settlements add constraint settlements_added_by_fkey FOREIGN KEY (added_by) REFERENCES auth.users(id);

alter table public.settlements add constraint settlements_from_user_fkey FOREIGN KEY (from_user) REFERENCES auth.users(id);

alter table public.settlements add constraint settlements_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE CASCADE;

alter table public.settlements add constraint settlements_to_user_fkey FOREIGN KEY (to_user) REFERENCES auth.users(id);

CREATE INDEX et_personal_user_seq ON public.et_personal USING btree (user_id, seq);

CREATE INDEX et_rows_code_seq ON public.et_rows USING btree (code, seq);

CREATE INDEX ge_group_date ON public.group_expenses USING btree (group_id, spent_on);

CREATE INDEX st_group_date ON public.settlements USING btree (group_id, settled_on);
