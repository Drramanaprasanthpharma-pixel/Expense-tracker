# Google Cloud setup (do this once, about 30 minutes)

## 0. Values used everywhere
| Item | Value |
|---|---|
| Android package name (applicationId) | `com.ramanaprasanth.smartexpensetracker` |
| App name | Smart Expense Tracker |
| Scopes | see section 4 |
The package name is permanent once you publish on Play Store. Change it now if you want a different one, and tell me before Phase 2 so `capacitor.config` matches. It must match exactly in Google Cloud, `capacitor.config` and the Android project.

## 1. Create the project and enable APIs
1. Go to https://console.cloud.google.com and sign in with the Google account that will own the app.
2. Project selector (top bar) → **New Project** → name `Smart Expense Tracker` → **Create**, then select it.
3. **APIs & Services → Library**. Search and **Enable** each: **Google Drive API** and **Gmail API**.

## 2. OAuth consent screen (Google Auth Platform)
1. **APIs & Services → OAuth consent screen** (or **Google Auth Platform → Get started**).
2. App name `Smart Expense Tracker`, user support email = your Gmail, audience type **External**, developer contact email = your Gmail.
3. **Audience** → keep **Testing** for now. Under **Test users** click **Add users** and add your Gmail and every friend who will try the app. Only listed users can sign in while in Testing (limit 100). Testing-mode consent can expire after 7 days, so users may be asked to approve again weekly.
4. **Data Access** (Scopes) → **Add or remove scopes** → add the scopes in section 4.
5. **Branding**: logo, privacy policy URL and home page are needed later only for publishing.

## 3. Create the OAuth clients
Create both. **Android client** (identifies your app):
1. **Credentials → Create credentials → OAuth client ID** → type **Android**.
2. Name `Expense Tracker Android (debug)`; Package name `com.ramanaprasanth.smartexpensetracker`; **SHA-1** = your debug fingerprint (section 5). Create.
3. Repeat later for **release** (and Play App Signing) with those SHA-1 values. Each fingerprint needs its own Android client.

**Web client** (its client ID is used as the ID-token audience for sign-in):
1. **Create credentials → OAuth client ID** → type **Web application** → name `Expense Tracker Web`.
2. No redirect URI is needed for the Android sign-in. Create and copy the **Client ID** (looks like `123456-abc.apps.googleusercontent.com`).
3. **Do not copy the client secret anywhere.** The app never uses it.
Send me the Web client ID and the Android client ID. They are identifiers, not secrets, and they will go in the app config.

## 4. Scopes
| Scope | Why | Sensitivity |
|---|---|---|
| `openid`, `email`, `profile` | Sign in, show name and email | Non-sensitive |
| `https://www.googleapis.com/auth/drive.appdata` | Private encrypted backup in the hidden `appDataFolder` (this is the scope appDataFolder needs; `drive.file` does not cover it) | Non-sensitive |
| `https://www.googleapis.com/auth/drive.file` | Create and share the group folder and event files, only files this app created or the user opened | Non-sensitive |
| `https://www.googleapis.com/auth/gmail.send` | Send settlement and group emails from the user's own account, nothing else (cannot read mail) | **Sensitive**: needs Google verification for public release |
Do not add `drive`, `gmail.readonly` or `gmail.modify`.

## 5. SHA-1 fingerprints
Debug (Windows PowerShell or Command Prompt, JDK from Android Studio on PATH, or use Studio's bundled `jbr\bin\keytool.exe`):
```
keytool -list -v -alias androiddebugkey -keystore "%USERPROFILE%\.android\debug.keystore" -storepass android -keypass android
```
Copy the `SHA1:` line. Alternative once the Android project exists: `cd android` then `gradlew.bat signingReport` and copy SHA1 under `Variant: debug`.
Release key (do once, back it up, never commit it):
```
keytool -genkeypair -v -keystore expense-release.jks -alias expense -keyalg RSA -keysize 2048 -validity 10000
keytool -list -v -keystore expense-release.jks -alias expense
```
If you use **Play App Signing** (default), also add the SHA-1 shown in Play Console → **Test and release → App integrity → App signing**.

## 6. Open design item: how an invited member's phone gets the shared folder
With `drive.file`, the owner's app creates the folder and shares it (by email) with members, but the member's app can only read it after the member **opens/selects it through Google**. Phase 6 will use the Google Picker for this one-time "Open shared group folder" step. The Picker needs a **browser API key** (**Credentials → Create credentials → API key**, restrict it to the Picker/Drive API) and your **project number**. I will prototype this on a real phone before trusting it; if it does not behave, the fallback is a larger scope with Google's verification.

## 7. Before going public (not needed for friends in Testing mode)
Publish the consent screen, add privacy policy and domain, submit for verification (required because of `gmail.send`), and submit a short demo video of the scope usage.
