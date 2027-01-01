-- Brings a replayed database to the live structure. Already true in production.
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.add_group_expense(gid uuid, p_title text, p_amount numeric, p_category text, p_paid_by uuid, p_date date, p_split_type text DEFAULT 'equal'::text, p_desc text DEFAULT NULL::text, p_client uuid DEFAULT NULL::uuid, p_splits jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare eid uuid; total bigint; n int; base bigint; rem int; i int := 0; m record; s jsonb; sum_p bigint := 0; begin
  if not is_group_member(gid) then raise exception 'Not a group member'; end if;
  if p_client is not null then select id into eid from group_expenses where group_id=gid and client_id=p_client; if found then return eid; end if; end if;
  if coalesce(trim(p_title),'')='' or p_amount is null or p_amount<=0 then raise exception 'Title and a positive amount are required'; end if;
  if not exists(select 1 from group_members where group_id=gid and user_id=p_paid_by and left_at is null) then raise exception 'Payer must be a current member'; end if;
  total := round(p_amount*100);
  insert into group_expenses(group_id,title,amount,category,paid_by,spent_on,split_type,description,added_by,client_id)
    values (gid,trim(p_title),total/100.0,coalesce(p_category,'Other'),p_paid_by,p_date,p_split_type,nullif(trim(p_desc),''),auth.uid(),p_client) returning id into eid;
  if p_split_type='custom' then
    for s in select * from jsonb_array_elements(coalesce(p_splits,'[]'::jsonb)) loop
      if not exists(select 1 from group_members where group_id=gid and user_id=(s->>'user_id')::uuid and left_at is null) then raise exception 'Split includes a non-member'; end if;
      sum_p := sum_p + round((s->>'share')::numeric*100);
      insert into expense_splits(expense_id,user_id,share) values (eid,(s->>'user_id')::uuid, round((s->>'share')::numeric*100)/100.0);
    end loop;
    if sum_p<>total then raise exception 'Custom shares must add up to the amount'; end if;
  else
    select count(*) into n from group_members where group_id=gid and left_at is null;
    base := total/n; rem := (total % n)::int;
    for m in select user_id from group_members where group_id=gid and left_at is null order by user_id loop
      i := i+1; insert into expense_splits(expense_id,user_id,share) values (eid,m.user_id,(base + case when i<=rem then 1 else 0 end)/100.0);
    end loop;
  end if;
  return eid; end $function$
;

CREATE OR REPLACE FUNCTION public.create_group(gname text, gdesc text DEFAULT NULL::text, max_members integer DEFAULT 4)
 RETURNS public.groups
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into groups(name,description,code,member_limit,created_by) values (trim(gname), nullif(trim(gdesc),''), gen_group_code(), max_members, auth.uid()) returning * into g;
  insert into group_members(group_id,user_id,role) values (g.id,auth.uid(),'admin'); return g; end $function$
;

CREATE OR REPLACE FUNCTION public.create_shared_group(p_name text, p_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_group public.groups%rowtype; v_code text;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if length(trim(coalesce(p_name,''))) not between 1 and 60 then raise exception 'Group name must be 1 to 60 characters.'; end if;
 loop
   v_code := upper(substr(encode(gen_random_bytes(6),'hex'),1,6));
   exit when not exists(select 1 from public.groups where code=v_code);
 end loop;
 insert into public.groups(name,description,code,member_limit,created_by)
 values(trim(p_name),nullif(trim(coalesce(p_description,'')),''),v_code,50,auth.uid())
 returning * into v_group;
 insert into public.group_members(group_id,user_id,role) values(v_group.id,auth.uid(),'admin');
 return jsonb_build_object('id',v_group.id,'name',v_group.name,'description',v_group.description,'code',v_group.code);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.delete_group_entry(kind text, eid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare gid uuid; owner uuid; begin
  if kind='expense' then select group_id,added_by into gid,owner from group_expenses where id=eid;
  else select group_id,added_by into gid,owner from settlements where id=eid; end if;
  if gid is null or not is_group_member(gid) or not (owner=auth.uid() or is_group_admin(gid)) then raise exception 'Not allowed'; end if;
  if kind='expense' then delete from group_expenses where id=eid; else delete from settlements where id=eid; end if; end $function$
;

CREATE OR REPLACE FUNCTION public.et2_create(p_code text, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_join(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group' and not e.del) then raise exception 'no_group'; end if;
  insert into et_members (user_id, code) values (v, p_code) on conflict do nothing;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_leave(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  delete from et_members m where m.user_id = v and m.code = p_code;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_me()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                declare v uuid := auth.uid(); p et_profiles; c jsonb; em text;
                begin
                  if v is null then raise exception 'not_signed_in'; end if;
                    select * into p from et_profiles where user_id = v;
                      select lower(u.email) into em from auth.users u where u.id = v;
                        select coalesce(jsonb_agg(m.code order by m.joined_at), '[]'::jsonb) into c from et_members m where m.user_id = v;
                          return jsonb_build_object('email', em, 'codes', c,
                              'profile', case when p.user_id is null then null else jsonb_build_object('name', p.name, 'phone', p.phone, 'email', em) end);
                              end $function$
;

CREATE OR REPLACE FUNCTION public.et2_p_pull(p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_personal r
    where r.user_id = v and r.seq > p_since order by r.seq limit 1000;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_p_push(p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_personal (user_id, kind, id, data, del)
  select v, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (user_id, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now();
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_pull(p_code text, p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  return query select r.kind, r.id, r.data, r.del, r.seq from et_rows r
    where r.code = p_code and r.seq > p_since order by r.seq limit 1000;
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_push(p_code text, p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from et_members m where m.user_id = v and m.code = p_code) then raise exception 'not_member'; end if;
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_rows (code, kind, id, data, del)
  select p_code, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (code, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now()
    where not (et_rows.kind = 'group' and et_rows.del);
end $function$
;

CREATE OR REPLACE FUNCTION public.et2_set_profile(p_name text, p_phone text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v uuid := auth.uid(); em text; ph text;
begin
  if v is null then raise exception 'not_signed_in'; end if;
    p_name := btrim(coalesce(p_name, ''));
      if char_length(p_name) < 2 or char_length(p_name) > 40 then raise exception 'bad_name'; end if;
        select lower(u.email), '+' || regexp_replace(coalesce(u.phone, ''), '^\+', '') into em, ph from auth.users u where u.id = v;
          if p_phone is not null then ph := btrim(p_phone); end if;
            if ph is null or ph !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'bad_phone'; end if;
              insert into et_profiles (user_id, name, phone, email) values (v, p_name, ph, em)
                on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email, updated_at = now();
                end $function$
;

CREATE OR REPLACE FUNCTION public.et_create(p_code text, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_code !~ '^[A-Z2-9]{8}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'code_taken'; end if;
  insert into et_rows (code, kind, id, data) values (p_code, 'group', 'group', p_data);
end $function$
;

CREATE OR REPLACE FUNCTION public.et_pull(p_code text, p_since bigint)
 RETURNS TABLE(kind text, id text, data jsonb, del boolean, seq bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.et_push(p_code text, p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from et_rows e where e.code = p_code and e.kind = 'group') then raise exception 'no_group'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad_rows'; end if;
  if length(p_rows::text) > 400000 then raise exception 'too_large'; end if;
  insert into et_rows (code, kind, id, data, del)
  select p_code, r->>'kind', r->>'id', r->'data', coalesce((r->>'del')::boolean, false)
  from jsonb_array_elements(p_rows) r
  on conflict (code, kind, id) do update
    set data = excluded.data, del = excluded.del, seq = nextval('et_seq'), updated_at = now()
    where not (et_rows.kind = 'group' and et_rows.del);
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_answer_invite(p_id uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g uuid; begin
  update ga_group_invitations set status=case when p_accept then 'accepted' else 'declined' end
  where id=p_id and invitee_id=auth.uid() and status='pending' returning group_id into g;
  if g is null then raise exception 'Invitation not found'; end if;
  if p_accept then insert into ga_group_members values(g,auth.uid(),'member',true) on conflict(group_id,user_id) do update set active=true, role='member'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_create_group(p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g uuid; begin
  insert into ga_groups(name,created_by) values(btrim(p_name),auth.uid()) returning id into g;
  insert into ga_group_members values(g,auth.uid(),'admin',true); return g;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_delete_group(p_group uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not ga_is_admin(p_group) then raise exception 'Only the group admin can delete this group'; end if;
  delete from ga_groups where id=p_group;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_invite_member(p_group uuid, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u uuid; normalized text;
begin
  if not public.ga_is_admin(p_group) then raise exception 'Only group admins can invite'; end if;
  normalized := regexp_replace(btrim(p_who),'[[:space:]()-]','','g');
  select id into u from public.ga_profiles
  where user_code=upper(btrim(p_who)) or phone=normalized;
  if u is null then raise exception 'No registered user has that ID or phone number'; end if;
  if exists(select 1 from public.ga_group_members where group_id=p_group and user_id=u and active) then raise exception 'Already a member'; end if;
  insert into public.ga_group_invitations(group_id,invitee_id,invited_by,group_name,inviter_name)
  select p_group,u,auth.uid(),g.name,p.full_name
  from public.ga_groups g, public.ga_profiles p
  where g.id=p_group and p.id=auth.uid()
  on conflict do nothing;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_is_admin(g uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from ga_group_members where group_id=g and user_id=auth.uid() and active and role='admin') $function$
;

CREATE OR REPLACE FUNCTION public.ga_is_member(g uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from ga_group_members where group_id=g and user_id=auth.uid() and active) $function$
;

CREATE OR REPLACE FUNCTION public.ga_join_group(p_code text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g uuid; begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  select id into g from ga_groups where group_code=upper(btrim(p_code)) for update;
  if g is null then raise exception 'No group has that join code'; end if;
  insert into ga_group_members values(g,auth.uid(),'member',true)
    on conflict(group_id,user_id) do update set active=true, role='member' where not ga_group_members.active;
  update ga_group_invitations set status='accepted' where group_id=g and invitee_id=auth.uid() and status='pending';
  return g;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_new_code(p_group uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not ga_is_admin(p_group) then raise exception 'Only the group admin can change the join code'; end if;
  update ga_groups set group_code=upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)) where id=p_group;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_new_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.ga_profiles(id,full_name,email,phone)
  values(
    new.id,
    case when char_length(btrim(coalesce(new.raw_user_meta_data->>'full_name',''))) between 2 and 60
      then btrim(new.raw_user_meta_data->>'full_name') else 'New user' end,
    coalesce(new.email,''),
    new.phone
  )
  on conflict (id) do update set
    phone = coalesce(excluded.phone, public.ga_profiles.phone),
    full_name = case when public.ga_profiles.full_name = 'New user' then excluded.full_name else public.ga_profiles.full_name end;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_remove_member(p_group uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bal numeric; begin
  perform 1 from ga_groups where id=p_group for update;
  if not (ga_is_admin(p_group) or (p_user=auth.uid() and ga_is_member(p_group))) then raise exception 'Not allowed'; end if;
  if exists(select 1 from ga_group_members where group_id=p_group and user_id=p_user and role='admin') then raise exception 'The group admin cannot be removed'; end if;
  select coalesce((select sum(amount) from ga_group_expenses where group_id=p_group and paid_by=p_user),0)
   - coalesce((select sum(s.share) from ga_expense_splits s join ga_group_expenses e on e.id=s.expense_id where e.group_id=p_group and s.user_id=p_user),0)
   + coalesce((select sum(case when from_user=p_user then amount else -amount end) from ga_settlements where group_id=p_group and p_user in(from_user,to_user)),0) into bal;
  if bal<>0 then raise exception 'Settle this member''s balance first'; end if;
  update ga_group_members set active=false where group_id=p_group and user_id=p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_save_expense(p_id uuid, p_group uuid, p_paid_by uuid, p_amount numeric, p_category text, p_description text, p_date date, p_splits jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e uuid:=p_id; begin
  perform 1 from ga_groups where id=p_group for update;
  if not ga_is_member(p_group) then raise exception 'You are not a member of this group'; end if;
  if exists(select 1 from (select key::uuid u from jsonb_each_text(p_splits) union select p_paid_by) x
    where not exists(select 1 from ga_group_members where group_id=p_group and user_id=x.u and active)) then raise exception 'Payer and participants must be current members'; end if;
  if (select sum(value::numeric(12,2)) from jsonb_each_text(p_splits)) is distinct from round(p_amount,2) then raise exception 'Shares must add up to the amount'; end if;
  if e is null then
    insert into ga_group_expenses(group_id,paid_by,created_by,amount,category,description,spent_on)
    values(p_group,p_paid_by,auth.uid(),p_amount,p_category,btrim(p_description),p_date) returning id into e;
  else
    update ga_group_expenses set paid_by=p_paid_by,amount=p_amount,category=p_category,description=btrim(p_description),spent_on=p_date
    where id=e and group_id=p_group and (created_by=auth.uid() or ga_is_admin(p_group));
    if not found then raise exception 'Only the author or an admin can edit this'; end if;
    delete from ga_expense_splits where expense_id=e;
  end if;
  insert into ga_expense_splits select e,key::uuid,value::numeric from jsonb_each_text(p_splits);
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_sees_profile(u uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select u=auth.uid() or exists(select 1 from ga_group_members a join ga_group_members b using(group_id) where a.user_id=auth.uid() and a.active and b.user_id=u) $function$
;

CREATE OR REPLACE FUNCTION public.ga_settle(p_group uuid, p_from uuid, p_to uuid, p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not ga_is_member(p_group) or auth.uid() not in (p_from,p_to) then raise exception 'Only the payer or receiver can mark this settled'; end if;
  insert into ga_settlements(group_id,from_user,to_user,created_by,amount) values(p_group,p_from,p_to,auth.uid(),p_amount);
end $function$
;

CREATE OR REPLACE FUNCTION public.ga_sync_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin update ga_profiles set email=coalesce(new.email,'') where id=new.id; return new; end $function$
;

CREATE OR REPLACE FUNCTION public.ga_sync_phone()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update ga_profiles set phone = case when coalesce(new.phone,'')='' then null else '+'||ltrim(new.phone,'+') end where id=new.id;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gen_group_code()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c text; begin loop c := upper(substr(md5(random()::text||clock_timestamp()::text),1,8));
  exit when not exists(select 1 from groups where code=c); end loop; return c; end $function$
;

CREATE OR REPLACE FUNCTION public.handle_expense_tracker_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 insert into public.profiles(id,display_name)
 values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''),split_part(new.email,'@',1)))
 on conflict(id) do update set display_name=excluded.display_name;
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_display_name text;
begin
  v_display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''),
    'User-' || left(new.id::text, 8)
  );

  insert into public.profiles (id, display_name)
  values (new.id, v_display_name)
  on conflict (id) do update
    set display_name = coalesce(
      nullif(btrim(public.profiles.display_name), ''),
      excluded.display_name
    );

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.is_group_admin(gid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null and role='admin') $function$
;

CREATE OR REPLACE FUNCTION public.is_group_member(gid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members where group_id=gid and user_id=auth.uid() and left_at is null) $function$
;

CREATE OR REPLACE FUNCTION public.join_group(gcode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g groups; begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from groups where code=upper(trim(gcode)) for update;
  if not found then raise exception 'Invalid group code'; end if;
  if exists(select 1 from group_members where group_id=g.id and user_id=auth.uid() and left_at is null) then return g.id; end if;
  if (select count(*) from group_members where group_id=g.id and left_at is null) >= g.member_limit then raise exception 'Group is full'; end if;
  insert into group_members(group_id,user_id) values (g.id,auth.uid()) on conflict (group_id,user_id) do update set left_at=null, joined_at=now(), role='member';
  return g.id; end $function$
;

CREATE OR REPLACE FUNCTION public.join_shared_group(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_group public.groups%rowtype; v_name text;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 select * into v_group from public.groups where code=upper(trim(p_code));
 if not found then raise exception 'No group found with this invite code.'; end if;
 if exists(select 1 from public.group_members where group_id=v_group.id and user_id=auth.uid() and left_at is null) then
   return jsonb_build_object('id',v_group.id,'name',v_group.name,'code',v_group.code,'already_member',true);
 end if;
 if (select count(*) from public.group_members where group_id=v_group.id and left_at is null) >= v_group.member_limit then
   raise exception 'This group has reached its member limit.';
 end if;
 insert into public.group_members(group_id,user_id,role,left_at) values(v_group.id,auth.uid(),'member',null)
 on conflict(group_id,user_id) do update set left_at=null,role='member';
 return jsonb_build_object('id',v_group.id,'name',v_group.name,'code',v_group.code,'already_member',false);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.profiles_fill_display_name()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.display_name is null then new.display_name := 'User'; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.record_settlement(gid uuid, p_from uuid, p_to uuid, p_amount numeric, p_date date, p_client uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sid uuid; begin
  if not is_group_member(gid) then raise exception 'Not a group member'; end if;
  if p_client is not null then select id into sid from settlements where group_id=gid and client_id=p_client; if found then return sid; end if; end if;
  if p_from=p_to or p_amount is null or p_amount<=0 then raise exception 'Invalid settlement'; end if;
  if (select count(*) from group_members where group_id=gid and left_at is null and user_id in (p_from,p_to))<>2 then raise exception 'Both people must be current members'; end if;
  insert into settlements(group_id,from_user,to_user,amount,settled_on,added_by,client_id) values (gid,p_from,p_to,round(p_amount,2),p_date,auth.uid(),p_client) returning id into sid;
  return sid; end $function$
;

CREATE OR REPLACE FUNCTION public.regenerate_group_code(gid uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c text; begin
  if not is_group_admin(gid) then raise exception 'Admin only'; end if;
  c := gen_group_code(); update groups set code=c where id=gid; return c; end $function$
;

CREATE OR REPLACE FUNCTION public.remove_member(gid uuid, uid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r text; nxt uuid; begin
  if not (is_group_admin(gid) or uid=auth.uid()) then raise exception 'Not allowed'; end if;
  select role into r from group_members where group_id=gid and user_id=uid and left_at is null;
  if not found then raise exception 'Not a member'; end if;
  update group_members set left_at=now() where group_id=gid and user_id=uid;
  if r='admin' and not exists(select 1 from group_members where group_id=gid and left_at is null and role='admin') then
    select user_id into nxt from group_members where group_id=gid and left_at is null order by joined_at limit 1;
    if nxt is not null then update group_members set role='admin' where group_id=gid and user_id=nxt; end if; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.shares_group(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists(select 1 from group_members a join group_members b on a.group_id=b.group_id
   where a.user_id=auth.uid() and a.left_at is null and b.user_id=uid) $function$
;

drop trigger if exists expense_tracker_auth_user_created on auth.users;
CREATE TRIGGER expense_tracker_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_expense_tracker_new_user();

drop trigger if exists ga_group_app_email on auth.users;
CREATE TRIGGER ga_group_app_email AFTER UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION public.ga_sync_email();

drop trigger if exists ga_group_app_new_user on auth.users;
CREATE TRIGGER ga_group_app_new_user AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.ga_new_profile();

drop trigger if exists ga_group_app_phone on auth.users;
CREATE TRIGGER ga_group_app_phone AFTER INSERT OR UPDATE OF phone ON auth.users FOR EACH ROW EXECUTE FUNCTION public.ga_sync_phone();

drop trigger if exists on_auth_user_created on auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

drop trigger if exists profiles_fill_display_name on public.profiles;
CREATE TRIGGER profiles_fill_display_name BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_fill_display_name();

alter table public.et_members enable row level security;

alter table public.et_personal enable row level security;

alter table public.et_profiles enable row level security;

alter table public.et_rows enable row level security;

alter table public.expense_splits enable row level security;

alter table public.ga_expense_splits enable row level security;

alter table public.ga_group_expenses enable row level security;

alter table public.ga_group_invitations enable row level security;

alter table public.ga_group_members enable row level security;

alter table public.ga_groups enable row level security;

alter table public.ga_profiles enable row level security;

alter table public.ga_settlements enable row level security;

alter table public.group_expenses enable row level security;

alter table public.group_members enable row level security;

alter table public.groups enable row level security;

alter table public.profiles enable row level security;

alter table public.settlements enable row level security;

drop policy if exists d on public.ga_group_expenses;
create policy d on public.ga_group_expenses as PERMISSIVE for DELETE to public using ((public.ga_is_member(group_id) AND ((created_by = auth.uid()) OR public.ga_is_admin(group_id))));

drop policy if exists d on public.ga_settlements;
create policy d on public.ga_settlements as PERMISSIVE for DELETE to public using ((public.ga_is_member(group_id) AND (created_by = auth.uid())));

drop policy if exists es_sel on public.expense_splits;
create policy es_sel on public.expense_splits as PERMISSIVE for SELECT to public using ((EXISTS ( SELECT 1
   FROM public.group_expenses e
  WHERE ((e.id = expense_splits.expense_id) AND public.is_group_member(e.group_id)))));

drop policy if exists expense_splits_write_group_members on public.expense_splits;
create policy expense_splits_write_group_members on public.expense_splits as PERMISSIVE for ALL to authenticated using ((EXISTS ( SELECT 1
   FROM public.group_expenses e
  WHERE ((e.id = expense_splits.expense_id) AND ((e.added_by = auth.uid()) OR public.is_group_admin(e.group_id)))))) with check ((EXISTS ( SELECT 1
   FROM public.group_expenses e
  WHERE ((e.id = expense_splits.expense_id) AND public.is_group_member(e.group_id)))));

drop policy if exists ge_sel on public.group_expenses;
create policy ge_sel on public.group_expenses as PERMISSIVE for SELECT to public using (public.is_group_member(group_id));

drop policy if exists gm_sel on public.group_members;
create policy gm_sel on public.group_members as PERMISSIVE for SELECT to public using (public.is_group_member(group_id));

drop policy if exists gr_sel on public.groups;
create policy gr_sel on public.groups as PERMISSIVE for SELECT to public using (public.is_group_member(id));

drop policy if exists group_expenses_delete_author_or_admin on public.group_expenses;
create policy group_expenses_delete_author_or_admin on public.group_expenses as PERMISSIVE for DELETE to authenticated using (((added_by = auth.uid()) OR public.is_group_admin(group_id)));

drop policy if exists group_expenses_insert_members on public.group_expenses;
create policy group_expenses_insert_members on public.group_expenses as PERMISSIVE for INSERT to authenticated with check ((public.is_group_member(group_id) AND (added_by = auth.uid())));

drop policy if exists group_expenses_update_author_or_admin on public.group_expenses;
create policy group_expenses_update_author_or_admin on public.group_expenses as PERMISSIVE for UPDATE to authenticated using (((added_by = auth.uid()) OR public.is_group_admin(group_id))) with check (public.is_group_member(group_id));

drop policy if exists groups_create_self on public.groups;
create policy groups_create_self on public.groups as PERMISSIVE for INSERT to authenticated with check ((created_by = auth.uid()));

drop policy if exists groups_delete_admin on public.groups;
create policy groups_delete_admin on public.groups as PERMISSIVE for DELETE to authenticated using (public.is_group_admin(id));

drop policy if exists groups_update_admin on public.groups;
create policy groups_update_admin on public.groups as PERMISSIVE for UPDATE to authenticated using (public.is_group_admin(id)) with check (public.is_group_admin(id));

drop policy if exists members_delete_admin_or_self on public.group_members;
create policy members_delete_admin_or_self on public.group_members as PERMISSIVE for DELETE to authenticated using (((user_id = auth.uid()) OR public.is_group_admin(group_id)));

drop policy if exists members_insert_self on public.group_members;
create policy members_insert_self on public.group_members as PERMISSIVE for INSERT to authenticated with check ((user_id = auth.uid()));

drop policy if exists members_update_admin on public.group_members;
create policy members_update_admin on public.group_members as PERMISSIVE for UPDATE to authenticated using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

drop policy if exists pr_sel on public.profiles;
create policy pr_sel on public.profiles as PERMISSIVE for SELECT to public using (((id = auth.uid()) OR public.shares_group(id)));

drop policy if exists pr_upd on public.profiles;
create policy pr_upd on public.profiles as PERMISSIVE for UPDATE to public using ((id = auth.uid())) with check ((id = auth.uid()));

drop policy if exists r on public.ga_expense_splits;
create policy r on public.ga_expense_splits as PERMISSIVE for SELECT to public using ((EXISTS ( SELECT 1
   FROM public.ga_group_expenses e
  WHERE ((e.id = ga_expense_splits.expense_id) AND public.ga_is_member(e.group_id)))));

drop policy if exists r on public.ga_group_expenses;
create policy r on public.ga_group_expenses as PERMISSIVE for SELECT to public using (public.ga_is_member(group_id));

drop policy if exists r on public.ga_group_invitations;
create policy r on public.ga_group_invitations as PERMISSIVE for SELECT to public using (((invitee_id = auth.uid()) OR public.ga_is_admin(group_id)));

drop policy if exists r on public.ga_group_members;
create policy r on public.ga_group_members as PERMISSIVE for SELECT to public using (public.ga_is_member(group_id));

drop policy if exists r on public.ga_groups;
create policy r on public.ga_groups as PERMISSIVE for SELECT to public using (public.ga_is_member(id));

drop policy if exists r on public.ga_profiles;
create policy r on public.ga_profiles as PERMISSIVE for SELECT to public using (public.ga_sees_profile(id));

drop policy if exists r on public.ga_settlements;
create policy r on public.ga_settlements as PERMISSIVE for SELECT to public using (public.ga_is_member(group_id));

drop policy if exists se_sel on public.settlements;
create policy se_sel on public.settlements as PERMISSIVE for SELECT to public using (public.is_group_member(group_id));

drop policy if exists settlements_delete_author_or_admin on public.settlements;
create policy settlements_delete_author_or_admin on public.settlements as PERMISSIVE for DELETE to authenticated using (((added_by = auth.uid()) OR public.is_group_admin(group_id)));

drop policy if exists settlements_insert_members on public.settlements;
create policy settlements_insert_members on public.settlements as PERMISSIVE for INSERT to authenticated with check ((public.is_group_member(group_id) AND (added_by = auth.uid())));

drop policy if exists u on public.ga_profiles;
create policy u on public.ga_profiles as PERMISSIVE for UPDATE to public using ((id = auth.uid())) with check ((id = auth.uid()));

revoke all on table public.et_members from public, anon, authenticated;

revoke all on table public.et_personal from public, anon, authenticated;

revoke all on table public.et_profiles from public, anon, authenticated;

revoke all on table public.et_rows from public, anon, authenticated;

revoke all on sequence public.et_seq from public, anon, authenticated;

revoke all on table public.expense_splits from public, anon, authenticated;

revoke all on table public.ga_expense_splits from public, anon, authenticated;

revoke all on table public.ga_group_expenses from public, anon, authenticated;

revoke all on table public.ga_group_invitations from public, anon, authenticated;

revoke all on table public.ga_group_members from public, anon, authenticated;

revoke all on table public.ga_groups from public, anon, authenticated;

revoke all on table public.ga_profiles from public, anon, authenticated;

revoke all on table public.ga_settlements from public, anon, authenticated;

revoke all on table public.group_expenses from public, anon, authenticated;

revoke all on table public.group_members from public, anon, authenticated;

revoke all on table public.groups from public, anon, authenticated;

revoke all on table public.profiles from public, anon, authenticated;

revoke all on routine public.add_group_expense(uuid,text,numeric,text,uuid,date,text,text,uuid,jsonb) from public, anon, authenticated;

revoke all on routine public.create_group(text,text,integer) from public, anon, authenticated;

revoke all on routine public.create_shared_group(text,text) from public, anon, authenticated;

revoke all on routine public.delete_group_entry(text,uuid) from public, anon, authenticated;

revoke all on routine public.et2_create(text,jsonb) from public, anon, authenticated;

revoke all on routine public.et2_join(text) from public, anon, authenticated;

revoke all on routine public.et2_leave(text) from public, anon, authenticated;

revoke all on routine public.et2_me() from public, anon, authenticated;

revoke all on routine public.et2_p_pull(bigint) from public, anon, authenticated;

revoke all on routine public.et2_p_push(jsonb) from public, anon, authenticated;

revoke all on routine public.et2_pull(text,bigint) from public, anon, authenticated;

revoke all on routine public.et2_push(text,jsonb) from public, anon, authenticated;

revoke all on routine public.et2_set_profile(text,text) from public, anon, authenticated;

revoke all on routine public.et_create(text,jsonb) from public, anon, authenticated;

revoke all on routine public.et_pull(text,bigint) from public, anon, authenticated;

revoke all on routine public.et_push(text,jsonb) from public, anon, authenticated;

revoke all on routine public.ga_answer_invite(uuid,boolean) from public, anon, authenticated;

revoke all on routine public.ga_create_group(text) from public, anon, authenticated;

revoke all on routine public.ga_delete_group(uuid) from public, anon, authenticated;

revoke all on routine public.ga_invite_member(uuid,text) from public, anon, authenticated;

revoke all on routine public.ga_is_admin(uuid) from public, anon, authenticated;

revoke all on routine public.ga_is_member(uuid) from public, anon, authenticated;

revoke all on routine public.ga_join_group(text) from public, anon, authenticated;

revoke all on routine public.ga_new_code(uuid) from public, anon, authenticated;

revoke all on routine public.ga_new_profile() from public, anon, authenticated;

revoke all on routine public.ga_remove_member(uuid,uuid) from public, anon, authenticated;

revoke all on routine public.ga_save_expense(uuid,uuid,uuid,numeric,text,text,date,jsonb) from public, anon, authenticated;

revoke all on routine public.ga_sees_profile(uuid) from public, anon, authenticated;

revoke all on routine public.ga_settle(uuid,uuid,uuid,numeric) from public, anon, authenticated;

revoke all on routine public.ga_sync_email() from public, anon, authenticated;

revoke all on routine public.ga_sync_phone() from public, anon, authenticated;

revoke all on routine public.gen_group_code() from public, anon, authenticated;

revoke all on routine public.handle_expense_tracker_new_user() from public, anon, authenticated;

revoke all on routine public.handle_new_user() from public, anon, authenticated;

revoke all on routine public.is_group_admin(uuid) from public, anon, authenticated;

revoke all on routine public.is_group_member(uuid) from public, anon, authenticated;

revoke all on routine public.join_group(text) from public, anon, authenticated;

revoke all on routine public.join_shared_group(text) from public, anon, authenticated;

revoke all on routine public.profiles_fill_display_name() from public, anon, authenticated;

revoke all on routine public.record_settlement(uuid,uuid,uuid,numeric,date,uuid) from public, anon, authenticated;

revoke all on routine public.regenerate_group_code(uuid) from public, anon, authenticated;

revoke all on routine public.remove_member(uuid,uuid) from public, anon, authenticated;

revoke all on routine public.shares_group(uuid) from public, anon, authenticated;

revoke all on table public.settlements from public, anon, authenticated;

grant execute on routine public.add_group_expense(uuid,text,numeric,text,uuid,date,text,text,uuid,jsonb) to authenticated;

grant execute on routine public.add_group_expense(uuid,text,numeric,text,uuid,date,text,text,uuid,jsonb) to service_role;

grant execute on routine public.create_group(text,text,integer) to authenticated;

grant execute on routine public.create_group(text,text,integer) to service_role;

grant execute on routine public.create_shared_group(text,text) to authenticated;

grant execute on routine public.create_shared_group(text,text) to service_role;

grant execute on routine public.delete_group_entry(text,uuid) to authenticated;

grant execute on routine public.delete_group_entry(text,uuid) to service_role;

grant execute on routine public.et2_create(text,jsonb) to authenticated;

grant execute on routine public.et2_create(text,jsonb) to service_role;

grant execute on routine public.et2_join(text) to authenticated;

grant execute on routine public.et2_join(text) to service_role;

grant execute on routine public.et2_leave(text) to authenticated;

grant execute on routine public.et2_leave(text) to service_role;

grant execute on routine public.et2_me() to authenticated;

grant execute on routine public.et2_me() to service_role;

grant execute on routine public.et2_p_pull(bigint) to authenticated;

grant execute on routine public.et2_p_pull(bigint) to service_role;

grant execute on routine public.et2_p_push(jsonb) to authenticated;

grant execute on routine public.et2_p_push(jsonb) to service_role;

grant execute on routine public.et2_pull(text,bigint) to authenticated;

grant execute on routine public.et2_pull(text,bigint) to service_role;

grant execute on routine public.et2_push(text,jsonb) to authenticated;

grant execute on routine public.et2_push(text,jsonb) to service_role;

grant execute on routine public.et2_set_profile(text,text) to authenticated;

grant execute on routine public.et2_set_profile(text,text) to service_role;

grant execute on routine public.et_create(text,jsonb) to service_role;

grant DELETE on table public.et_members to service_role;

grant INSERT on table public.et_members to service_role;

grant MAINTAIN on table public.et_members to service_role;

grant REFERENCES on table public.et_members to service_role;

grant SELECT on table public.et_members to service_role;

grant TRIGGER on table public.et_members to service_role;

grant TRUNCATE on table public.et_members to service_role;

grant UPDATE on table public.et_members to service_role;

grant DELETE on table public.et_personal to service_role;

grant INSERT on table public.et_personal to service_role;

grant MAINTAIN on table public.et_personal to service_role;

grant REFERENCES on table public.et_personal to service_role;

grant SELECT on table public.et_personal to service_role;

grant TRIGGER on table public.et_personal to service_role;

grant TRUNCATE on table public.et_personal to service_role;

grant UPDATE on table public.et_personal to service_role;

grant DELETE on table public.et_profiles to service_role;

grant INSERT on table public.et_profiles to service_role;

grant MAINTAIN on table public.et_profiles to service_role;

grant REFERENCES on table public.et_profiles to service_role;

grant SELECT on table public.et_profiles to service_role;

grant TRIGGER on table public.et_profiles to service_role;

grant TRUNCATE on table public.et_profiles to service_role;

grant UPDATE on table public.et_profiles to service_role;

grant execute on routine public.et_pull(text,bigint) to service_role;

grant execute on routine public.et_push(text,jsonb) to service_role;

grant DELETE on table public.et_rows to service_role;

grant INSERT on table public.et_rows to service_role;

grant MAINTAIN on table public.et_rows to service_role;

grant REFERENCES on table public.et_rows to service_role;

grant SELECT on table public.et_rows to service_role;

grant TRIGGER on table public.et_rows to service_role;

grant TRUNCATE on table public.et_rows to service_role;

grant UPDATE on table public.et_rows to service_role;

grant SELECT on sequence public.et_seq to service_role;

grant UPDATE on sequence public.et_seq to service_role;

grant USAGE on sequence public.et_seq to service_role;

grant DELETE on table public.expense_splits to authenticated;

grant DELETE on table public.expense_splits to service_role;

grant INSERT on table public.expense_splits to authenticated;

grant INSERT on table public.expense_splits to service_role;

grant MAINTAIN on table public.expense_splits to authenticated;

grant MAINTAIN on table public.expense_splits to service_role;

grant REFERENCES on table public.expense_splits to authenticated;

grant REFERENCES on table public.expense_splits to service_role;

grant SELECT on table public.expense_splits to authenticated;

grant SELECT on table public.expense_splits to service_role;

grant TRIGGER on table public.expense_splits to authenticated;

grant TRIGGER on table public.expense_splits to service_role;

grant TRUNCATE on table public.expense_splits to authenticated;

grant TRUNCATE on table public.expense_splits to service_role;

grant UPDATE on table public.expense_splits to authenticated;

grant UPDATE on table public.expense_splits to service_role;

grant execute on routine public.ga_answer_invite(uuid,boolean) to authenticated;

grant execute on routine public.ga_answer_invite(uuid,boolean) to service_role;

grant execute on routine public.ga_create_group(text) to authenticated;

grant execute on routine public.ga_create_group(text) to service_role;

grant execute on routine public.ga_delete_group(uuid) to authenticated;

grant execute on routine public.ga_delete_group(uuid) to service_role;

grant DELETE on table public.ga_expense_splits to service_role;

grant INSERT on table public.ga_expense_splits to service_role;

grant MAINTAIN on table public.ga_expense_splits to service_role;

grant REFERENCES on table public.ga_expense_splits to service_role;

grant SELECT on table public.ga_expense_splits to authenticated;

grant SELECT on table public.ga_expense_splits to service_role;

grant TRIGGER on table public.ga_expense_splits to service_role;

grant TRUNCATE on table public.ga_expense_splits to service_role;

grant UPDATE on table public.ga_expense_splits to service_role;

grant DELETE on table public.ga_group_expenses to authenticated;

grant DELETE on table public.ga_group_expenses to service_role;

grant INSERT on table public.ga_group_expenses to service_role;

grant MAINTAIN on table public.ga_group_expenses to service_role;

grant REFERENCES on table public.ga_group_expenses to service_role;

grant SELECT on table public.ga_group_expenses to authenticated;

grant SELECT on table public.ga_group_expenses to service_role;

grant TRIGGER on table public.ga_group_expenses to service_role;

grant TRUNCATE on table public.ga_group_expenses to service_role;

grant UPDATE on table public.ga_group_expenses to service_role;

grant DELETE on table public.ga_group_invitations to service_role;

grant INSERT on table public.ga_group_invitations to service_role;

grant MAINTAIN on table public.ga_group_invitations to service_role;

grant REFERENCES on table public.ga_group_invitations to service_role;

grant SELECT on table public.ga_group_invitations to authenticated;

grant SELECT on table public.ga_group_invitations to service_role;

grant TRIGGER on table public.ga_group_invitations to service_role;

grant TRUNCATE on table public.ga_group_invitations to service_role;

grant UPDATE on table public.ga_group_invitations to service_role;

grant DELETE on table public.ga_group_members to service_role;

grant INSERT on table public.ga_group_members to service_role;

grant MAINTAIN on table public.ga_group_members to service_role;

grant REFERENCES on table public.ga_group_members to service_role;

grant SELECT on table public.ga_group_members to authenticated;

grant SELECT on table public.ga_group_members to service_role;

grant TRIGGER on table public.ga_group_members to service_role;

grant TRUNCATE on table public.ga_group_members to service_role;

grant UPDATE on table public.ga_group_members to service_role;

grant DELETE on table public.ga_groups to service_role;

grant INSERT on table public.ga_groups to service_role;

grant MAINTAIN on table public.ga_groups to service_role;

grant REFERENCES on table public.ga_groups to service_role;

grant SELECT on table public.ga_groups to authenticated;

grant SELECT on table public.ga_groups to service_role;

grant TRIGGER on table public.ga_groups to service_role;

grant TRUNCATE on table public.ga_groups to service_role;

grant UPDATE on table public.ga_groups to service_role;

grant execute on routine public.ga_invite_member(uuid,text) to authenticated;

grant execute on routine public.ga_invite_member(uuid,text) to service_role;

grant execute on routine public.ga_is_admin(uuid) to authenticated;

grant execute on routine public.ga_is_admin(uuid) to service_role;

grant execute on routine public.ga_is_member(uuid) to authenticated;

grant execute on routine public.ga_is_member(uuid) to service_role;

grant execute on routine public.ga_join_group(text) to authenticated;

grant execute on routine public.ga_join_group(text) to service_role;

grant execute on routine public.ga_new_code(uuid) to authenticated;

grant execute on routine public.ga_new_code(uuid) to service_role;

grant execute on routine public.ga_new_profile() to service_role;

grant DELETE on table public.ga_profiles to service_role;

grant INSERT on table public.ga_profiles to service_role;

grant MAINTAIN on table public.ga_profiles to service_role;

grant REFERENCES on table public.ga_profiles to service_role;

grant SELECT on table public.ga_profiles to authenticated;

grant SELECT on table public.ga_profiles to service_role;

grant TRIGGER on table public.ga_profiles to service_role;

grant TRUNCATE on table public.ga_profiles to service_role;

grant UPDATE (full_name) on table public.ga_profiles to authenticated;

grant UPDATE (upi_id) on table public.ga_profiles to authenticated;

grant UPDATE on table public.ga_profiles to service_role;

grant execute on routine public.ga_remove_member(uuid,uuid) to authenticated;

grant execute on routine public.ga_remove_member(uuid,uuid) to service_role;

grant execute on routine public.ga_save_expense(uuid,uuid,uuid,numeric,text,text,date,jsonb) to authenticated;

grant execute on routine public.ga_save_expense(uuid,uuid,uuid,numeric,text,text,date,jsonb) to service_role;

grant execute on routine public.ga_sees_profile(uuid) to authenticated;

grant execute on routine public.ga_sees_profile(uuid) to service_role;

grant execute on routine public.ga_settle(uuid,uuid,uuid,numeric) to authenticated;

grant execute on routine public.ga_settle(uuid,uuid,uuid,numeric) to service_role;

grant DELETE on table public.ga_settlements to authenticated;

grant DELETE on table public.ga_settlements to service_role;

grant INSERT on table public.ga_settlements to service_role;

grant MAINTAIN on table public.ga_settlements to service_role;

grant REFERENCES on table public.ga_settlements to service_role;

grant SELECT on table public.ga_settlements to authenticated;

grant SELECT on table public.ga_settlements to service_role;

grant TRIGGER on table public.ga_settlements to service_role;

grant TRUNCATE on table public.ga_settlements to service_role;

grant UPDATE on table public.ga_settlements to service_role;

grant execute on routine public.ga_sync_email() to service_role;

grant execute on routine public.ga_sync_phone() to service_role;

grant execute on routine public.gen_group_code() to anon;

grant execute on routine public.gen_group_code() to authenticated;

grant execute on routine public.gen_group_code() to public;

grant execute on routine public.gen_group_code() to service_role;

grant DELETE on table public.group_expenses to authenticated;

grant DELETE on table public.group_expenses to service_role;

grant INSERT on table public.group_expenses to authenticated;

grant INSERT on table public.group_expenses to service_role;

grant MAINTAIN on table public.group_expenses to authenticated;

grant MAINTAIN on table public.group_expenses to service_role;

grant REFERENCES on table public.group_expenses to authenticated;

grant REFERENCES on table public.group_expenses to service_role;

grant SELECT on table public.group_expenses to authenticated;

grant SELECT on table public.group_expenses to service_role;

grant TRIGGER on table public.group_expenses to authenticated;

grant TRIGGER on table public.group_expenses to service_role;

grant TRUNCATE on table public.group_expenses to authenticated;

grant TRUNCATE on table public.group_expenses to service_role;

grant UPDATE on table public.group_expenses to authenticated;

grant UPDATE on table public.group_expenses to service_role;

grant DELETE on table public.group_members to authenticated;

grant DELETE on table public.group_members to service_role;

grant INSERT on table public.group_members to authenticated;

grant INSERT on table public.group_members to service_role;

grant MAINTAIN on table public.group_members to authenticated;

grant MAINTAIN on table public.group_members to service_role;

grant REFERENCES on table public.group_members to authenticated;

grant REFERENCES on table public.group_members to service_role;

grant SELECT on table public.group_members to authenticated;

grant SELECT on table public.group_members to service_role;

grant TRIGGER on table public.group_members to authenticated;

grant TRIGGER on table public.group_members to service_role;

grant TRUNCATE on table public.group_members to authenticated;

grant TRUNCATE on table public.group_members to service_role;

grant UPDATE on table public.group_members to authenticated;

grant UPDATE on table public.group_members to service_role;

grant DELETE on table public.groups to authenticated;

grant DELETE on table public.groups to service_role;

grant INSERT on table public.groups to authenticated;

grant INSERT on table public.groups to service_role;

grant MAINTAIN on table public.groups to authenticated;

grant MAINTAIN on table public.groups to service_role;

grant REFERENCES on table public.groups to authenticated;

grant REFERENCES on table public.groups to service_role;

grant SELECT on table public.groups to authenticated;

grant SELECT on table public.groups to service_role;

grant TRIGGER on table public.groups to authenticated;

grant TRIGGER on table public.groups to service_role;

grant TRUNCATE on table public.groups to authenticated;

grant TRUNCATE on table public.groups to service_role;

grant UPDATE on table public.groups to authenticated;

grant UPDATE on table public.groups to service_role;

grant execute on routine public.handle_expense_tracker_new_user() to service_role;

grant execute on routine public.handle_new_user() to service_role;

grant execute on routine public.is_group_admin(uuid) to authenticated;

grant execute on routine public.is_group_admin(uuid) to service_role;

grant execute on routine public.is_group_member(uuid) to authenticated;

grant execute on routine public.is_group_member(uuid) to service_role;

grant execute on routine public.join_group(text) to authenticated;

grant execute on routine public.join_group(text) to service_role;

grant execute on routine public.join_shared_group(text) to authenticated;

grant execute on routine public.join_shared_group(text) to service_role;

grant DELETE on table public.profiles to authenticated;

grant DELETE on table public.profiles to service_role;

grant INSERT on table public.profiles to authenticated;

grant INSERT on table public.profiles to service_role;

grant MAINTAIN on table public.profiles to authenticated;

grant MAINTAIN on table public.profiles to service_role;

grant REFERENCES on table public.profiles to authenticated;

grant REFERENCES on table public.profiles to service_role;

grant SELECT on table public.profiles to authenticated;

grant SELECT on table public.profiles to service_role;

grant TRIGGER on table public.profiles to authenticated;

grant TRIGGER on table public.profiles to service_role;

grant TRUNCATE on table public.profiles to authenticated;

grant TRUNCATE on table public.profiles to service_role;

grant UPDATE on table public.profiles to authenticated;

grant UPDATE on table public.profiles to service_role;

grant execute on routine public.profiles_fill_display_name() to anon;

grant execute on routine public.profiles_fill_display_name() to authenticated;

grant execute on routine public.profiles_fill_display_name() to public;

grant execute on routine public.profiles_fill_display_name() to service_role;

grant execute on routine public.record_settlement(uuid,uuid,uuid,numeric,date,uuid) to authenticated;

grant execute on routine public.record_settlement(uuid,uuid,uuid,numeric,date,uuid) to service_role;

grant execute on routine public.regenerate_group_code(uuid) to authenticated;

grant execute on routine public.regenerate_group_code(uuid) to service_role;

grant execute on routine public.remove_member(uuid,uuid) to authenticated;

grant execute on routine public.remove_member(uuid,uuid) to service_role;

grant DELETE on table public.settlements to authenticated;

grant DELETE on table public.settlements to service_role;

grant INSERT on table public.settlements to authenticated;

grant INSERT on table public.settlements to service_role;

grant MAINTAIN on table public.settlements to authenticated;

grant MAINTAIN on table public.settlements to service_role;

grant REFERENCES on table public.settlements to authenticated;

grant REFERENCES on table public.settlements to service_role;

grant SELECT on table public.settlements to authenticated;

grant SELECT on table public.settlements to service_role;

grant TRIGGER on table public.settlements to authenticated;

grant TRIGGER on table public.settlements to service_role;

grant TRUNCATE on table public.settlements to authenticated;

grant TRUNCATE on table public.settlements to service_role;

grant UPDATE on table public.settlements to authenticated;

grant UPDATE on table public.settlements to service_role;

grant execute on routine public.shares_group(uuid) to authenticated;

grant execute on routine public.shares_group(uuid) to service_role;

alter table public.ga_profiles drop constraint if exists ga_profiles_upi_id_format;
alter table public.ga_profiles add constraint ga_profiles_upi_id_format CHECK (((upi_id IS NULL) OR ((char_length(upi_id) <= 321) AND (upi_id ~ '^[A-Za-z0-9_.-]{2,}@[A-Za-z0-9_.-]{2,}$'::text))));
