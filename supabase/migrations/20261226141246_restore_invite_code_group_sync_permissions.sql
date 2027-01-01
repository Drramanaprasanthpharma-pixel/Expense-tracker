grant execute on function public.et_create(text, jsonb) to anon, authenticated;
grant execute on function public.et_push(text, jsonb) to anon, authenticated;
grant execute on function public.et_pull(text, bigint) to anon, authenticated;
notify pgrst, 'reload schema';
