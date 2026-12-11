# Smart Expense Tracker (core build)
1. Create a Supabase project; run `supabase/schema.sql` in the SQL editor.
2. `cp .env.example .env.local` and fill the Supabase URL + anon key.
3. `npm install && npm run dev`; deploy on Vercel with the same two env vars.
Included: auth, income/expense entry, dashboard + category pie, search/delete, family creation, RLS data separation.
Not yet built: invitations & roles UI, budgets/goals UI, reports/exports, recurring, notifications, receipts, dark-mode toggle, demo data.

## Group expenses
Run `supabase/groups.sql` once in the Supabase SQL editor (after schema.sql). No new environment variables. Calculation tests: `node scripts/test-groups.mjs`.
