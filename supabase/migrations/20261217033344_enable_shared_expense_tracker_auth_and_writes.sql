
create or replace function public.handle_expense_tracker_new_user()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
 insert into public.profiles(id,display_name)
 values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''),split_part(new.email,'@',1)))
 on conflict(id) do update set display_name=excluded.display_name;
 return new;
end;
$$;
drop trigger if exists expense_tracker_auth_user_created on auth.users;
create trigger expense_tracker_auth_user_created after insert on auth.users
for each row execute procedure public.handle_expense_tracker_new_user();

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;

drop policy if exists "groups_create_self" on public.groups;
create policy "groups_create_self" on public.groups for insert to authenticated with check(created_by=auth.uid());
drop policy if exists "groups_update_admin" on public.groups;
create policy "groups_update_admin" on public.groups for update to authenticated using(public.is_group_admin(id)) with check(public.is_group_admin(id));
drop policy if exists "groups_delete_admin" on public.groups;
create policy "groups_delete_admin" on public.groups for delete to authenticated using(public.is_group_admin(id));

drop policy if exists "members_insert_self" on public.group_members;
create policy "members_insert_self" on public.group_members for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "members_update_admin" on public.group_members;
create policy "members_update_admin" on public.group_members for update to authenticated using(public.is_group_admin(group_id)) with check(public.is_group_admin(group_id));
drop policy if exists "members_delete_admin_or_self" on public.group_members;
create policy "members_delete_admin_or_self" on public.group_members for delete to authenticated using(user_id=auth.uid() or public.is_group_admin(group_id));

drop policy if exists "group_expenses_insert_members" on public.group_expenses;
create policy "group_expenses_insert_members" on public.group_expenses for insert to authenticated with check(public.is_group_member(group_id) and added_by=auth.uid());
drop policy if exists "group_expenses_update_author_or_admin" on public.group_expenses;
create policy "group_expenses_update_author_or_admin" on public.group_expenses for update to authenticated using(added_by=auth.uid() or public.is_group_admin(group_id)) with check(public.is_group_member(group_id));
drop policy if exists "group_expenses_delete_author_or_admin" on public.group_expenses;
create policy "group_expenses_delete_author_or_admin" on public.group_expenses for delete to authenticated using(added_by=auth.uid() or public.is_group_admin(group_id));

drop policy if exists "expense_splits_write_group_members" on public.expense_splits;
create policy "expense_splits_write_group_members" on public.expense_splits for all to authenticated
using(exists(select 1 from public.group_expenses e where e.id=expense_id and (e.added_by=auth.uid() or public.is_group_admin(e.group_id))))
with check(exists(select 1 from public.group_expenses e where e.id=expense_id and public.is_group_member(e.group_id)));

drop policy if exists "settlements_insert_members" on public.settlements;
create policy "settlements_insert_members" on public.settlements for insert to authenticated with check(public.is_group_member(group_id) and added_by=auth.uid());
drop policy if exists "settlements_delete_author_or_admin" on public.settlements;
create policy "settlements_delete_author_or_admin" on public.settlements for delete to authenticated using(added_by=auth.uid() or public.is_group_admin(group_id));

do $$ begin alter publication supabase_realtime add table public.groups; exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.group_members; exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.group_expenses; exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.expense_splits; exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.settlements; exception when duplicate_object then null; when undefined_object then null; end $$;
