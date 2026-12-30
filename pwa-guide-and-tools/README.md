# Masjid PWA & Android Builder

A customization and build tool for the **Masjid PWA** and **Capacitor Android App**. It supports isolated per-masjid profiles (`profiles/<slug>/`), an interactive local web portal, and headless CLI automation.

## Features

- **Multi-Profile Isolation**: Tracked `profiles/example/` template alongside gitignored private profiles (`profiles/<your-masjid>/`) so masjid logos, domains, bank details, and Android signing configs never leak into Git.
- **Interactive Portal**: Customize PWA branding, features, schedules, and Android App settings via a local web server.
- **Zero-Dirty-Git Android Overlays**: Auto-generates all 56 Android PNGs (launcher/adaptive icons, light/dark splashes, monochrome status-bar `ic_stat_masjid.png`, and `320×180` Android TV banner) plus overlay XML and Gradle properties into gitignored `android/app/src/masjidCustom/` and `android/app/masjid-build.properties`.
- **Headless Builds & Version Management**: Automate PWA + Android builds and patch increments from the CLI.

---

## Interactive Portal Mode

```bash
python3 pwa-guide-and-tools/pwa-builder.py [--port 8080] [--profile <slug>]
```

Default port is `8080`. The portal lets you switch/create masjid profiles, edit PWA & Android settings, upload custom images, preview the customized PWA, and prepare the Android overlay in one click.

---

## Headless CLI Mode

### Commands

| Command | Short | Description |
| :--- | :--- | :--- |
| `python3 pwa-builder.py --list-profiles` | — | Lists available profiles and the currently active profile. |
| `python3 pwa-builder.py --status [--profile <slug>]` | `-s` | Shows active profile, version, Android App ID, overlay status, and data files. |
| `python3 pwa-builder.py --build [--profile <slug>]` | `-b` | Builds the customized PWA into `pwa-build-workspace/masjid-pwa/` and `.tar.gz`. |
| `python3 pwa-builder.py --build --android [--profile <slug>]` | `-b --android` | Builds the customized PWA **and** generates the gitignored Android overlay. |
| `python3 pwa-builder.py --build -i [--profile <slug>] [--android]` | `-b -i` | Increments patch number in profile state, then builds. |
| `python3 pwa-builder.py --build -p <N> [--profile <slug>]` | `-b -p <N>` | Sets a specific patch number in profile state, then builds. |
| `python3 pwa-builder.py --clean-android` | — | Removes `android/app/src/masjidCustom/` and `masjid-build.properties` (reverts to neutral `org.masjid.app`). |
| `python3 pwa-builder.py --help` | `-h` | Shows full CLI usage. |

### Full Android APK / AAB Builds

From the repository root (or omit the `pwa-guide-and-tools/` prefix when running inside this directory):

```bash
# 1. (Optional, one-time) Generate release signing keystore & gitignored signing.properties
python3 pwa-guide-and-tools/generate-android-signing-key.py --profile my-masjid

# 2. Build customized debug APK for a private profile (for local phone/emulator testing)
./pwa-guide-and-tools/android_build.sh --profile my-masjid

# 3. Build signed release APK (sideloading / Android TV) or Play Store AAB (uses signing.properties)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --release
./pwa-guide-and-tools/android_build.sh --profile my-masjid --bundle

# 4. Build clean neutral org.masjid.app APK from masjid-web-app/
./pwa-guide-and-tools/android_build.sh --neutral
```

> **Tip for new Android developers:** Final builds are written to `<repo-root>/android-build/`. Use `.apk` for direct device/TV installation and `.aab` (`--bundle`) for Google Play Store uploads. See the [Onboarding Guide](../docs/onboarding-guide.md), [PWA Customization Reference](../docs/customization.md), and [Android Build & Signing Guide](../docs/android-build.md) for full setup instructions.

---

## Profile Directory Layout

```text
pwa-guide-and-tools/profiles/
├── example/                    # Tracked in Git (neutral sample masjid)
│   ├── profile.json
│   └── custom-masjid-logo.png
└── <your-masjid>/              # Automatically GITIGNORED
    ├── profile.json
    ├── custom-masjid-logo.png
    ├── custom-android-icon.png         (optional override)
    ├── custom-android-notif-icon.png   (optional override)
    ├── custom-android-tv-banner.png    (optional override)
    ├── custom-iqamah-schedule.json     (optional)
    ├── custom-notifications.json       (optional)
    ├── custom-prayers-schedule.json    (optional)
    └── signing.properties              (optional, for --release / --bundle)
```

---

## Dependencies

- **PWA Builds:** Python 3.8+ standard library only (zero external packages required).
- **Android Asset Generation (`--android`):** Optional `Pillow` (`pip install Pillow` or `sudo apt install python3-pil`).
