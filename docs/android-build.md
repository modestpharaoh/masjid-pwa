# Android Build & Signing Guide (Capacitor 8)

All per-masjid Android assets (24 launcher/adaptive mipmaps, 26 light/dark splash PNGs, monochrome status-bar icon `ic_stat_masjid.png`, and `320×180` Android TV Leanback banner `ic_banner.png`), branding strings, and Gradle `applicationId` / `versionCode` are auto-generated into gitignored overlay paths:

- `android/app/src/masjidCustom/`
- `android/app/masjid-build.properties`

Tracked files remain 100% white-label (`org.masjid.app`).

---

## Included Native Android Features

- **Native Azan Notifications:** Exact-alarm `AlarmManager` scheduling + `mediaPlayback` foreground service (Android 12–17 compliant) for full Azan playback, inline **Stop** action, and DND/Silent mode respect.
- **Android Auto (`MasjidMediaService`):**
  - **Prayer & Iqamah Announcements:** Spoken TTS readout of today's Adhan and Iqamah times from the car display.
  - **Quran Radio:** Live 24/7 Quran radio streaming with native steering-wheel and car media controls.
  - **MP3Quran Recitations:** Browse and stream Quran surahs for selected reciters from MP3Quran.net.
- **Home-Screen Prayer Widgets:** Configurable glassmorphic widgets (Compact 4×1, Current Prayer 2×1, Next Prayer 2×1) with opacity settings and Friday Jumuah support.
- **Android TV:** Custom `320×180` Leanback banner (`ic_banner.png`) and D-pad navigation for masjid displays.

---

## 1. Prerequisites (Linux / WSL2 Ubuntu)

```bash
# OpenJDK 21 + Pillow (auto-generates the 56 Android PNGs)
sudo apt update
sudo apt install -y openjdk-21-jdk git curl unzip zip python3 python3-pil

export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export PATH="$JAVA_HOME/bin:$PATH"

# Capacitor dependencies (Node.js >= 22.12.0 required)
npm install
```

## 2. Install Android SDK (`compileSdk = 36`)

```bash
mkdir -p ~/Android/Sdk/cmdline-tools
cd /tmp
wget -O commandlinetools-linux.zip \
  https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
unzip -q commandlinetools-linux.zip
mkdir -p ~/Android/Sdk/cmdline-tools/latest
mv cmdline-tools/* ~/Android/Sdk/cmdline-tools/latest/

export ANDROID_SDK_ROOT="$HOME/Android/Sdk"
export ANDROID_HOME="$ANDROID_SDK_ROOT"
export PATH="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$ANDROID_SDK_ROOT/platform-tools:$PATH"

sdkmanager --sdk_root="$ANDROID_SDK_ROOT" \
  "platform-tools" \
  "platforms;android-36" \
  "build-tools;36.1.0"

yes | sdkmanager --sdk_root="$ANDROID_SDK_ROOT" --licenses
```

---

## 3. Generate Release Signing Keys

Before distributing release APKs or uploading to Google Play, generate a dedicated 4096-bit RSA PKCS12 keystore **outside** the Git repository:

```bash
python3 pwa-guide-and-tools/generate-android-signing-key.py --profile my-masjid
```

This creates:
- `~/.android-signing/my-masjid-release.jks` (`chmod 600`)
- `pwa-guide-and-tools/profiles/my-masjid/signing.properties` (`chmod 600`, gitignored)

> **Backup immediately:** Store the `.jks` file, `storePassword`, `keyAlias`, and `keyPassword` together in a password manager (e.g., Bitwarden, 1Password, KeePass) plus an encrypted offline copy. Never commit `*.jks`, `*.keystore`, or `signing.properties`.

---

## 4. Build APK or App Bundle (AAB)

```bash
# Customized debug APK (local phone/emulator testing)
./pwa-guide-and-tools/android_build.sh --profile my-masjid

# Clean neutral white-label APK (org.masjid.app) with no custom profile
./pwa-guide-and-tools/android_build.sh --neutral

# Signed release APK (direct install, sideloading, Masjid Android TV)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --release

# Signed Play Store App Bundle (.aab)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --bundle
```

Final builds are copied to `android-build/` at the repository root.

To revert the working tree back to the neutral `org.masjid.app` overlay:

```bash
python3 pwa-guide-and-tools/pwa-builder.py --clean-android
```

---

## 5. Key Concepts & Troubleshooting

| Topic | Details |
| :--- | :--- |
| **`.apk` vs. `.aab`** | Use `.apk` (`--release` or debug) for direct installation on phones, tablets, emulators, and Android TV. Use `.aab` (`--bundle`) for Google Play Store uploads. |
| **Debug vs. Release upgrade error** | Android blocks installing a release-signed APK over a debug APK. Uninstall the debug build once before installing the release build. |
| **`namespace` vs. `applicationId`** | `namespace` stays fixed at `org.masjid.app` in Java and `AndroidManifest.xml`. Your masjid's unique `applicationId` (e.g., `org.mymasjid.app`) is injected at build time from `profile.json`. |
| **Android TV Banner** | Provide an optional `custom-android-tv-banner.png` (`320×180`) in your profile folder, or let `android_assets.py` auto-generate it from your masjid logo. |
| **Azan Notifications** | Uses exact-alarm `AlarmManager` scheduling and a `mediaPlayback` foreground service (Android 12–17 compliant) with Stop action and DND/Silent respect. |
| **Android Auto** | Powered by `MasjidMediaService` for Quran/Radio streaming and spoken TTS prayer times. |
| **CI / Automated Releases** | Set GitHub Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` to sign release APKs automatically in `.github/workflows/release.yml`. |

---

## Related Guides

- [Onboarding Guide](onboarding-guide.md) — full WordPress + PWA + Android walkthrough
- [PWA Customization Reference](customization.md) — profile files, icons, and JSON schemas
- [WordPress Plugin Guide](wordpress-plugin.md) — live schedule hosting & testing
