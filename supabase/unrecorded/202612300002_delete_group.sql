-- Group admins can delete a group; members, invitations, expenses, splits and settlements cascade.
begin;
create or replace function public.ga_delete_group(p_group uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not ga_is_admin(p_group) then raise exception 'Only the group admin can delete this group'; end if;
  delete from ga_groups where id=p_group;
end $$;
revoke all on function public.ga_delete_group(uuid) from public, anon;
grant execute on function public.ga_delete_group(uuid) to authenticated;
commit;
notify pgrst,'reload schema';
