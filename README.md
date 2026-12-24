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

## Multi-device sync (groups)
Groups sync across phones and browsers using their **invite code** (8 letters and numbers). It is optional: without a Supabase config the app stays fully local.

**Set up (once, about 3 minutes)**
1. Create a free project at supabase.com.
2. SQL Editor: paste and run `supabase/setup.sql`.
3. Project Settings, API: copy the **Project URL** and the **anon / publishable key** into `js/config.js`:
   `window.ET_CONFIG = { url: "https://xxxx.supabase.co", key: "..." };`
4. Commit and deploy. Both values are meant to be public. Data is protected because the table is locked and only the three functions in `setup.sql` can touch it, each needing the exact invite code.

**Use**
- Create a group (Sync is ticked by default) and share the code. On another device: Groups, Join with code.
- Existing local groups: tap **Enable sync** on the group card.
- Changes upload a moment after you save and other devices pick them up within about 6 seconds, when the tab regains focus, or when you reopen the app. The header shows ☁ ✓ when synced. Settings has Sync now.
- **Leave group** removes it from this device only. **Delete** (trash icon) deletes it for everyone.
- Offline edits are kept and sync when you are back online.
- Individual income and expenses are not synced; they stay on the device.

**Good to know**
- Anyone who has the code can view and edit the group, so share it only with people you trust. Codes have about 1 trillion combinations.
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
tests/settlements.test.js, tests/sync.test.js
```

## Tests
`node tests/settlements.test.js` checks the split, balance and settlement maths. `node tests/sync.test.js` runs two simulated devices against an in-memory copy of the server functions.

## Deploy
Vercel: import the repo, leave Framework as "Other" and leave build and output settings empty. `vercel.json` already disables the old Next.js settings. GitHub Pages also works from the repo root.
