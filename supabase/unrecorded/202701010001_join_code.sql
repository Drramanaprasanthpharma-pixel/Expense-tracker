-- Join a group with its code. The admin can replace a leaked code.
begin;
create or replace function public.ga_join_group(p_code text) returns uuid
language plpgsql security definer set search_path=public as $$
declare g uuid; begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  select id into g from ga_groups where group_code=upper(btrim(p_code)) for update;
  if g is null then raise exception 'No group has that join code'; end if;
  insert into ga_group_members values(g,auth.uid(),'member',true)
    on conflict(group_id,user_id) do update set active=true, role='member' where not ga_group_members.active;
  update ga_group_invitations set status='accepted' where group_id=g and invitee_id=auth.uid() and status='pending';
  return g;
end $$;
create or replace function public.ga_new_code(p_group uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not ga_is_admin(p_group) then raise exception 'Only the group admin can change the join code'; end if;
  update ga_groups set group_code=upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)) where id=p_group;
end $$;
revoke all on function public.ga_join_group(text), public.ga_new_code(uuid) from public, anon;
grant execute on function public.ga_join_group(text), public.ga_new_code(uuid) to authenticated;
commit;
notify pgrst,'reload schema';
