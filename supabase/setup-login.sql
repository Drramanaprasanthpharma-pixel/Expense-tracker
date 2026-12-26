-- Expense Tracker: email OTP accounts. Run AFTER setup.sql, once, in Supabase > SQL Editor.
-- Registration requires full name, phone (stored as profile metadata), and verified email.
-- All account functions require an authenticated email-OTP session.

create table if not exists et_profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 2 and 40),
  phone      text not null,
  updated_at timestamptz not null default now()
);
create table if not exists et_members (
  user_id   uuid not null references auth.users(id) on delete cascade,
  code      text not null,
  joined_at timestamptz not null default now(),
  primary key (user_id, code)
);
create table if not exists et_personal (
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('exp')),
  id         text not null,
  data       jsonb,
  del        boolean not null default false,
  seq        bigint not null default nextval('et_seq'),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists et_personal_user_seq on et_personal (user_id, seq);

alter table et_profiles enable row level security;
alter table et_members  enable row level security;
alter table et_personal enable row level security;
revoke all on et_profiles, et_members, et_personal from anon, authenticated;

-- Who am I? Returns my profile (or null) and the invite codes of my groups.
create or replace function et2_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid(); p et_profiles; c jsonb;
begin
  if v is null then raise exception 'not_signed_in'; end if;
  select * into p from et_profiles where user_id = v;
  select coalesce(jsonb_agg(m.code order by m.joined_at), '[]'::jsonb) into c from et_members m where m.user_id = v;
  return jsonb_build_object('profile', case when p.user_id is null then null else jsonb_build_object('name', p.name, 'phone', p.phone) end, 'codes', c);
end $$;

-- Save profile details collected during email-OTP registration. Phone is profile data, not an auth factor.
drop function if exists et2_set_profile(text, text);
create or replace function et2_set_profile(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 40 then raise exception 'bad_name'; end if;
  if p_phone !~ '^\\+[1-9][0-9]{7,14}$' then raise exception 'bad_phone'; end if;
  insert into et_profiles (user_id, name, phone) values (v, p_name, p_phone)
  on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, updated_at = now();
end $$;

-- Groups -----------------------------------------------------------------
create or replace function et2_create(p_code text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $$;

-- Join with an invite code (the code is what lets you in; membership is what keeps you in).
create or replace function et2_join(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group' and not e.del) then raise exception 'no_group'; end if;
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $$;

create or replace function et2_leave(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  delete from et_members m where m.user_id = v and m.code = p_code;
end $$;

create or replace function et2_push(p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function et2_pull(p_code text, p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_rows r
    where r.code = p_code and r.seq > p_since order by r.seq limit 1000;
end $$;

-- My private expenses (only I can read or write them) -------------------------
create or replace function et2_p_push(p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function et2_p_pull(p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_personal r
    where r.user_id = v and r.seq > p_since order by r.seq limit 1000;
end $$;

revoke all on function et2_me(), et2_set_profile(text, text), et2_create(text, jsonb), et2_join(text), et2_leave(text),
  et2_push(text, jsonb), et2_pull(text, bigint), et2_p_push(jsonb), et2_p_pull(bigint) from public, anon;
grant execute on function et2_me(), et2_set_profile(text, text), et2_create(text, jsonb), et2_join(text), et2_leave(text),
  et2_push(text, jsonb), et2_pull(text, bigint), et2_p_push(jsonb), et2_p_pull(bigint) to authenticated;

notify pgrst, 'reload schema';

-- OPTIONAL, run later once everyone uses login: close the old no-login functions so the invite code alone is no longer enough.
-- revoke execute on function et_create(text, jsonb), et_push(text, jsonb), et_pull(text, bigint) from anon, authenticated;-- Save profile details collected during email-OTP registration. Phone is profile data, not an auth factor.
drop function if exists et2_set_profile(text);
create or replace function et2_set_profile(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 40 then raise exception 'bad_name'; end if;
  if p_phone !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'bad_phone'; end if;
  insert into et_profiles (user_id, name, phone) values (v, p_name, p_phone)
  on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, updated_at = now();
end $$;

-- Groups -----------------------------------------------------------------
create or replace function et2_create(p_code text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $$;

-- Join with an invite code (the code is what lets you in; membership is what keeps you in).
create or replace function et2_join(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group' and not e.del) then raise exception 'no_group'; end if;
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $$;

create or replace function et2_leave(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  delete from et_members m where m.user_id = v and m.code = p_code;
end $$;

create or replace function et2_push(p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function et2_pull(p_code text, p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_rows r
    where r.code = p_code and r.seq > p_since order by r.seq limit 1000;
end $$;

-- My private expenses (only I can read or write them) -------------------------
create or replace function et2_p_push(p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function et2_p_pull(p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_personal r
    where r.user_id = v and r.seq > p_since order by r.seq limit 1000;
end $$;

revoke all on function et2_me(), et2_set_profile(text, text), et2_create(text, jsonb), et2_join(text), et2_leave(text),
  et2_push(text, jsonb), et2_pull(text, bigint), et2_p_push(jsonb), et2_p_pull(bigint) from public, anon;
grant execute on function et2_me(), et2_set_profile(text, text), et2_create(text, jsonb), et2_join(text), et2_leave(text),
  et2_push(text, jsonb), et2_pull(text, bigint), et2_p_push(jsonb), et2_p_pull(bigint) to authenticated;

notify pgrst, 'reload schema';

-- OPTIONAL, run later once everyone uses login: close the old no-login functions so the invite code alone is no longer enough.
-- revoke execute on function et_create(text, jsonb), et_push(text, jsonb), et_pull(text, bigint) from anon, authenticated;
