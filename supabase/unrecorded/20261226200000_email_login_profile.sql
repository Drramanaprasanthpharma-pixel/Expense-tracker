-- Email-code login. Supersedes 20261226130000_phone_otp_profile.sql: a profile no longer requires a verified PHONE.
-- The email comes from the verified login, the phone number is an ordinary profile detail (with country code).
-- Adds a column and replaces two functions. Deletes nothing; existing accounts, profiles and expenses are untouched.

alter table et_profiles add column if not exists email text;

-- Name + phone now come from the registration form; the email always comes from the verified login.
drop function if exists et2_set_profile(text);
create or replace function et2_set_profile(p_name text, p_phone text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid(); em text; ph text;
begin
  if v is null then raise exception 'not_signed_in'; end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 40 then raise exception 'bad_name'; end if;
  select lower(u.email), '+' || regexp_replace(coalesce(u.phone, ''), '^\+', '') into em, ph from auth.users u where u.id = v;
  if p_phone is not null then ph := btrim(p_phone); end if;
  if ph is null or ph !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'bad_phone'; end if;
  insert into et_profiles (user_id, name, phone, email) values (v, p_name, ph, em)
  on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email, updated_at = now();
end $$;

create or replace function et2_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v uuid := auth.uid(); p et_profiles; c jsonb; em text;
begin
  if v is null then raise exception 'not_signed_in'; end if;
  select * into p from et_profiles where user_id = v;
  select lower(u.email) into em from auth.users u where u.id = v;
  select coalesce(jsonb_agg(m.code order by m.joined_at), '[]'::jsonb) into c from et_members m where m.user_id = v;
  return jsonb_build_object('email', em, 'codes', c,
    'profile', case when p.user_id is null then null else jsonb_build_object('name', p.name, 'phone', p.phone, 'email', em) end);
end $$;

revoke all on function et2_set_profile(text, text), et2_me() from public, anon;
grant execute on function et2_set_profile(text, text), et2_me() to authenticated;
notify pgrst, 'reload schema';
