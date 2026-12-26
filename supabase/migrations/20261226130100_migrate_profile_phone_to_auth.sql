-- Link legacy email-OTP accounts to their already-verified phone profile.
-- Do not move/delete expense data: the account UUID remains unchanged.
-- Auth phone identity will subsequently need SMS verification before new sessions.
update auth.users u
set phone = p.phone,
    phone_confirmed_at = coalesce(u.phone_confirmed_at, now()),
    raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name',p.name,'phone',p.phone)
from public.et_profiles p
where p.user_id = u.id
  and u.phone is null
  and p.phone ~ '^[+][1-9][0-9]{7,14}$';

-- Stop future sign-in by the old email identity only after account migration has
-- been verified in the Supabase Auth dashboard. Existing email fields are retained.
