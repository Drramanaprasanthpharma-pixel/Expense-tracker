# Smart Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. No build step, no dependencies. Data is saved in your browser (LocalStorage), and groups can optionally sync across devices through Supabase.

## Run locally
Open `index.html` in a browser. Or serve the folder: `python3 -m http.server 8000`, then visit http://localhost:8000

## Features
- **Friendly Home:** a greeting, a first-run guide when empty, a mode-aware summary (Personal: spending, income, charts; Groups: your balance and each group at a glance), and a floating "Add" button on every page.
- **WhatsApp report:** Reports has "WhatsApp to my number" and "Share on WhatsApp" buttons. They open WhatsApp with the month report already typed (personal totals, group balances, who pays whom); you tap Send. Nothing is sent automatically.
- **Registration:** full name, phone (with country code) and email are mandatory; the email is verified by a one-time code. Profile details can be edited in Settings.
- **Individual mode:** add, edit and delete expenses and income (type, title, amount, category, date, payment method, notes), with Today’s expenses, Today’s income, Month expenses and Month balance, search, filter by category, month and day, monthly and category summaries.
- **Group mode:** create groups, add, rename and remove members, equal or custom splits, who paid, balances, settlement suggestions (fewest payments), mark settlements paid, monthly group reports.
- **Dashboard and reports:** totals, this month, recent transactions, category donut chart, last 6 months.
- **Settings:** export and import a JSON backup, clear all data (with confirmation).

## Accounts: register and log in with an emailed code
Everyone registers with **full name, phone number (with country code) and email address**, all mandatory. The email is verified with a one-time code. Logging in later is just **email + emailed code**: no password and no SMS. The phone number is a profile detail only.

**Set up Supabase (once)**
1. SQL Editor: run `supabase/setup.sql`, `supabase/setup-login.sql`, then `supabase/setup-email-login.sql` (safe to re-run; it deletes nothing).
2. Authentication, Emails, Templates: make sure the **Magic Link**, **Confirm signup** and **Change Email Address** templates show the code. Keep the existing link and just add a line such as `Your code: {{ .Token }}`. Keeping the link means other apps that use the same Supabase project keep working.
3. Authentication, Emails, SMTP Settings: connect your own email service (for example Resend or Brevo). Supabase's built-in mailer only emails your own team members and allows a couple of emails per hour.
4. Optional: turn the Phone provider off again; it is not used.
5. `js/config.js` needs the project URL and the publishable key; `login: true` makes accounts mandatory.

**Existing data and accounts**
- Expenses stored on a device are kept. On first login they are uploaded to the account that logs in.
- Accounts made with the earlier phone + secret-code login are upgraded, not duplicated: on the login screen choose "I had an account with phone + secret code", sign in once, then add and verify an email. The account id stays the same, so its expenses, profile and group memberships stay linked.
- The same email always opens the same account. Registering with an email that already exists just logs in and keeps the saved profile.

**How it behaves**
- Personal income and expenses are private to the account. Groups are shared with people who join using the invite code.
- **Log out** (Settings) removes the data from that device only; it stays in the account.
- A new code can be requested after 60 seconds; codes expire after about an hour (Supabase default).

## Multi-device sync (groups)
Groups sync across phones and browsers using their **invite code** (8 letters and numbers). It is optional: without a Supabase config the app stays fully local.

**Set up (once, about 3 minutes)**
1. Create a free project at supabase.com.
2. SQL Editor: paste and run `supabase/setup.sql`.
3. Project Settings, API: copy the **Project URL** and the **anon / publishable key** into `js/config.js`.
4. Commit and deploy. Both values are meant to be public. Data is protected because the tables are locked and only the functions in the SQL files can touch them.

**Use**
- Create a group (Sync is ticked by default) and share the code. On another device: Groups, Join with code.
- Existing local groups: tap **Enable sync** on the group card.
- Changes upload a moment after you save; other devices pick them up within about 6 seconds, when the tab regains focus, or when you reopen the app. The header shows a cloud tick when synced. Settings has Sync now.
- **Leave group** removes it from this device only. **Delete** (trash icon) deletes it for everyone.
- Offline edits are kept and sync when you are back online.

**Good to know**
- Anyone who has the code can view and edit the group, so share it only with people you trust.
- If two people edit the same expense at the same moment, the last one saved wins. Different expenses never conflict.
- Export backups regularly.

## Structure
```
index.html
css/style.css, css/responsive.css
js/storage.js      LocalStorage persistence
js/settlements.js  split, balance and settlement maths (integer paise)
js/charts.js       SVG charts
js/app.js          helpers, modal, navigation
js/individual.js   individual mode
js/groups.js       groups, group expenses, settlements UI
js/dashboard.js    dashboard, reports, settings
tests/*.test.js
```

## Tests
`node tests/settlements.test.js` checks the split, balance and settlement maths. `node tests/sync.test.js` runs two simulated devices against an in-memory copy of the server functions.

## Deploy
Vercel: import the repo, leave Framework as "Other" and leave build and output settings empty. `vercel.json` already disables the old Next.js settings. GitHub Pages also works from the repo root.
