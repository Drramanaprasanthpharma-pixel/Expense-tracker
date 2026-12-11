# SmartExpense - Codespaces Phase 1

This repository currently contains the **Phase 1 cloud development environment** only. The Android application, Gradle wrapper, and APK are not part of this phase.

## Create the Codespace

1. Open this repository on GitHub in your phone's browser.
2. Tap **Code** → **Codespaces** → **Create codespace on main** (or choose your working branch).
3. Wait for the Codespace to finish building. It uses `.devcontainer/Dockerfile` and installs Java 17, Android SDK command-line tools, and Gradle 8.10.2. Android SDK packages are installed in the next step so you can review their licenses first.
4. In the VS Code browser view, open **Terminal** → **New Terminal**.

## Install and verify Android SDK packages

Run these commands in the Codespaces terminal:

```bash
bash scripts/setup-android-sdk.sh
bash scripts/verify-android-env.sh
```

The setup script displays Android SDK license prompts. Review them and accept to install Android platform 35, build-tools 35.0.0, and platform-tools. The environment also sets `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, and `GRADLE_HOME`.

To check the base tools independently:

```bash
bash scripts/verify-android-env.sh --tools-only
java -version
gradle --version
sdkmanager --list_installed
```

The dev container runs the tools-only check automatically after creation. If setup is interrupted, rerun the two setup and verification commands above.

## Working from an Android phone

- **Saving files:** the VS Code browser editor saves changes automatically; wait for the unsaved-dot indicator to disappear.
- **Terminal:** use **Terminal** → **New Terminal** in the Codespaces editor. You can paste the commands above into that terminal.
- **Committing:** open **Source Control** in the left activity bar, review changed files, enter a commit message, and choose **Commit**; then use **Sync Changes** or **Push** to publish to GitHub. Alternatively, use the GitHub web UI to create a commit.
- **Downloading/installing an APK:** Phase 1 does not create an app or APK. Once a later phase adds and successfully builds the app, the debug APK is expected at `app/build/outputs/apk/debug/app-debug.apk`. In Codespaces, use the Explorer to locate that file and its context menu's **Download** action, then open the downloaded APK on your phone. Android may require allowing installs from the browser or file manager; only install APKs you trust.

`./gradlew assembleDebug` is not available yet: Phase 2 must add the Android project and Gradle wrapper. No APK has been generated in Phase 1.