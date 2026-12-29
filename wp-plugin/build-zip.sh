#!/bin/bash
set -euo pipefail

# Packages wp-plugin/masjid-pwa-manager/ into an upload-ready WordPress plugin ZIP:
#   wp-plugin/dist/masjid-pwa-manager-v<version>.zip
#
# Usage: ./wp-plugin/build-zip.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_DIR="$SCRIPT_DIR/masjid-pwa-manager"
DIST_DIR="$SCRIPT_DIR/dist"

if [[ ! -f "$PLUGIN_DIR/masjid-pwa-manager.php" ]]; then
    echo "ERROR: Plugin main file not found at $PLUGIN_DIR/masjid-pwa-manager.php" >&2
    exit 1
fi

VERSION="$(grep -E '^\s*\*\s*Version:' "$PLUGIN_DIR/masjid-pwa-manager.php" | head -n 1 | sed -E 's/.*Version:[[:space:]]*([0-9.]+).*/\1/')"
VERSION="${VERSION:-1.0.0}"

mkdir -p "$DIST_DIR"
OUT_ZIP="$DIST_DIR/masjid-pwa-manager-v${VERSION}.zip"
rm -f "$OUT_ZIP"

(
    cd "$SCRIPT_DIR"
    zip -r -q "$OUT_ZIP" masjid-pwa-manager \
        -x "masjid-pwa-manager/.DS_Store" \
        -x "masjid-pwa-manager/**/.DS_Store" \
        -x "masjid-pwa-manager/**/__pycache__/*"
)

echo "✅ Packaged WordPress plugin:"
echo "   $OUT_ZIP ($(du -h "$OUT_ZIP" | cut -f1))"
