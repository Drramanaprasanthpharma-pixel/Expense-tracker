# Google Play release preparation

## Android release workflow

Run **Actions → Android bundle → Run workflow** after configuring these repository Actions secrets:

- `KEYSTORE_BASE64`: base64-encoded Play upload keystore (never commit the keystore).
- `KEYSTORE_PASSWORD`: keystore password.
- `KEY_ALIAS`: upload key alias.
- `KEY_PASSWORD`: upload key password.

The workflow generates the Capacitor Android project, creates Android launcher icons plus 512 × 512 store-icon and 1024 × 500 feature-graphic PNGs from the checked-in SVG sources, pins compile/target SDK to API 36, applies a monotonically increasing GitHub run-number version code, configures Gradle release signing, verifies the signed AAB, and uploads the AAB and listing graphics as a short-retention artifact.

Use a dedicated upload key. Enroll in Play App Signing in Play Console; do not use the Play app-signing private key as the CI upload key. Back up the upload keystore and passwords securely.

## Privacy and deletion

The public policy is `privacy.html`. The external deletion instructions are `delete-account.html`. Replace neither contact address nor policy claims without updating the Play Console declarations to match.

The in-app Profile screen has a Delete account action. It calls the authenticated `delete-account` Supabase Edge Function. The function:
1. Validates the caller's access token with Supabase Auth.
2. Uses a service-role-only database function to deactivate memberships, transfer group administration where another active member exists, remove pending invitations, pseudonymize the profile and redact expense descriptions authored by the deleted account.
3. Deletes the Supabase Auth user.

Shared expense and settlement amounts may remain in de-identified form to preserve other members' ledger history. Groups with no other active member are deleted. Verify the legal retention language and support process before publication.

## Remaining Play Console work

- Host `privacy.html` and `delete-account.html` on a stable public HTTPS domain and enter those URLs in Play Console.
- Upload a 512 × 512 app icon, 1024 × 500 feature graphic and phone screenshots.
- Complete Data Safety, Financial Features, content rating, target audience and app access declarations truthfully.
- Provide reliable reviewer access for the phone/password sign-in flow.
- Configure Play App Signing and upload the signed AAB to internal testing first.
- Test registration, login, password recovery, profile changes, groups, invitations, expense splits, settlements, UPI handoff and account deletion on physical Android devices.

## Important

The workflow requires the four signing secrets above. Do not enable production release publishing automatically. Keep the AAB workflow manual and review the generated artifact before uploading it to Play Console.
