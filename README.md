# Smart Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. No backend, no database, no build step, no dependencies. Data is saved in your browser (LocalStorage).

## Run locally
Open `index.html` in a browser. Or serve the folder: `python3 -m http.server 8000`, then visit http://localhost:8000

## Features
- **Individual mode:** add, edit and delete expenses and income (type, title, amount, category, date, payment method, notes), with Today’s expenses, Today’s income, Month expenses and Month balance, search, filter by category, month and day, monthly and category summaries.
- **Group mode:** create groups, add, rename and remove members, equal or custom splits, who paid, balances, settlement suggestions (fewest payments), mark settlements paid, monthly group reports.
- **Dashboard and reports:** totals, this month, recent transactions, category donut chart, last 6 months.
- **Settings:** export and import a JSON backup, clear all data (with confirmation).

## Important: groups are local to one browser
Invite codes and group membership exist only in the browser's LocalStorage. Other phones or browsers cannot see your groups or join with a code. To move data to another device, use Settings, Export backup, then Import backup there. Clearing browser data deletes everything, so export backups regularly.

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
tests/settlements.test.js
```

## Tests
`node tests/settlements.test.js` checks the split, balance and settlement maths.

## Deploy
Vercel: import the repo, leave Framework as "Other" and leave build and output settings empty. `vercel.json` already disables the old Next.js settings. GitHub Pages also works from the repo root.
