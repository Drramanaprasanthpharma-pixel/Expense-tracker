-- UPI ID for friend settlements. Safe to run more than once; existing rows are unchanged.
begin;
alter table public.ga_profiles add column if not exists upi_id text;
alter table public.ga_profiles drop constraint if exists ga_profiles_upi_id_format;
alter table public.ga_profiles add constraint ga_profiles_upi_id_format
  check (upi_id is null or (char_length(upi_id) <= 321 and upi_id ~ '^[A-Za-z0-9_.-]{2,}@[A-Za-z0-9_.-]{2,}$'));
grant update(upi_id) on public.ga_profiles to authenticated;
commit;
notify pgrst,'reload schema';
