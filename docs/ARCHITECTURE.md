# Android + Google architecture report (Phase 1) and honest status

## Current app (inspected)
Vanilla JS, no build step. `storage.js` (LocalStorage, one global `Store`), `settlements.js` (integer-paise split/balance/suggest, UMD, tested), `charts.js`, `app.js` (modal/nav), `individual.js`, `groups.js`, `dashboard.js`. Group data is one JSON blob; members are names, not identities. Individual income is not a separate type yet (only expenses). All of this must change for identity-based groups.

## Target architecture
- **Shell:** Capacitor Android wraps the existing web UI. Native plugins for Google sign-in, encrypted SQLite, Keystore, secure token storage.
- **Data:** encrypted SQLite per Google account (DB file named by hashed account id). Storage layer becomes an async interface; `Store` callers change from sync to async.
- **Groups:** every change is an immutable event (`js/sync-core.js`). State = replay of events sorted by (Lamport clock, author, id). Same events in any order give the same state.
- **Durable group record:** Google Drive shared folder with one file per event. **Live nudge:** WebSocket relay carrying only event ids. **Email:** Gmail API from the payer's own account (`js/email-core.js` outbox).
- **Personal backup:** AES-GCM encrypted file in Drive `appDataFolder`.

## Risks that change the design (decide before Phase 5-8)
1. **Drive scope.** `appDataFolder` is private to one user and cannot be shared. Group folders need Drive scopes, and the backup itself needs `drive.appdata`. With the narrow `drive.file` scope, an app only sees files it created or the user explicitly opened (Google Picker), so an invited member's phone cannot automatically discover a folder the owner shared, and the Changes API only reports files the app can access. The full `drive` scope is a **restricted scope**: public release needs Google verification plus a paid third-party security assessment. Options: (a) `drive.file` plus an in-app "open the shared group folder" step per member, (b) full `drive` for a small closed test group (up to 100 test users, tokens expire every 7 days in Testing mode), (c) go through restricted-scope verification.
2. **Android auth.** Credential Manager proves *who the user is* (ID token). It does not return Drive or Gmail access tokens. Those need the separate Android authorization flow with each scope consented, via a Capacitor plugin that supports it.
3. **Gmail.** `gmail.send` is a sensitive scope: consent screen verification is required for public use. In Testing mode only listed test users work.
4. **Relay hosting.** Vercel serverless cannot hold WebSocket connections. The relay needs a small always-on host (Fly.io, Render, a VPS). It verifies Google ID tokens and checks group membership against the event log it is told about, stores nothing durable. A stateless relay cannot know membership without being told; the design is: relay holds only a short-lived in-memory member list supplied and signed by the owner's phone. This needs more design.
5. **Encryption.** SQLCipher via `@capacitor-community/sqlite` needs verification against the current Capacitor version before adoption; key from Android Keystore through a native plugin.

## Status (what is real)
| Phase | Status |
|---|---|
| 1 Architecture report | Done (this file) |
| 2 Capacitor Android project | **Not started.** Sandbox has no Android SDK |
| 3 Google sign-in | **Not started.** Needs your Google Cloud OAuth client IDs |
| 4 Encrypted SQLite + migration | Not started |
| 5 Drive backup/restore | Not started |
| 6 Group event sync | **Core logic done and tested** (`js/sync-core.js`). Drive transport not written, not wired to UI |
| 7 WebSocket relay | Not started |
| 8 Gmail notifications | **Message builder, header-injection guard, dedupe outbox and retry done and tested** (`js/email-core.js`). Gmail API call not written, not wired to UI |
| 9 Security/tests | Partial: three unit-test files pass |
| 10 APK build | **Cannot be done in this sandbox** |

Tests: `node tests/settlements.test.js && node tests/sync-core.test.js && node tests/email-core.test.js`


## Data flow
1. User acts in the UI (existing modules) -> local encrypted SQLite (source of truth, works offline).
2. Group change -> new signed-in-user event -> appended to the local event log -> uploaded as one Drive file in the shared group folder -> relay told "event id X exists in group G".
3. Other phones: relay nudge (or manual Sync now, or periodic Drive Changes poll) -> download new event files -> `SyncCore.ingest` (duplicates ignored) -> `materialize` -> UI refresh. Offline phones catch up from Drive on reconnect; the relay is never required for correctness.
4. Settlement saved -> after the save succeeds, enqueue one e-mail (dedupe key `settlement:<id>:<recipient>`) -> sent through Gmail when online, retried with backoff.

## Security model
- Identity = Google ID token verified (signature, audience = our Web client ID, expiry) by the relay and by the app; never a client-supplied e-mail.
- Authorization is decided from the event log itself (owner, members); unauthorised events are rejected and recorded.
- Relay: stores nothing durable, keeps only in-memory presence, relays event ids, drops messages from unverified or non-member connections, rate-limits, WSS only.
- Local: encrypted SQLite, key generated per install and wrapped by Android Keystore; tokens in Keystore-backed storage, never LocalStorage; backups AES-GCM encrypted before upload; no secrets in the repo.
- Inputs: all imported/downloaded data is validated; all UI output is HTML-escaped (existing `esc`).
- Known limit: event authors are trusted by Google account, not by per-event signatures. A member who is malicious while still authorised can still create valid-looking events; owner removal stops future ones.

## Encryption and recovery strategy
- Local DB key: random 256-bit per account per device, stored wrapped by Keystore. If the phone is lost, the DB is not readable elsewhere; recovery is from the Drive backup.
- Backup file: AES-GCM with a key derived from a user passphrase (PBKDF2/Argon2) so it can be restored on a new phone. **If the passphrase is lost the backup cannot be recovered.** Passphrase is never stored or uploaded.
- Restore never overwrites newer local data silently: compare backup version and timestamp, ask the user.

## Integration status (Phase 1)
`sync-core.js`, `email-core.js` and `group-adapter.js` are loaded by the app and covered by unit tests. The UI does **not** use them yet: today's groups have no member e-mail addresses, so event-sourced groups and settlement e-mails start in Phases 3 and 6, when members become Google identities. The adapter (`fromLegacy`/`toLegacy`) is tested to give identical balances and settlement suggestions to the existing logic, which is the migration path for existing groups.
