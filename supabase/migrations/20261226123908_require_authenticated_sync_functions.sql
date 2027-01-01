revoke execute on function public.et_create(text, jsonb), public.et_push(text, jsonb), public.et_pull(text, bigint) from anon, authenticated;
notify pgrst, 'reload schema';
