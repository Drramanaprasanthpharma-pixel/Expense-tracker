-- Copy the login phone number into the group profile, and keep it in step.
begin;
create or replace function public.ga_sync_phone() returns trigger language plpgsql security definer set search_path=public as $$
begin
  update ga_profiles set phone = case when coalesce(new.phone,'')='' then null else '+'||ltrim(new.phone,'+') end where id=new.id;
  return new;
end $$;
revoke all on function public.ga_sync_phone() from public, anon, authenticated;
drop trigger if exists ga_group_app_phone on auth.users;
create trigger ga_group_app_phone after insert or update of phone on auth.users for each row execute function public.ga_sync_phone();
update public.ga_profiles p set phone='+'||ltrim(u.phone,'+') from auth.users u where u.id=p.id and coalesce(u.phone,'')<>'';
-- Payment numbers must not be editable from the browser.
revoke update(phone) on public.ga_profiles from authenticated;
commit;
