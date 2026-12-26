# Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. Personal data is saved in your browser. Optional group sharing uses Supabase.

## Getting started
Enter your name and mobile number, then press Continue. There is no login type, email, password, SMS, OTP, or phone verification. Your name and number are used only as a local profile label on this device; they are not credentials and do not prove identity.

**Important:** Anyone with access to this browser profile can open its local expense data. Since there is no authentication, entering the same name and phone number on another device does not restore the same account or its data. Use the built-in JSON backup/restore to move personal data between devices.

## Supabase setup (optional group sharing)
1. Run `supabase/setup.sql` if you want shared groups.
2. Set the project URL and publishable key in `js/config.js`.
3. Do not enable Supabase Auth for this local-only profile flow. The phone-OTP login path is disabled.

## App features
- Personal income and expense tracking, summaries, charts and reports.
- Group expenses, equal/custom splits, balances and settlement suggestions.
- Optional group sharing through Supabase invite codes.
- WhatsApp report sharing and JSON backup/restore.

## Run locally
Open `index.html` or run `python3 -m http.server 8000`.

## Tests
Run `node tests/settlements.test.js` and `node tests/sync.test.js`.

## Deploy
Vercel: import this repository, leave Framework as "Other" and leave build and output settings empty.
