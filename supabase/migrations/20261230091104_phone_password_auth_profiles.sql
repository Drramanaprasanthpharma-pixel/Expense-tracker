create or replace function public.ga_new_profile() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  insert into public.ga_profiles(id,full_name,email,phone)
  values(
    new.id,
    case when char_length(btrim(coalesce(new.raw_user_meta_data->>'full_name',''))) between 2 and 60
      then btrim(new.raw_user_meta_data->>'full_name') else 'New user' end,
    coalesce(new.email,''),
    new.phone
  )
  on conflict (id) do update set
    phone = coalesce(excluded.phone, public.ga_profiles.phone),
    full_name = case when public.ga_profiles.full_name = 'New user' then excluded.full_name else public.ga_profiles.full_name end;
  return new;
end $$;

create or replace function public.ga_sync_phone() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  update public.ga_profiles set phone = new.phone where id = new.id;
  return new;
end $$;

drop trigger if exists ga_group_app_phone on auth.users;
create trigger ga_group_app_phone after update of phone on auth.users
for each row execute function public.ga_sync_phone();

create or replace function public.ga_invite_member(p_group uuid, p_who text) returns void
language plpgsql security definer set search_path=public as $$
declare u uuid; normalized text;
begin
  if not public.ga_is_admin(p_group) then raise exception 'Only group admins can invite'; end if;
  normalized := regexp_replace(btrim(p_who),'[[:space:]()-]','','g');
  select id into u from public.ga_profiles
  where user_code=upper(btrim(p_who)) or phone=normalized;
  if u is null then raise exception 'No registered user has that ID or phone number'; end if;
  if exists(select 1 from public.ga_group_members where group_id=p_group and user_id=u and active) then raise exception 'Already a member'; end if;
  insert into public.ga_group_invitations(group_id,invitee_id,invited_by,group_name,inviter_name)
  select p_group,u,auth.uid(),g.name,p.full_name
  from public.ga_groups g, public.ga_profiles p
  where g.id=p_group and p.id=auth.uid()
  on conflict do nothing;
end $$;
notify pgrst,'reload schema';
