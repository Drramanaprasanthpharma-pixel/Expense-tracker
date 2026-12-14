# Android build and installation

The Android app is a native Android WebView wrapper around the existing HTML, CSS and JavaScript app. The original source files are copied into `app/src/main/assets/www/` so the app can run without a web server. The original feature modules remain unchanged other than the Android JSON backup bridge.

## Build

Requirements for a local build:

- JDK 17
- Android SDK Platform 35 and Build Tools 35.0.0
- Gradle 8.9 wrapper (the first GitHub Actions build generates and commits the official wrapper)

From the repository root:

```bash
./gradlew assembleDebug
```

Output:

```text
app/build/outputs/apk/debug/app-debug.apk
```

The **Android debug APK** GitHub Actions workflow builds the APK on branch `android-apk-setup`, verifies the file exists, and uploads it as `expense-tracker-debug-apk`. The artifact is retained for 30 days.

## Install on an Android phone

1. Open the repository on GitHub and select **Actions**.
2. Open the latest successful **Android debug APK** run on branch `android-apk-setup`.
3. Under **Artifacts**, download `expense-tracker-debug-apk`.
4. Extract the ZIP; it contains `app-debug.apk`.
5. Transfer the APK to your phone using USB, Drive, or another trusted method.
6. Open the APK. Android may ask you to allow your file manager or browser to **Install unknown apps**. Enable that permission for the app you used, then retry.
7. Open **Smart Expense Tracker** from the app drawer.

With USB debugging enabled, you can also use:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

This debug APK is for testing and direct installation, not a Play Store release. A Play Store release should be built separately with a securely managed signing key.

## Current integration boundaries

The repository version inspected for this work contains no Google sign-in flow, Supabase client, Supabase project URL/key configuration, OAuth redirect handling, or remote database schema. The README describes it as a frontend-only app using browser LocalStorage. The Android wrapper preserves the features present in that application but does not invent or claim Google authentication or Supabase sync.

Expense data is stored in this Android app's WebView LocalStorage and is separate from browser LocalStorage on another device. Use **Settings → Export backup** and **Settings → Import backup** to move data. Android export opens the native save-file dialog; import uses the system document picker.
