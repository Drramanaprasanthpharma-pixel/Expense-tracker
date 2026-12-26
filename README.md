# Expense Tracker

A frontend-only expense tracker in plain HTML, CSS and JavaScript. Data is saved in your browser, with optional multi-device sync through Supabase.

## Registration and login
Every account requires a full name, phone number with country code, and email address. The email is verified with a one-time password (OTP) during registration. Every future login also uses an OTP sent to the registered email.

Phone number is profile information only. It is never used for SMS verification. There is no phone OTP, SMS, password, or secret-code login.

For Supabase, enable email sign-up and email confirmations. In **Authentication → Email Templates**, set both **Confirm sign up** and **Magic link or OTP** templates to use `{{ .Token }}`, not `{{ .ConfirmationURL }}`, so the user enters a code rather than following a link. Configure a production SMTP provider before public launch; Supabase's default mail service is intended for limited testing.

## Supabase setup
1. Run `supabase/setup.sql`.
2. Run `supabase/setup-login.sql`.
3. Enable email sign-up and email confirmations in Supabase Auth. Disable the Phone provider if it was previously enabled.
4. Configure both OTP email templates as described above.
5. Set the project URL and publishable key in `js/config.js`. Never put a service-role or secret key in browser code.

For an existing database, apply `supabase/migrations/202612260001_email_otp_profile.sql`. It updates profile storage and does not delete users or expense rows.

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