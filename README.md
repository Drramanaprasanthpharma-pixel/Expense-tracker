# Expense Tracker — Group Expenses

Responsive group-expense application built with HTML, CSS, JavaScript and Supabase.

## Current authentication
The current browser app uses Supabase phone-number/password authentication (international phone format) as implemented in `js/app.js`. Older email-code modules and tests remain in the repository and are not the active browser login flow. Configure Supabase phone authentication and the required SMS provider before relying on registration in production. Do not enable a second login mode until its UI, database profile handling and tests are aligned.

## Existing data and migrations
The group application uses namespaced `ga_*` tables and RPC functions in the `public` schema. Review and back up the Supabase project before applying migrations. Do not run old setup scripts blindly against a project that contains other apps. The migration history includes earlier `et_*` tables; these are separate from the active `ga_*` group app.

## Web app
Deploy the repository's root `index.html` and its `css/` and `js/` directories to your static host. Configure `js/config.js` with the Supabase project URL and publishable key only. Never put a Supabase secret/service-role key in browser code.

## Android wrapper
The `release/android-hardening` work adds Capacitor scaffolding. Run:

```bash
npm install
npm run android:prepare
npx cap add android
npx cap sync android
npx cap open android
```

The Android project is generated locally. CI currently builds a **debug** AAB for engineering checks; it is not a Play Store production-signed artifact. See `ANDROID_RELEASE.md` for remaining release work.

## Tests

```bash
npm test
```

Some legacy tests may expose drift between the older email-code sync client and the active group app; treat failures as blockers rather than skipping them.
