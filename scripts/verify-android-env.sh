#!/usr/bin/env bash
set -euo pipefail

TOOLS_ONLY=false
if [[ "${1:-}" == "--tools-only" ]]; then
    TOOLS_ONLY=true
fi

fail() {
    echo "ERROR: $*" >&2
    exit 1
}

[[ -n "${JAVA_HOME:-}" ]] || fail "JAVA_HOME is not set."
[[ -x "${JAVA_HOME}/bin/java" ]] || fail "Java was not found under JAVA_HOME=${JAVA_HOME}."
java_version="$("${JAVA_HOME}/bin/java" -version 2>&1 | head -n 1)"
[[ "$java_version" == *'17.'* ]] || fail "Expected Java 17; found: ${java_version}"
echo "Java: ${java_version}"

[[ -n "${ANDROID_SDK_ROOT:-}" ]] || fail "ANDROID_SDK_ROOT is not set."
[[ -d "$ANDROID_SDK_ROOT" ]] || fail "Android SDK directory not found: ${ANDROID_SDK_ROOT}"
sdkmanager="${ANDROID_SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager"
[[ -x "$sdkmanager" ]] || fail "Android SDK command-line tools missing: ${sdkmanager}"
command -v gradle >/dev/null 2>&1 || fail "Gradle is not on PATH."
gradle --version | sed -n '1,4p'
echo "Android SDK: ${ANDROID_SDK_ROOT}"

if [[ "$TOOLS_ONLY" == true ]]; then
    echo "Android SDK tools are available. Run scripts/setup-android-sdk.sh to install build packages."
    exit 0
fi

for package_path in \
    "${ANDROID_SDK_ROOT}/platform-tools/adb" \
    "${ANDROID_SDK_ROOT}/platforms/android-35/android.jar" \
    "${ANDROID_SDK_ROOT}/build-tools/35.0.0/aapt";
do
    [[ -e "$package_path" ]] || fail "Required SDK package file is missing: ${package_path}. Run scripts/setup-android-sdk.sh."
done

echo "Android SDK platform 35, build-tools 35.0.0, and platform-tools are installed."
