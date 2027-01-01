-- Require that profile phone matches the verified Auth phone identity.
create or replace function public.et2_set_profile(p_name text, p_phone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 40 then raise exception 'bad_name'; end if;
  if p_phone !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'bad_phone'; end if;
  if not exists (select 1 from auth.users u where u.id=v and u.phone=p_phone and u.phone_confirmed_at is not null) then raise exception 'phone_not_verified'; end if;
  insert into public.et_profiles (user_id, name, phone)
  values (v, p_name, p_phone)
  on conflict (user_id) do update
    set name=excluded.name, phone=excluded.phone, updated_at=now();
end;
$$;
revoke all on function public.et2_set_profile(text,text) from public,anon;
grant execute on function public.et2_set_profile(text,text) to authenticated;
notify pgrst,'reload schema';
