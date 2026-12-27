-- Expense Tracker: multi-device group sync.  Run once in Supabase > SQL Editor.
-- Model: the invite code is the secret key of a group. The table is locked (RLS on, no policies);
-- the app can only use the three functions below, and every one of them needs the exact code.

create sequence if not exists et_seq;

create table if not exists et_rows (
  code       text   not null,                                   -- invite code (8 chars)
  kind       text   not null check (kind in ('group','gexp','set')),
  id         text   not null,                                   -- record id ('group' for the group row)
  data       jsonb,
  del        boolean not null default false,                    -- tombstone = deleted
  seq        bigint not null default nextval('et_seq'),         -- server order, used for incremental pulls
  updated_at timestamptz not null default now(),
  primary key (code, kind, id)
);
create index if not exists et_rows_code_seq on et_rows (code, seq);

alter table et_rows enable row level security;
revoke all on et_rows from anon, authenticated;
revoke all on sequence et_seq from anon, authenticated;

-- Create a group. Fails if the code is already used.
create or replace function et_create(p_code text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
end $$;

-- Upsert changed records / tombstones (last push wins).
create or replace function et_push(p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_rows (code, kind, id, data, del)
  select p_code, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (code, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now()
    where not (et_rows.kind = 'group' and et_rows.del);       -- a deleted group stays deleted
end $$;

-- Everything that changed after p_since (max 1000 rows per call).
create or replace function et_pull(p_code text, p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_rows r
    where r.code = p_code and r.seq > p_since order by r.seq limit 1000;
end $$;

revoke all on function et_create(text, jsonb), et_push(text, jsonb), et_pull(text, bigint) from public, anon, authenticated;
-- Anonymous invite-code RPC access is intentionally disabled; authenticated sync is provided by et2_*.

notify pgrst, 'reload schema';
