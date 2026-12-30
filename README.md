# Masjid PWA, Android App & WordPress Plugin

A high-performance, white-label **Progressive Web Application (PWA)**, **Capacitor 8 Android App**, and **WordPress Manager Plugin** designed to serve as a complete digital hub for any Masjid. It combines a modern UI/UX with essential Islamic features across mobile, tablet, desktop, **Android TV**, **Home-Screen Widgets**, **Android Auto**, and **WordPress** websites.

## 📸 Screenshots

### Main Views (Mobile & Desktop)

| Mobile View | Desktop View |
| :---: | :---: |
| ![Mobile View](docs/screenshots/masjid-pwa-portait-prayers-table-sunrise.png) | ![Desktop View](docs/screenshots/masjid-pwa-landscape-prayers-table-sunrise.png) |

<details>
<summary>🔍 Click to view more screenshots</summary>

### App Modules & Features

| About | Azkar | Contact |
| :---: | :---: | :---: |
| ![About](docs/screenshots/masjid-pwa-portait-about.png) | ![Azkar](docs/screenshots/masjid-pwa-portait-azkar.png) | ![Contact](docs/screenshots/masjid-pwa-portait-contact.png) |

| Donate | Quran Reader | Yearly Prayers |
| :---: | :---: | :---: |
| ![Donate](docs/screenshots/masjid-pwa-portait-donate.png) | ![Quran Reader](docs/screenshots/masjid-pwa-portait-full-quran.png) | ![Yearly Prayers](docs/screenshots/masjid-pwa-portait-prayers-for-current-year.png) |

| Qiblah Finder | Radio | Tasbih |
| :---: | :---: | :---: |
| ![Qiblah Finder](docs/screenshots/masjid-pwa-portait-qiblah-finder.png) | ![Radio](docs/screenshots/masjid-pwa-portait-radio.png) | ![Tasbih](docs/screenshots/masjid-pwa-portait-tasbih.png) |

| Settings (General) | Settings (Display) | |
| :---: | :---: | :---: |
| ![Settings 1](docs/screenshots/masjid-pwa-portait-setting1.png) | ![Settings 2](docs/screenshots/masjid-pwa-portait-setting2.png) | |

</details>

---

## ✨ Features

- 🕋 **Dynamic Prayer Times (EN / العربية):** Real-time Adhan & Iqamah tracking, multi-day preview (`-3` to `+7` days), countdowns, Hijri observation support, and manual refresh for live schedules.
- 📅 **Unified Yearly & Ramadan Timetables:** Full yearly schedules, multiple Jumuah shifts, automatic DST/seasonal adjustments, and printable PDF export.
- 📖 **Digital Quran Reader (EN / العربية):** Offline-cacheable Surah/Juz reader with vocalized Arabic titles, Tajweed color rules, translations, tafsir, bookmarks, and unified global audio playback.
- 📻 **Quran Radio & MP3Quran:** Live Quran radio streams plus full reciter/surah streaming from MP3Quran.net with speed control, repeat, auto-advance, favorites, and a global persistent media bar.
- 🔔 **Native Android Azan Notifications:** Exact-alarm `AlarmManager` scheduling + `mediaPlayback` foreground service for full Azan playback (Android 12–17 compliant) with Stop button and DND/Silent respect.
- 🧩 **Android Home-Screen Widgets:** Three configurable glassmorphic prayer widgets (Compact 4×1, Current Prayer 2×1, Next Prayer 2×1) with opacity settings and Friday Jumuah support.
- 🚗 **Android Auto & Android TV:** Native `MasjidMediaService` for Quran/Radio & spoken TTS prayer times in Android Auto, plus Android TV Leanback banner and D-pad navigation.
- 🧭 **Qiblah Finder, Azkar, Tasbih, Events, Posts & Donations:** Complete masjid digital hub with Light/Dark themes and full offline Service Worker caching.
- 🧩 **WordPress Plugin (`Masjid PWA Manager`):** Upload & serve Production/Staging PWA releases directly from WP Admin, edit `iqamah-settings.json` & `notifications.json` visually with non-admin RBAC, serve `/wp-json/dpt/v1/prayertime`, and embed views with zero custom HTML via `[masjid_pwa]` or Gutenberg blocks.

---

## 📚 Documentation

Full guides live under [`docs/`](docs/README.md):

- **[Onboarding Guide](docs/onboarding-guide.md)** — end-to-end walkthrough from customizing your PWA & building the `.tar.gz`, installing the WordPress plugin, managing Iqamah schedules & announcements, to signing and building the Android / Masjid TV APK.
- **[PWA Customization Reference](docs/customization.md)** — profile configuration, JSON schemas, assets, and server CSP/CORS headers.
- **[WordPress Plugin Guide](docs/wordpress-plugin.md)** — local Docker test setup, QA checklist, and live server migration.
- **[Android Build & Signing Guide](docs/android-build.md)** — OpenJDK 21, Android SDK 36, signing keys, APK vs. AAB, and Android TV.

---

## 🛠️ Customization (Multi-Profile PWA & Android Builder)

The codebase is 100% **white-label / masjid-agnostic**. All masjid-specific branding, schedules, logos, and Android settings live inside isolated profiles under `pwa-guide-and-tools/profiles/<your-masjid>/` — which are **automatically gitignored** (only `profiles/example/` is tracked as a neutral template).

### Interactive Builder Portal

![PWA & Android Builder Portal (Dark Theme)](docs/screenshots/masjid-portal-builder-dark-1.png)

```bash
python3 pwa-guide-and-tools/pwa-builder.py
```

Open `http://localhost:8080`, click **+ New Profile** to create a private gitignored profile for your masjid, configure your PWA & Android settings (including Hex/RGB colors, custom logos, and schedules), and build the customized PWA or prepare the Android overlay.

### Headless CLI

```bash
# 1. Clone the neutral sample into your private gitignored profile
cp -r pwa-guide-and-tools/profiles/example pwa-guide-and-tools/profiles/my-masjid

# 2. Edit profiles/my-masjid/profile.json & custom-masjid-logo.png, then build:
python3 pwa-guide-and-tools/pwa-builder.py --profile my-masjid -b --android
```

See [pwa-guide-and-tools/README.md](pwa-guide-and-tools/README.md) for all builder options.

---

## 🚀 Running the PWA Locally

```bash
cd masjid-web-app
python3 -m http.server 9000
```

Open `http://localhost:9000` in your browser.

---

## 🤖 Building the Android App (Capacitor 8)

All per-masjid Android icons (24 mipmaps), light/dark splashes (26 PNGs), monochrome notification icons (`ic_stat_masjid.png`), Android TV banner (`ic_banner.png`), branding strings, and Gradle `applicationId`/`versionCode` are auto-generated into gitignored `android/app/src/masjidCustom/` and `android/app/masjid-build.properties`, keeping tracked files clean.

### Highlighted Native Android Features

- **🔔 Native Azan Notifications:** Exact-alarm `AlarmManager` scheduling paired with a `mediaPlayback` foreground service (Android 12–17 compliant) for reliable full-length Azan audio playback, an inline **Stop** action button, and automatic **DND / Silent mode** respect.
- **🚗 Android Auto (`MasjidMediaService`):** Hands-free in-car experience featuring:
  - **Spoken Prayer & Iqamah Announcements:** On-demand TTS playback of today's prayer times and Iqamah schedule directly from the car display.
  - **Live Quran Radio:** Continuous streaming of live Quran radio channels with native car media controls.
  - **MP3Quran Recitations:** Browse and stream surahs from selected reciters powered by MP3Quran.net.
- **🧩 Home-Screen Prayer Widgets:** Three configurable glassmorphic widgets (**Compact 4×1**, **Current Prayer 2×1**, and **Next Prayer 2×1**) with opacity controls and automatic Friday Jumuah support.
- **📺 Android TV Ready:** Auto-generated `320×180` Leanback TV banner (`ic_banner.png`) and D-pad navigation for masjid lobby and prayer-hall displays.

### 1. Prerequisites (Linux / WSL2 Ubuntu)

```bash
# Install OpenJDK 21 and Python Pillow (for auto-generating the 56 Android PNGs)
sudo apt update
sudo apt install -y openjdk-21-jdk git curl unzip zip python3 python3-pil

export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export PATH="$JAVA_HOME/bin:$PATH"

# Install Capacitor dependencies (Node.js >= 22 required)
npm install
```

### 2. Download & Configure the Android SDK (`compileSdk = 36`)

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

### 3. Build APK or Play Store App Bundle (AAB)

```bash
# Customized debug APK (for local phone/emulator testing)
./pwa-guide-and-tools/android_build.sh --profile my-masjid

# Clean neutral white-label APK (org.masjid.app) with zero custom profile
./pwa-guide-and-tools/android_build.sh --neutral

# Signed release APK (direct install / sideloading / Android TV)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --release

# Signed Play Store App Bundle (.aab)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --bundle
```

Final builds are copied to `android-build/` at the repository root.

### 4. Generate Android Release Signing Keys

Before distributing release APKs or uploading to Google Play, generate a dedicated 4096-bit RSA PKCS12 keystore **outside** this Git repository:

```bash
python3 pwa-guide-and-tools/generate-android-signing-key.py --profile my-masjid
```

This creates `~/.android-signing/my-masjid-release.jks` (`chmod 600`) and wires it into gitignored `pwa-guide-and-tools/profiles/my-masjid/signing.properties` (`chmod 600`). Back up the `.jks` keystore file, `storePassword`, `keyAlias`, and `keyPassword` together in a password vault (e.g., Bitwarden, 1Password, KeePass) plus an encrypted offline copy.

### Android Build Concepts (For New Android Developers)
- **`.apk` vs. `.aab`:** Use `.apk` (`--release` or debug) for direct installation on phones, emulators, and Android TV. Use `.aab` (`--bundle`) for Google Play Store uploads.
- **Debug vs. Release upgrades:** Android blocks installing a release-signed APK over a debug APK — uninstall any debug build once before switching to release builds.
- **`namespace` vs. `applicationId`:** `namespace` stays fixed at `org.masjid.app` in Java/Manifest; your masjid's unique `applicationId` (e.g. `com.mymasjid.app`) is injected at build time from your profile.

---

## 🧩 WordPress Integration (`Masjid PWA Manager` Plugin)

If your masjid runs a **WordPress** website, the included white-label plugin under [`wp-plugin/masjid-pwa-manager/`](wp-plugin/masjid-pwa-manager/) eliminates manual Apache/Nginx file uploads, custom cron jobs, and iframe snippets:

- **Production & Staging PWA Slots:** Upload `.tar.gz` / `.zip` packages built by `pwa-builder.py` directly in **WP Admin → Masjid PWA → PWA Releases**, test safely on a Development URL, promote **Dev → Production** in one click, and roll back automatically from saved backups.
- **Visual & JSON Schedule Editors:** Manage `wp-content/app-config/iqamah-settings.json` and `notifications.json` with collapsible cards, drag-and-drop sorting, a live prayer preview calculator, Import/Export JSON, and 20-revision restore history.
- **Non-Admin Delegation (RBAC):** Includes a dedicated **`Masjid Schedule Manager`** WordPress role (plus a per-role permission matrix) so Imams or committee members can update prayer schedules and announcements without Administrator access.
- **Native Legacy Prayer API:** Serves `/wp-json/dpt/v1/prayertime?filter=today|month|year` directly from WordPress with transient caching and optional static JSON mirroring.
- **Zero-Code Page Embeds:** Insert `[masjid_pwa]`, `[masjid_prayers]`, or the native **`Masjid PWA Embed`** Gutenberg block into any WordPress page with zero custom HTML.

### Build & Install the Plugin ZIP

```bash
./wp-plugin/build-zip.sh
# -> wp-plugin/dist/masjid-pwa-manager-v<version>.zip
```

Upload the generated ZIP via **WP Admin → Plugins → Add New → Upload Plugin** (or download it directly from GitHub Releases). See [docs/wordpress-plugin.md](docs/wordpress-plugin.md), [docs/onboarding-guide.md](docs/onboarding-guide.md), and [wp-plugin/masjid-pwa-manager/README.md](wp-plugin/masjid-pwa-manager/README.md) for full setup and migration instructions.

---

## ⚙️ CI, Unit Tests & Automated Releases (GitHub Actions)

- **CI (`.github/workflows/ci.yml`):** Runs automatically on pushes and PRs to `main`, `masjid-android-app`, and `wp-plugin`:
  - `npm test` (`scripts/ci-validate-pwa.js`) — validates `version.js`, all JS/JSON files, `pwa-builder.html` scripts, Service Worker precache paths, and `capacitor.config.js`.
  - `python3 -m unittest discover -s pwa-guide-and-tools/tests -v` — tests `pwa-builder.py` and 56-PNG `android_assets.py` generation.
  - `./gradlew testDebugUnitTest` & `./gradlew assembleDebug` — runs Android JUnit tests and builds a neutral `org.masjid.app` debug APK artifact.
  - **WordPress Plugin CI (`wp-plugin-ci`):** Runs PHP 8.3 `php -l` across all plugin PHP files, `node --check` on admin JS, packages `./wp-plugin/build-zip.sh`, verifies the ZIP integrity, and uploads `masjid-pwa-manager-wp-plugin-zip`.
- **Releases (`.github/workflows/release.yml`):** Triggered by pushing a version tag (`git tag v11.30.0 && git push origin v11.30.0`) or via **Actions → Run workflow**:
  - Runs the full test suite first, then publishes a GitHub Release with:
    - `masjid-pwa-v<version>.tar.gz` (generic white-label PWA archive)
    - `masjid-app-v<version>.apk` (signed release APK if optional GitHub Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` are set, otherwise `masjid-app-v<version>-debug.apk`)
    - `masjid-pwa-manager-v<wp_version>.zip` (ready-to-install white-label WordPress plugin)
    - `SHA256SUMS.txt`

---

## 🎗️ Credits & Attributions

Special thanks to the open-source projects and APIs that make this app possible:

- **[Quran.com](https://quran.com/)** & **[MP3Quran.net](https://mp3quran.net/)**: Digital Quran text, translations, tafsir, and recitations.
- **[Capacitor](https://capacitorjs.com/)**: Cross-platform native Android bridge.
- **[jsPDF](https://github.com/parallax/jsPDF)** & **[jspdf-autotable](https://github.com/simonbengtsson/jspdf-autotable)**: Printable yearly prayer timetable PDFs.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
