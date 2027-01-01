# Expense Tracker — Group Expenses

A responsive, group-only expense tracker using Supabase Auth and Postgres.

## Safe installation in the existing Supabase project

This version uses namespaced `ga_*` tables and `ga_*` RPC functions in the `public` schema. It does **not** rename, drop, or overwrite the existing `profiles`, `groups`, `group_members`, `group_expenses`, `expense_splits`, `settlements`, legacy `et_*` tables, existing auth triggers, or existing functions.

1. Back up the Supabase project.
2. In Supabase SQL Editor, run `supabase/migrations/20261230052349_expense_tracker_group_expenses_202612280001.sql` once.
   The other group-app files are in `supabase/unrecorded/`; check the live schema before running any of them.
3. In Authentication → Providers, enable Email/password.
4. In Authentication → URL Configuration, add the deployed site URL and `http://localhost:3000` as redirect URLs.
5. Deploy this repository to Vercel, or run `npx serve`.

The migration creates a separate group-app data set (`ga_profiles`, `ga_groups`, `ga_group_members`, `ga_group_invitations`, `ga_group_expenses`, `ga_expense_splits`, `ga_settlements`). It creates its own auth profile/email triggers and does not modify other applications' triggers. Existing Auth users receive a profile row automatically. Existing email-code users can use **Forgot password?** to set a password, then update their name under Profile.

## Data note

This app starts with an empty group workspace. It does not import the previous `et_rows` history. The legacy records remain in the existing legacy table and are not touched by this migration.

## Test

```bash
node tests/settlements.test.js
```
