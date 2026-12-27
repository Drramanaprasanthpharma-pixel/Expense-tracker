# Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. Data is saved in your browser; with an account it also follows you to any device. Groups are shared with invite codes. Supabase provides the accounts and sync.

## Accounts: register and log in with an emailed code
Everyone registers with **full name, phone number (with country code) and email address**, all mandatory. The email is verified with a one-time code. Logging in later is just **email + emailed code**: no password and no SMS. The phone number is a profile detail only, not a way to log in.

**Set up Supabase (once)**
1. SQL Editor: run `supabase/setup.sql`, `supabase/setup-login.sql`, then `supabase/setup-email-login.sql` (safe to re-run; it deletes nothing). The same change is in `supabase/migrations/20261226200000_email_login_profile.sql` and replaces the earlier phone-verification rule.
2. Authentication, Emails, Templates: make sure **Magic Link**, **Confirm signup** and **Change Email Address** show the code. Keep the existing link and add a line such as `Your code: {{ .Token }}`, so other apps in the same Supabase project keep working.
3. Authentication, Emails, SMTP Settings: connect your own email service (for example Resend or Brevo). Supabase's built-in mailer only emails your own team members and allows a couple of emails per hour.
4. Turn the Phone provider off; it is not used.
5. `js/config.js` holds the project URL and publishable key. `login: true` makes accounts mandatory; `login: false` keeps the app local-only; cloud sync requires login.

**Existing data and accounts**
- Expenses stored on a device are kept. On first login they are uploaded to the account that logs in.
- Accounts made with the earlier phone logins are upgraded, not duplicated: on the login screen choose "I had an account with phone + secret code", sign in once, then add and verify an email. The account id stays the same, so its expenses, profile and group memberships stay linked.
- The same email always opens the same account. Registering with an email that already exists just logs in and keeps the saved profile.

**How it behaves**
- Personal income and expenses are private to the account. Groups are shared with people who join using the invite code.
- **Log out** (Settings) removes the data from that device only; it stays in the account.
- A new code can be requested after 60 seconds; codes expire after about an hour (Supabase default).

## App features
- Personal income and expense tracking, summaries, charts and reports.
- Group expenses, equal/custom splits, balances and settlement suggestions.
- Optional group sharing through Supabase invite codes (signed-in accounts only).
- WhatsApp report sharing and JSON backup/restore.

## Run locally
Open `index.html` or run `python3 -m http.server 8000`.

## Structure
```
index.html
css/style.css, css/responsive.css
js/storage.js      LocalStorage persistence
js/settlements.js  split, balance and settlement maths (integer paise)
js/charts.js       SVG charts
js/config.js       Supabase URL, publishable key, login on/off
js/auth.js         email-code login (no password), one-time upgrade of old accounts
js/login.js        register and log-in screens
js/sync.js         sync of private expenses and groups
supabase/          setup.sql, setup-login.sql, setup-email-login.sql, migrations/
js/app.js          helpers, modal, navigation
js/individual.js   individual mode
js/groups.js       groups, group expenses, settlements UI
js/dashboard.js    dashboard, reports, settings
tests/*.test.js
```

## Tests
Run `node tests/settlements.test.js`, `node tests/sync.test.js`, `node tests/auth.test.js` and `node tests/account-sync.test.js`.

## Deploy
Vercel: import this repository, leave Framework as "Other" and leave build and output settings empty.
