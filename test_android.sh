#!/bin/bash
#
# Script to test the Masjid Android App & Android Auto using Desktop Head Unit (DHU) on Windows/WSL.
#
# Prerequisites:
# 1. Android Studio installed on Windows (with DHU SDK if testing Android Auto)
# 2. Android emulator started in Android Studio
# 3. APK built via ./pwa-guide-and-tools/android_build.sh [--profile <slug>]
#
# Usage:
#   ./test_android.sh [-h] [-p <profile>] [-s] [-c] [-u] [-i] [-a] [-l] [apk_path]

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILDER_PY="$SCRIPT_DIR/pwa-guide-and-tools/pwa-builder.py"

skip_force_stop=false
skip_clear_storage=false
skip_uninstall_app=false
skip_install_apk=false
opt_capture_logs=false
skip_dhu=false
PROFILE=""

usage() {
    cat <<EOF
Usage: $(basename "$0") [-h] [-p <profile>] [-s] [-c] [-u] [-i] [-a] [-l] [apk_path]

Example:
  $(basename "$0")                          # Test active profile's latest build from ./android-build/
  $(basename "$0") -p my-masjid             # Test specific profile's APK and package ID
  $(basename "$0") my-custom-app.apk        # Install specific APK
  $(basename "$0") -s -c -u -i -a           # Skip all steps

Environment variables:
  WIN_USER        Windows username (default: auto-detected)
  MASJID_PROFILE  Default profile if -p is not passed

Options (executed in order):
  -h              Show this help message
  -p <profile>    Masjid profile under pwa-guide-and-tools/profiles/<profile>/ (or 'neutral')
  -s              Skip force stopping masjid app, Android Auto app and Head Unit Server
  -c              Skip clearing storage of masjid app
  -u              Skip uninstallation of masjid app
  -i              Skip installation of masjid app
  -a              Skip starting DHU
  -l              Capture and display Capacitor console logs
EOF
}

while getopts ":hp:scuial" opt; do
    case "$opt" in
        h)
            usage
            exit 0
            ;;
        p)
            PROFILE="$OPTARG"
            ;;
        s)
            skip_force_stop=true
            ;;
        c)
            skip_clear_storage=true
            ;;
        u)
            skip_uninstall_app=true
            ;;
        i)
            skip_install_apk=true
            ;;
        a)
            skip_dhu=true
            ;;
        l)
            opt_capture_logs=true
            ;;
        :)
            echo "Error: Option -$OPTARG requires an argument." >&2
            usage >&2
            exit 1
            ;;
        \?)
            echo "Error: Invalid option: -$OPTARG" >&2
            usage >&2
            exit 1
            ;;
    esac
done

shift $((OPTIND - 1))

if [ $# -gt 1 ]; then
    echo " ❌: Unexpected argument(s): $*" >&2
    usage >&2
    exit 1
fi

# Resolve package ID, app display name, and output slug from profile
if [ "$PROFILE" = "neutral" ]; then
    APP_ID="org.masjid.app"
    APP_NAME="Masjid App"
    OUTPUT_SLUG="masjid-app-neutral"
else
    PROFILE_ARGS=()
    if [ -n "$PROFILE" ]; then
        PROFILE_ARGS+=(--profile "$PROFILE")
    fi
    META_JSON="$(python3 "$BUILDER_PY" "${PROFILE_ARGS[@]}" --print-profile-meta 2>/dev/null || echo '{}')"
    APP_ID="$(python3 -c "import json,sys; print(json.loads(sys.argv[1]).get('androidAppId') or 'org.masjid.app')" "$META_JSON")"
    APP_NAME="$(python3 -c "import json,sys; print(json.loads(sys.argv[1]).get('androidAppName') or 'Masjid App')" "$META_JSON")"
    OUTPUT_SLUG="$(python3 -c "import json,sys; print(json.loads(sys.argv[1]).get('androidOutputSlug') or 'masjid-app')" "$META_JSON")"
fi

MAIN_COMPONENT="${APP_ID}/org.masjid.app.MainActivity"

# if WIN_USER is not set as environment variable, get it from powershell
if [ -z "${WIN_USER:-}" ]; then
    WIN_USER=$(powershell.exe -Command '$env:USERNAME' | tr -d '\r')
fi

ADB="/mnt/c/Users/$WIN_USER/AppData/Local/Android/Sdk/platform-tools/adb.exe"
DHU="/mnt/c/Users/$WIN_USER/AppData/Local/Android/Sdk/extras/google/auto/desktop-head-unit.exe"

if [ $# -eq 1 ]; then
    APK="$1"
else
    LATEST_APK=$(ls "$SCRIPT_DIR/android-build/${OUTPUT_SLUG}-v"*.apk 2>/dev/null | sort -V | tail -n 1)
    if [ -n "$LATEST_APK" ] && [ -f "$LATEST_APK" ]; then
        APK="$LATEST_APK"
    else
        APK="${OUTPUT_SLUG}.apk"
    fi
fi

echo "--- Starting Android Testing Flow (User: $WIN_USER) ---"
echo "--- app name:  $APP_NAME ($APP_ID)"
echo "--- adb path:  $ADB"
echo "--- dhu path:  $DHU"
echo "--- apk path:  $APK"

# Check for connected emulator
echo "# Checking for connected devices..."
if ! $ADB devices | grep -q "emulator-"; then
    echo " ❌: No emulator found. Please start your Android emulator in Android Studio first."
    exit 1
fi

# Clear logs if requested
if [ "$opt_capture_logs" = true ]; then
    echo "# Clearing Android logcat..."
    $ADB logcat -c
fi

# Close all running apps if not skipping force stop
if [ "$skip_force_stop" = false ]; then
    echo "# Closing all running apps to free up memory..."
    $ADB shell am force-stop com.google.android.projection.gearhead > /dev/null 2>&1
    $ADB shell am force-stop "$APP_ID" > /dev/null 2>&1
    $ADB shell am force-stop com.google.android.apps.automotive.partnersupport > /dev/null 2>&1
else
    echo "# Skipping force stop..."
fi

# Check if masjid app is installed
uninstall_app=true
app_installed=true
if [ "$skip_uninstall_app" = false ]; then
    echo "# Checking if $APP_NAME ($APP_ID) is installed..."
    $ADB shell pm list packages | grep -q "package:${APP_ID}$"
    if [ $? -ne 0 ]; then
        echo " !! $APP_NAME is not installed. Skipping uninstallation."
        uninstall_app=false
        app_installed=false
    else
        echo " ✅: $APP_NAME is installed..."
    fi
else
    uninstall_app=false
fi

# Clear storage for app if installed and not skipped
if [ "$skip_clear_storage" = false ] && [ "$app_installed" = true ]; then
    echo "# Clearing storage for $APP_NAME..."
    $ADB shell pm clear "$APP_ID"
    if [ $? -ne 0 ]; then
        echo " ⚠️: Failed to clear storage for $APP_NAME, possibly app is not installed..."
    fi
    echo " ✅: $APP_NAME storage cleared successfully..."
else
    echo "# Skipping clearing storage for $APP_NAME..."
fi

# Uninstall app if installed
if [ "$uninstall_app" = true ]; then
    echo "# Uninstalling $APP_NAME ($APP_ID)..."
    $ADB shell pm uninstall "$APP_ID"
    if [ $? -ne 0 ]; then
        echo " ❌: Failed to uninstall $APP_NAME..."
        exit 1
    fi
    echo " ✅: $APP_NAME uninstalled successfully..."
fi

# Install the latest APK
if [ "$skip_install_apk" = false ]; then
    if [ -f "$APK" ]; then
        echo "# Installing APK: $APK..."
        $ADB install -r "$APK"
        if [ $? -ne 0 ]; then
            echo " ❌: Failed to install $APK..."
            exit 1
        fi
        echo " ✅: APK installed successfully..."
    else
        echo " ❌: $APK not found..."
        exit 1
    fi

    echo "## Opening $APP_NAME ($MAIN_COMPONENT)..."
    $ADB shell am start -n "$MAIN_COMPONENT"
    if [ $? -ne 0 ]; then
        echo " ❌: Failed to open $APP_NAME..."
        exit 1
    fi
    echo " ✅: $APP_NAME opened successfully..."

    echo "## Sleeping for 20 seconds to let the app initialize and load data..."
    sleep 20

    if [ "$opt_capture_logs" = true ]; then
        echo "--- Capacitor Console Logs (Filtered) ---"
        $ADB logcat -d | grep "Capacitor/Console" || echo "No logs found."
        echo "-----------------------------------------"
    fi
fi

if [ "$skip_dhu" = false ]; then
    echo "# Checking if Android Auto Head Unit Server is running..."
    if $ADB shell dumpsys activity services com.google.android.projection.gearhead 2>/dev/null | grep -A 15 "DeveloperHeadUnitNetworkService" | grep -q "app=ProcessRecord"; then
        echo " ✅: Android Auto Head Unit Server is already running."
        echo " ✅: Opening Android Auto app settings page for the user..."
        $ADB shell am start -n com.google.android.projection.gearhead/com.google.android.projection.gearhead.companion.settings.DefaultSettingsActivity > /dev/null 2>&1
    else
        echo " ❌: Android Auto Head Unit Server is not running."
        echo "## Trying to start Android Auto Head Unit Server..."
        $ADB shell am startservice -n com.google.android.projection.gearhead/.companion.DeveloperHeadUnitNetworkService > /dev/null 2>&1

        sleep 3
        if ! $ADB shell dumpsys activity services com.google.android.projection.gearhead 2>/dev/null | grep -A 15 "DeveloperHeadUnitNetworkService" | grep -q "app=ProcessRecord"; then
            echo " ❌: Failed to start Android Auto Head Unit Server automatically."
            $ADB shell am start -n com.google.android.projection.gearhead/com.google.android.projection.gearhead.companion.settings.DefaultSettingsActivity > /dev/null 2>&1
            echo -e " ℹ Tips: Ensure 'Start head unit server' is active in the Android Auto settings before continuing."
            echo -e "    1. Open the 3 dots menu on upper right corner of the Android Auto settings."
            echo -e "    2. Select 'Start Head unit server'."
            read -p "  Press Enter to continue once you have started the server..."
            echo " ✅: Continuing with the test flow..."
        else
            echo " ✅: Android Auto Head Unit Server started successfully."
        fi
    fi

    echo "## Forwarding port 5277..."
    $ADB forward tcp:5277 tcp:5277

    echo "## Launching Desktop Head Unit..."
    $DHU
fi
