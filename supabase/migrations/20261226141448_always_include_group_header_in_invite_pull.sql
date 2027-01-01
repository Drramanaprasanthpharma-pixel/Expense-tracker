create or replace function public.et_pull(p_code text, p_since bigint)
returns table (kind text, id text, data jsonb, del boolean, seq bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.et_rows e where e.code = p_code and e.kind = 'group' and e.id = 'group' and not e.del) then
    raise exception 'no_group';
  end if;
  return query
    select r.kind, r.id, r.data, r.del, r.seq
    from public.et_rows r
    where r.code = p_code
      and ((r.kind = 'group' and r.id = 'group' and not r.del) or r.seq > p_since)
    order by r.seq
    limit 1000;
end $$;
revoke all on function public.et_pull(text, bigint) from public;
grant execute on function public.et_pull(text, bigint) to anon, authenticated;
notify pgrst, 'reload schema';
