
revoke execute on function public.handle_expense_tracker_new_user() from public, anon, authenticated;
revoke execute on function public.create_shared_group(text,text) from public, anon;
revoke execute on function public.join_shared_group(text) from public, anon;
grant execute on function public.create_shared_group(text,text) to authenticated;
grant execute on function public.join_shared_group(text) to authenticated;
