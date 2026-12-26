# Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. Data is saved in your browser, with optional multi-device sync through Supabase.

## Registration and login
New users enter their full name and mobile number with country code. Supabase sends a one-time SMS code to verify ownership of the number. Returning users enter their mobile number and verify a fresh SMS code. No email address, password, or login-type selector is required.

The full name is collected during registration and stored as the user's profile. The phone number is the verified Auth identity. Configure a supported SMS provider (such as Twilio, Twilio Verify, MessageBird, or Vonage) and enable Phone sign-up in Supabase Auth before deploying. Configure rate limits and CAPTCHA to protect SMS sending from abuse. SMS delivery costs and local regulatory requirements may apply.

## Supabase setup
1. Run `supabase/setup.sql`.
2. Run `supabase/setup-login.sql`.
3. Enable Phone sign-in in Supabase Auth and configure a supported SMS provider.
4. Set the project URL and publishable key in `js/config.js`. Never put a service-role or secret key in browser code.

Existing email-auth accounts are not automatically converted to phone identities. Do not automatically mark historical profile numbers as verified; each account owner must prove control of their phone number first.

## App features
- Personal income and expense tracking, summaries, charts and reports.
- Group expenses, equal/custom splits, balances and settlement suggestions.
- Multi-device sync through Supabase.
- WhatsApp report sharing and JSON backup/restore.

## Run locally
Open `index.html` or run `python3 -m http.server 8000`.

## Tests
Run `node tests/settlements.test.js`, `node tests/sync.test.js`, and `node tests/auth.test.js`.

## Deploy
Vercel: import this repository, leave Framework as "Other" and leave build and output settings empty.
