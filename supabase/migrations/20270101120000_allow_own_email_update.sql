-- Lets a signed-in user set the alert email on their own profile (row policy "u" limits it to own row).
grant update (email) on public.ga_profiles to authenticated;
