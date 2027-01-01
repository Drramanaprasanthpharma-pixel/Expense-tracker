-- Group-only expense tracker. Safe namespaced install: existing public tables/functions and auth triggers are left untouched.
begin;
create table public.ga_profiles(
  id uuid primary key references auth.users on delete cascade,
  user_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  full_name text not null check (char_length(full_name) between 2 and 60),
  email text not null, phone text check (char_length(phone)<=20), created_at timestamptz not null default now());
create table public.ga_groups(
  id uuid primary key default gen_random_uuid(),
  group_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),
  name text not null check (char_length(name) between 2 and 60),
  created_by uuid not null references public.ga_profiles, created_at timestamptz not null default now());
create table public.ga_group_members(
  group_id uuid references public.ga_groups on delete cascade, user_id uuid references public.ga_profiles,
  role text not null default 'member' check (role in ('admin','member')),
  active boolean not null default true, primary key(group_id,user_id));
create table public.ga_group_invitations(
  id uuid primary key default gen_random_uuid(), group_id uuid not null references public.ga_groups on delete cascade,
  invitee_id uuid not null references public.ga_profiles, invited_by uuid not null references public.ga_profiles,
  group_name text not null, inviter_name text not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined')));
create unique index one_pending_invite on public.ga_group_invitations(group_id,invitee_id) where status='pending';
create table public.ga_group_expenses(
  id uuid primary key default gen_random_uuid(), group_id uuid not null references public.ga_groups on delete cascade,
  paid_by uuid not null, created_by uuid not null references public.ga_profiles,
  amount numeric(12,2) not null check (amount>0), category text not null,
  description text not null check (char_length(description) between 1 and 200), spent_on date not null,
  foreign key(group_id,paid_by) references public.ga_group_members);
create table public.ga_expense_splits(
  expense_id uuid references public.ga_group_expenses on delete cascade, user_id uuid references public.ga_profiles,
  share numeric(12,2) not null check (share>=0), primary key(expense_id,user_id));
create table public.ga_settlements(
  id uuid primary key default gen_random_uuid(), group_id uuid not null references public.ga_groups on delete cascade,
  from_user uuid not null, to_user uuid not null, created_by uuid not null references public.ga_profiles,
  amount numeric(12,2) not null check (amount>0), settled_on date not null default current_date,
  check (from_user<>to_user),
  foreign key(group_id,from_user) references public.ga_group_members,
  foreign key(group_id,to_user) references public.ga_group_members);
create index on public.ga_group_members(user_id);
create index on public.ga_group_invitations(invitee_id);
create index on public.ga_group_expenses(group_id,spent_on desc);
create index on public.ga_expense_splits(user_id);
create index on public.ga_settlements(group_id);

create function public.ga_is_member(g uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from ga_group_members where group_id=g and user_id=auth.uid() and active) $$;
create function public.ga_is_admin(g uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from ga_group_members where group_id=g and user_id=auth.uid() and active and role='admin') $$;
create function public.ga_sees_profile(u uuid) returns boolean language sql stable security definer set search_path=public as
$$ select u=auth.uid() or exists(select 1 from ga_group_members a join ga_group_members b using(group_id) where a.user_id=auth.uid() and a.active and b.user_id=u) $$;

create function public.ga_new_profile() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into ga_profiles(id,full_name,email) values(new.id, case when char_length(btrim(coalesce(new.raw_user_meta_data->>'full_name','')))>=2 then left(btrim(new.raw_user_meta_data->>'full_name'),60) else 'New user' end, coalesce(new.email,''))
  on conflict do nothing; return new;
end $$;
create trigger ga_group_app_new_user after insert on auth.users for each row execute function public.ga_new_profile();
insert into public.ga_profiles(id,full_name,email) select id,'New user',coalesce(email,'') from auth.users;
create function public.ga_sync_email() returns trigger language plpgsql security definer set search_path=public as
$$ begin update ga_profiles set email=coalesce(new.email,'') where id=new.id; return new; end $$;
create trigger ga_group_app_email after update of email on auth.users for each row execute function public.ga_sync_email();

create function public.ga_create_group(p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare g uuid; begin
  insert into ga_groups(name,created_by) values(btrim(p_name),auth.uid()) returning id into g;
  insert into ga_group_members values(g,auth.uid(),'admin',true); return g;
end $$;
create function public.ga_invite_member(p_group uuid, p_who text) returns void language plpgsql security definer set search_path=public as $$
declare u uuid; begin
  if not ga_is_admin(p_group) then raise exception 'Only group admins can invite'; end if;
  select id into u from ga_profiles where user_code=upper(btrim(p_who)) or lower(email)=lower(btrim(p_who));
  if u is null then raise exception 'No registered user has that ID or email'; end if;
  if exists(select 1 from ga_group_members where group_id=p_group and user_id=u and active) then raise exception 'Already a member'; end if;
  insert into ga_group_invitations(group_id,invitee_id,invited_by,group_name,inviter_name)
  select p_group,u,auth.uid(),g.name,p.full_name from ga_groups g, ga_profiles p where g.id=p_group and p.id=auth.uid()
  on conflict do nothing;
end $$;
create function public.ga_answer_invite(p_id uuid, p_accept boolean) returns void language plpgsql security definer set search_path=public as $$
declare g uuid; begin
  update ga_group_invitations set status=case when p_accept then 'accepted' else 'declined' end
  where id=p_id and invitee_id=auth.uid() and status='pending' returning group_id into g;
  if g is null then raise exception 'Invitation not found'; end if;
  if p_accept then insert into ga_group_members values(g,auth.uid(),'member',true) on conflict(group_id,user_id) do update set active=true, role='member'; end if;
end $$;
create function public.ga_save_expense(p_id uuid,p_group uuid,p_paid_by uuid,p_amount numeric,p_category text,p_description text,p_date date,p_splits jsonb)
returns void language plpgsql security definer set search_path=public as $$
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
end $$;
create function public.ga_settle(p_group uuid,p_from uuid,p_to uuid,p_amount numeric) returns void language plpgsql security definer set search_path=public as $$
begin
  if not ga_is_member(p_group) or auth.uid() not in (p_from,p_to) then raise exception 'Only the payer or receiver can mark this settled'; end if;
  insert into ga_settlements(group_id,from_user,to_user,created_by,amount) values(p_group,p_from,p_to,auth.uid(),p_amount);
end $$;
create function public.ga_remove_member(p_group uuid,p_user uuid) returns void language plpgsql security definer set search_path=public as $$
declare bal numeric; begin
  perform 1 from ga_groups where id=p_group for update;
  if not (ga_is_admin(p_group) or (p_user=auth.uid() and ga_is_member(p_group))) then raise exception 'Not allowed'; end if;
  if exists(select 1 from ga_group_members where group_id=p_group and user_id=p_user and role='admin') then raise exception 'The group admin cannot be removed'; end if;
  select coalesce((select sum(amount) from ga_group_expenses where group_id=p_group and paid_by=p_user),0)
   - coalesce((select sum(s.share) from ga_expense_splits s join ga_group_expenses e on e.id=s.expense_id where e.group_id=p_group and s.user_id=p_user),0)
   + coalesce((select sum(case when from_user=p_user then amount else -amount end) from ga_settlements where group_id=p_group and p_user in(from_user,to_user)),0) into bal;
  if bal<>0 then raise exception 'Settle this member''s balance first'; end if;
  update ga_group_members set active=false where group_id=p_group and user_id=p_user;
end $$;

do $$ declare t text; f record; begin
  foreach t in array array['ga_profiles','ga_groups','ga_group_members','ga_group_invitations','ga_group_expenses','ga_expense_splits','ga_settlements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  for f in select oid::regprocedure s from pg_proc where pronamespace='public'::regnamespace and proname in
    ('ga_is_member','ga_is_admin','ga_sees_profile','ga_new_profile','ga_sync_email','ga_create_group','ga_invite_member','ga_answer_invite','ga_save_expense','ga_settle','ga_remove_member') loop
    execute format('revoke all on function %s from public, anon', f.s);
    execute format('grant execute on function %s to authenticated', f.s);
  end loop; end $$;
grant update(full_name,phone) on public.ga_profiles to authenticated;
grant delete on public.ga_group_expenses, public.ga_settlements to authenticated;
create policy r on public.ga_profiles for select using (ga_sees_profile(id));
create policy u on public.ga_profiles for update using (id=auth.uid()) with check (id=auth.uid());
create policy r on public.ga_groups for select using (ga_is_member(id));
create policy r on public.ga_group_members for select using (ga_is_member(group_id));
create policy r on public.ga_group_invitations for select using (invitee_id=auth.uid() or ga_is_admin(group_id));
create policy r on public.ga_group_expenses for select using (ga_is_member(group_id));
create policy d on public.ga_group_expenses for delete using (ga_is_member(group_id) and (created_by=auth.uid() or ga_is_admin(group_id)));
create policy r on public.ga_expense_splits for select using (exists(select 1 from public.ga_group_expenses e where e.id=expense_id and ga_is_member(e.group_id)));
create policy r on public.ga_settlements for select using (ga_is_member(group_id));
create policy d on public.ga_settlements for delete using (ga_is_member(group_id) and created_by=auth.uid());
commit;
notify pgrst,'reload schema';
