#!/bin/bash

set -euo pipefail

# Profile-driven Android build script for the Masjid Capacitor App.
# Works whether invoked from the repository root:
#   ./pwa-guide-and-tools/android_build.sh [--profile <slug>] [--release] [--bundle]
#   ./pwa-guide-and-tools/android_build.sh --neutral
# or from inside pwa-guide-and-tools/:
#   ./android_build.sh [--profile <slug>] [--release] [--bundle]
#
# Pipeline overview (for new Android developers):
#   1. Builds the customized PWA + gitignored Android overlay (icons, splashes, strings,
#      and android/app/masjid-build.properties) via pwa-builder.py.
#   2. Validates OpenJDK 21, Node.js/npx, and the Android SDK (platforms & build-tools).
#   3. Runs `npx cap sync android` to copy the web app into android/app/src/main/assets/public/.
#   4. Runs Gradle (`assembleDebug`, `assembleRelease`, or `bundleRelease`) to compile the APK/AAB.
#   5. Copies the built APK/AAB into <repo-root>/android-build/.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_DIR="$REPO_ROOT/android"
BUILDER_PY="$SCRIPT_DIR/pwa-builder.py"
BUILD_OUT_DIR="$REPO_ROOT/android-build"

PROFILE=""
NEUTRAL_MODE=false
RELEASE_MODE=false
BUNDLE_MODE=false

usage() {
    cat <<EOF
Usage: $(basename "$0") [options]

Options:
  --profile <slug>  Masjid profile under pwa-guide-and-tools/profiles/<slug>/
                    (default: active profile from .active-profile or 'example')
  --neutral         Clean overlay and build neutral org.masjid.app APK from masjid-web-app/
  --release         Build release APK (requires signing.properties in profile for signed APK)
  --bundle          Build signed Play Store AAB (bundleRelease; implies --release)
  -h, --help        Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --profile)
            if [[ $# -lt 2 ]]; then
                echo "Error: --profile requires a value." >&2
                exit 1
            fi
            PROFILE="$2"
            shift 2
            ;;
        --neutral)
            NEUTRAL_MODE=true
            shift
            ;;
        --release)
            RELEASE_MODE=true
            shift
            ;;
        --bundle)
            RELEASE_MODE=true
            BUNDLE_MODE=true
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Error: Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

select_android_sdk_root() {
    local candidates=()
    if [[ -n "${ANDROID_SDK_ROOT:-}" ]]; then
        candidates+=("$ANDROID_SDK_ROOT")
    fi
    if [[ -n "${ANDROID_HOME:-}" ]]; then
        candidates+=("$ANDROID_HOME")
    fi
    candidates+=("$HOME/Android/Sdk")

    local candidate
    for candidate in "${candidates[@]}"; do
        if [[ -z "$candidate" || ! -d "$candidate" ]]; then
            continue
        fi

        if [[ -d "$candidate/platform-tools" ]]; then
            printf '%s\n' "$candidate"
            return 0
        fi

        if [[ -x "$candidate/cmdline-tools/latest/bin/sdkmanager" || -x "$candidate/cmdline-tools/bin/sdkmanager" ]]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done

    return 1
}

ensure_android_local_properties() {
    local sdk_root="$1"
    local local_properties="$ANDROID_DIR/local.properties"
    if [[ ! -f "$local_properties" ]]; then
        printf 'sdk.dir=%s\n' "$sdk_root" > "$local_properties"
        echo "Created: $local_properties"
    fi
}

validate_android_sdk_packages() {
    local sdk_root="$1"
    local compile_sdk="${2:-}"
    local missing=0
    local sdkmanager_bin=""
    local recommended_build_tools=""

    if [[ -z "$compile_sdk" ]]; then
        compile_sdk="35"
    fi

    if [[ "$compile_sdk" -ge 36 ]]; then
        recommended_build_tools="36.1.0"
    elif [[ "$compile_sdk" -ge 35 ]]; then
        recommended_build_tools="35.0.1"
    else
        recommended_build_tools=""
    fi

    if command -v sdkmanager >/dev/null 2>&1; then
        sdkmanager_bin="sdkmanager"
    elif [[ -x "$sdk_root/cmdline-tools/latest/bin/sdkmanager" ]]; then
        sdkmanager_bin="$sdk_root/cmdline-tools/latest/bin/sdkmanager"
    elif [[ -x "$sdk_root/cmdline-tools/bin/sdkmanager" ]]; then
        sdkmanager_bin="$sdk_root/cmdline-tools/bin/sdkmanager"
    fi

    if [[ ! -d "$sdk_root/platforms/android-$compile_sdk" ]]; then
        echo "Missing Android platform: $sdk_root/platforms/android-$compile_sdk"
        missing=1
    fi
    if [[ ! -d "$sdk_root/platform-tools" ]]; then
        echo "Missing Platform Tools (adb): $sdk_root/platform-tools"
    fi
    if [[ ! -d "$sdk_root/build-tools" ]]; then
        echo "Missing Build Tools directory: $sdk_root/build-tools"
        missing=1
    elif [[ -n "$recommended_build_tools" && ! -d "$sdk_root/build-tools/$recommended_build_tools" ]]; then
        echo "Missing recommended Build Tools: $sdk_root/build-tools/$recommended_build_tools"
        missing=1
    fi

    if [[ "$missing" -eq 1 ]]; then
        if [[ -n "$sdkmanager_bin" ]]; then
            echo "Install required SDK packages:"
            if [[ -n "$recommended_build_tools" ]]; then
                echo "  \"$sdkmanager_bin\" --sdk_root=\"$sdk_root\" \"platform-tools\" \"platforms;android-$compile_sdk\" \"build-tools;$recommended_build_tools\""
            else
                echo "  \"$sdkmanager_bin\" --sdk_root=\"$sdk_root\" \"platform-tools\" \"platforms;android-$compile_sdk\""
            fi
            echo "  yes | \"$sdkmanager_bin\" --sdk_root=\"$sdk_root\" --licenses"
        else
            echo "Android SDK packages are missing and sdkmanager is not installed."
            echo "Install Android command-line tools, then add:"
            echo "  export ANDROID_SDK_ROOT=\"$sdk_root\""
            echo "  export PATH=\"\$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:\$ANDROID_SDK_ROOT/platform-tools:\$PATH\""
        fi
        return 1
    fi

    return 0
}

select_java_home() {
    if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
        local version
        version="$($JAVA_HOME/bin/java -version 2>&1 | head -n 1)"
        if [[ "$version" == *'21.'* || "$version" == *'"21'* ]]; then
            printf '%s\n' "$JAVA_HOME"
            return 0
        fi
    fi

    local candidates=(
        /usr/lib/jvm/java-21-openjdk-amd64
        /usr/lib/jvm/java-1.21.0-openjdk-amd64
        /usr/lib/jvm/openjdk-21
    )
    local candidate
    for candidate in "${candidates[@]}"; do
        if [[ -x "$candidate/bin/java" ]]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done

    return 1
}

if ! command -v python3 >/dev/null 2>&1; then
    echo "python3 is required but was not found."
    exit 1
fi

if [[ "$NEUTRAL_MODE" == true ]]; then
    echo "INFO: Cleaning Android overlay for neutral org.masjid.app build..."
    python3 "$BUILDER_PY" --clean-android
    APP_VERSION="$(python3 -c "import re; s=open('$REPO_ROOT/masjid-web-app/version.js').read(); m=re.search(r'APP_VERSION\s*=\s*\"([^\"]+)\"', s); print(m.group(1) if m else '1.0.0')")"
    ACTIVE_PROFILE="neutral"
    APP_ID="org.masjid.app"
    OUTPUT_SLUG="masjid-app-neutral"
    CAP_PROFILE_ENV="neutral"
else
    PROFILE_ARGS=()
    if [[ -n "$PROFILE" ]]; then
        PROFILE_ARGS+=(--profile "$PROFILE")
    fi

    echo "INFO: Building customized PWA & Android overlay..."
    python3 "$BUILDER_PY" "${PROFILE_ARGS[@]}" -b --android
    echo " ✅: PWA & Android overlay built successfully"

    META_JSON="$(python3 "$BUILDER_PY" "${PROFILE_ARGS[@]}" --print-profile-meta)"
    ACTIVE_PROFILE="$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['profile'])" "$META_JSON")"
    APP_VERSION="$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['appVersion'])" "$META_JSON")"
    APP_ID="$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['androidAppId'])" "$META_JSON")"
    OUTPUT_SLUG="$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['androidOutputSlug'])" "$META_JSON")"
    CAP_PROFILE_ENV="$ACTIVE_PROFILE"
fi

if ! JAVA_HOME="$(select_java_home)"; then
    echo "JDK 21 is required but was not found. Install OpenJDK 21 or set JAVA_HOME to a JDK 21 path."
    exit 1
fi

export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
    echo "Node.js is required but was not found. Install Node.js 22+ (Capacitor 8 requires Node >= 22)."
    exit 1
fi

if ! command -v npx >/dev/null 2>&1; then
    echo "npx is required but was not found. Install npm (or reinstall Node.js) so npx is available."
    exit 1
fi

if ! ANDROID_SDK_ROOT="$(select_android_sdk_root)"; then
    echo "Android SDK was not found."
    echo "Set ANDROID_SDK_ROOT (or ANDROID_HOME) to your SDK path, for example:"
    echo "  export ANDROID_SDK_ROOT=\"$HOME/Android/Sdk\""
    exit 1
fi

export ANDROID_SDK_ROOT
export ANDROID_HOME="$ANDROID_SDK_ROOT"
if [[ -d "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin" ]]; then
    export PATH="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$PATH"
elif [[ -d "$ANDROID_SDK_ROOT/cmdline-tools/bin" ]]; then
    export PATH="$ANDROID_SDK_ROOT/cmdline-tools/bin:$PATH"
fi

if [[ -d "$ANDROID_SDK_ROOT/platform-tools" ]]; then
    export PATH="$ANDROID_SDK_ROOT/platform-tools:$PATH"
fi

ensure_android_local_properties "$ANDROID_SDK_ROOT"
COMPILE_SDK_VERSION="$(grep -E '^[[:space:]]*compileSdkVersion[[:space:]]*=' "$ANDROID_DIR/variables.gradle" | head -n 1 | sed -E 's/.*=[[:space:]]*([0-9]+).*/\1/' || true)"
validate_android_sdk_packages "$ANDROID_SDK_ROOT" "$COMPILE_SDK_VERSION"

mkdir -p "$BUILD_OUT_DIR"

if [[ "$BUNDLE_MODE" == true ]]; then
    GRADLE_TASK="bundleRelease"
    ARTIFACT_SRC="$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab"
    OUTPUT_ARTIFACT="$BUILD_OUT_DIR/${OUTPUT_SLUG}-v${APP_VERSION}-release.aab"
elif [[ "$RELEASE_MODE" == true ]]; then
    GRADLE_TASK="assembleRelease"
    ARTIFACT_SRC="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
    OUTPUT_ARTIFACT="$BUILD_OUT_DIR/${OUTPUT_SLUG}-v${APP_VERSION}-release.apk"
else
    GRADLE_TASK="assembleDebug"
    ARTIFACT_SRC="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
    OUTPUT_ARTIFACT="$BUILD_OUT_DIR/${OUTPUT_SLUG}-v${APP_VERSION}.apk"
fi

echo "--- Starting Android Build ---"
echo "Profile:        $ACTIVE_PROFILE"
echo "Application ID: $APP_ID"
echo "App Version:    $APP_VERSION"
echo "Gradle Task:    $GRADLE_TASK"
echo "Using JAVA_HOME=$JAVA_HOME"
java -version

echo "--- Syncing Capacitor ---"
cd "$REPO_ROOT"
MASJID_PROFILE="$CAP_PROFILE_ENV" npx cap sync android

echo "--- Running Gradle Build ($GRADLE_TASK) ---"
cd "$ANDROID_DIR"
./gradlew --no-daemon "$GRADLE_TASK"

# Handle unsigned release APK fallback name if no signing.properties was configured
if [[ "$RELEASE_MODE" == true && "$BUNDLE_MODE" == false && ! -f "$ARTIFACT_SRC" ]]; then
    UNSIGNED_SRC="$ANDROID_DIR/app/build/outputs/apk/release/app-release-unsigned.apk"
    if [[ -f "$UNSIGNED_SRC" ]]; then
        ARTIFACT_SRC="$UNSIGNED_SRC"
        OUTPUT_ARTIFACT="$BUILD_OUT_DIR/${OUTPUT_SLUG}-v${APP_VERSION}-release-unsigned.apk"
    fi
fi

echo "--- Build Successful! ---"
echo "Artifact Location: $ARTIFACT_SRC"
cp "$ARTIFACT_SRC" "$OUTPUT_ARTIFACT"
echo "Artifact copied to: $OUTPUT_ARTIFACT"

if command -v wslpath >/dev/null 2>&1; then
    echo "Windows Path (File): $(wslpath -w "$OUTPUT_ARTIFACT")"
    echo "Windows Path (Dir):  $(wslpath -w "$BUILD_OUT_DIR")"
fi
