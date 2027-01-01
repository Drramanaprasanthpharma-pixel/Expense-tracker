# Android release checklist

## Current build path
- Capacitor wraps the existing web application.
- Proposed package ID: in.expensetracker.app (confirm availability/ownership before publication).
- CI runs Node tests and creates a debug Android App Bundle artifact.

## Before production signing
1. Confirm final package ID and legal publisher identity.
2. Create a dedicated upload keystore locally. Never commit it.
3. Configure CI secrets for keystore data, keystore password, key alias and key password; add release signing before producing a release AAB.
4. Back up the keystore securely.
5. Verify Supabase Auth redirect/deep-link settings and production HTTPS origins.
6. Replace all placeholders in PRIVACY_POLICY.md and publish it at a stable public HTTPS URL.
7. Test account deletion in a non-production Supabase project first.
8. Test on physical Android devices: sign-in, session restore, expenses, group invites, split rounding, settlements, UPI handoff, offline recovery, accessibility and account deletion.

## Play Console
The repository cannot create a Play Console account, pay its registration fee, complete identity verification or accept legal declarations on the publisher's behalf. The publisher must do those steps directly. New personal developer accounts may have additional closed-testing and production-access requirements.
