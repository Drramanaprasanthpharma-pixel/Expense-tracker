# Smart Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. No build step, no dependencies. Data is saved in your browser (LocalStorage), and groups can optionally sync across devices through Supabase.

## Run locally
Open `index.html` in a browser. Or serve the folder: `python3 -m http.server 8000`, then visit http://localhost:8000

## Features
- **Friendly Home:** a greeting, a first-run guide when empty, a mode-aware summary (Personal: spending, income, charts; Groups: your balance and each group at a glance), and a floating "Add" button on every page.
- **WhatsApp report:** Reports has "WhatsApp to my number" and "Share on WhatsApp" buttons. They open WhatsApp with the month report already typed (personal totals, group balances, who pays whom); you tap Send. Nothing is sent automatically.
- **Welcome screen:** on first launch the app asks for your name and mobile number before opening. They are saved only on the device (never uploaded) and can be edited in Settings.
- **Individual mode:** add, edit and delete expenses and income (type, title, amount, category, date, payment method, notes), with Today’s expenses, Today’s income, Month expenses and Month balance, search, filter by category, month and day, monthly and category summaries.
- **Group mode:** create groups, add, rename and remove members, equal or custom splits, who paid, balances, settlement suggestions (fewest payments), mark settlements paid, monthly group reports.
- **Dashboard and reports:** totals, this month, recent transactions, category donut chart, last 6 months.
- **Settings:** export and import a JSON backup, clear all data (with confirmation).

## Accounts: phone number + secret code
Each account is identified by its verified phone number. On normal logins, enter the phone number and your secret code; no SMS is sent. Your name is saved in the account profile. Supabase Auth stores the secret code as a salted password hash, not as readable text.

**Set up (once per existing account)**
1. Sign in using **Set up secret code**.
2. Verify that you own the registered phone number with one SMS code. This one-time verification is needed to protect existing accounts and their expense records.
3. Enter your name and create a secret code of at least 8 characters.
4. On future devices, use the same phone number and secret code. SMS is not needed for routine sign-in.

**Important**
- The one-time setup verification requires a working Supabase Phone OTP provider or a configured Supabase test number. This does not require Twilio specifically; use any supported provider already configured for the project.
- Do not use your name, date of birth, or an easy PIN as your secret code. Keep it private.
- Existing account IDs, personal expenses, profiles and group memberships are retained; the change adds password authentication to the same phone-authenticated Supabase user.
- The app still supports local-only use only if account login is disabled in configuration. In the deployed configuration, account login is required.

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
