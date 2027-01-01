-- Account deletion for the group Expense Tracker app.
-- Deletes only the currently authenticated user's account. Related ga_* rows cascade
-- through their auth.users foreign keys. No et_* or other application's tables are touched.
begin;
create or replace function public.ga_delete_my_account()
returns void language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  delete from auth.users where id = v;
  if not found then raise exception 'account_not_found'; end if;
end
$$;
revoke all on function public.ga_delete_my_account() from public, anon;
grant execute on function public.ga_delete_my_account() to authenticated;
commit;
notify pgrst, 'reload schema';
