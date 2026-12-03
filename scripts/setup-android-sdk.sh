#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${ANDROID_SDK_ROOT:-}" ]]; then
    echo "ANDROID_SDK_ROOT is not set. Reopen this repository in its Codespaces dev container." >&2
    exit 1
fi

SDKMANAGER="${ANDROID_SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$SDKMANAGER" ]]; then
    echo "Android SDK command-line tools not found at: $SDKMANAGER" >&2
    exit 1
fi

echo "Review and accept the Android SDK license prompts to continue."
"$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" --licenses

"$SDKMANAGER" --sdk_root="$ANDROID_SDK_ROOT" \
    "platform-tools" \
    "platforms;android-35" \
    "build-tools;35.0.0"

echo "Android SDK packages installed."
