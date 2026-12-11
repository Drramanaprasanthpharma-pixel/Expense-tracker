# Smart Expense Tracker (core build)
1. Create a Supabase project; run `supabase/schema.sql` in the SQL editor.
2. `cp .env.example .env.local` and fill the Supabase URL + anon key.
3. `npm install && npm run dev`; deploy on Vercel with the same two env vars.
Included: auth, income/expense entry, dashboard + category pie, search/delete, family creation, RLS data separation.
Not yet built: invitations & roles UI, budgets/goals UI, reports/exports, recurring, notifications, receipts, dark-mode toggle, demo data.

## Group expenses
Added: Individual / Group mode switch, groups with invite codes, equal and custom splits, balances, settlement suggestions, monthly view.
1. In the Supabase SQL editor, run `supabase/groups.sql` once, after `supabase/schema.sql`. It is additive and leaves existing tables untouched.
2. No new environment variables: the same `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. In Vercel tick Production and Preview.
3. Calculation tests: `node scripts/test-groups.mjs`.
Accounts: sign-up is disabled on the login screen, so create users in Supabase under Authentication, Users, Add user.
