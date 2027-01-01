-- Preserve shared ledger history while removing an account's direct identifiers.
-- This is additive except for removing the auth.users cascade from the pseudonymized profile row.
begin;

alter table public.ga_profiles
  drop constraint if exists ga_profiles_id_fkey;

create or replace function public.ga_prepare_account_deletion(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  grp record;
  successor uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  if not exists (select 1 from public.ga_profiles where id = p_user) then
    raise exception 'Profile not found';
  end if;

  -- Transfer administration before deactivating the account.
  for grp in
    select group_id
    from public.ga_group_members
    where user_id = p_user and active and role = 'admin'
  loop
    select user_id into successor
    from public.ga_group_members
    where group_id = grp.group_id and active and user_id <> p_user
    order by user_id
    limit 1;

    if successor is null then
      -- No other active member can own this group, so remove its inaccessible workspace.
      delete from public.ga_groups where id = grp.group_id;
    else
      update public.ga_group_members
      set role = 'admin'
      where group_id = grp.group_id and user_id = successor;
    end if;
  end loop;

  update public.ga_group_members
  set active = false
  where user_id = p_user;

  delete from public.ga_group_invitations
  where invitee_id = p_user or invited_by = p_user;

  -- Keep the ledger rows needed by other group members, but remove free-text attribution.
  update public.ga_group_expenses
  set description = 'Expense (account deleted)'
  where created_by = p_user;

  update public.ga_profiles
  set full_name = 'Deleted account',
      email = '',
      phone = null,
      upi_id = null,
      user_code = 'DEL' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  where id = p_user;
end;
$$;

revoke all on function public.ga_prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.ga_prepare_account_deletion(uuid) to service_role;

commit;
notify pgrst, 'reload schema';
