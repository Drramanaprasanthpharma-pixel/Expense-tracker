
create or replace function public.create_shared_group(p_name text, p_description text default null)
returns jsonb language plpgsql security definer set search_path=public
as $$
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
$$;

create or replace function public.join_shared_group(p_code text)
returns jsonb language plpgsql security definer set search_path=public
as $$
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
$$;

grant execute on function public.create_shared_group(text,text) to authenticated;
grant execute on function public.join_shared_group(text) to authenticated;
