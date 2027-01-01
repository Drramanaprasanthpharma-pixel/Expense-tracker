REVOKE EXECUTE ON FUNCTION public.et_create(text,jsonb), public.et_push(text,jsonb), public.et_pull(text,bigint) FROM PUBLIC, anon, authenticated;
