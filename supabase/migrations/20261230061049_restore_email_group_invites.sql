create or replace function public.ga_invite_member(p_group uuid, p_who text) returns void
language plpgsql security definer set search_path=public as $$
declare u uuid;
begin
  if not public.ga_is_admin(p_group) then raise exception 'Only group admins can invite'; end if;
  select id into u from public.ga_profiles
  where user_code=upper(btrim(p_who)) or lower(email)=lower(btrim(p_who));
  if u is null then raise exception 'No registered user has that ID or email'; end if;
  if exists(select 1 from public.ga_group_members where group_id=p_group and user_id=u and active) then raise exception 'Already a member'; end if;
  insert into public.ga_group_invitations(group_id,invitee_id,invited_by,group_name,inviter_name)
  select p_group,u,auth.uid(),g.name,p.full_name
  from public.ga_groups g, public.ga_profiles p
  where g.id=p_group and p.id=auth.uid()
  on conflict do nothing;
end $$;
notify pgrst,'reload schema';
