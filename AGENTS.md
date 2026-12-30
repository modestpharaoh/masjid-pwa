# Masjid PWA, Android App & WordPress Plugin — Agent Guide

White-label open-source repository containing the **Masjid PWA** (`masjid-web-app/`), **Capacitor 8 Android Wrapper** (`android/` — native Azan notifications, Home-Screen Widgets, Android TV, and Android Auto), **Multi-Profile PWA & Android Builder** (`pwa-guide-and-tools/`), and **WordPress Plugin** (`wp-plugin/masjid-pwa-manager/`).

## Repository Map

| Path | Role |
| :--- | :--- |
| `masjid-web-app/` | Source vanilla HTML/CSS/JS PWA, Service Worker (`service_worker.js`), and version SoT (`version.js`) |
| `android/` | Capacitor 8 Android project (white-label native Java in `android/app/src/main/java/org/masjid/app/`, gitignored overlay in `src/masjidCustom/`) |
| `capacitor.config.js` | Dynamic Capacitor config (reads `MASJID_PROFILE` or `pwa-guide-and-tools/.active-profile`, defaults to neutral `org.masjid.app`) |
| `pwa-guide-and-tools/` | Python 3 PWA & Android customizer (`pwa-builder.py`, `android_assets.py`, `android_build.sh`, `generate-android-signing-key.py`, `profiles/example/`) |
| `wp-plugin/` | White-label WordPress plugin (`masjid-pwa-manager/`) and ZIP packager (`build-zip.sh`) |
| `test_android.sh`, `auto_test.sh` | Profile-driven Android emulator & Android Auto DHU test scripts |
| `docs/` | Standardized documentation (`README.md`, `onboarding-guide.md`, `customization.md`, `wordpress-plugin.md`, `android-build.md`) and screenshots |

## Environment & Key Commands

- **Node.js:** `24.15.0` (`.nvmrc`; `engines`: `>=22.12.0`, npm `>=10`)
- **Serve PWA locally:** `cd masjid-web-app && python3 -m http.server 9000`
- **Launch Builder Web Portal:** `python3 pwa-guide-and-tools/pwa-builder.py`
- **Build customized PWA (+ Android overlay):** `python3 pwa-guide-and-tools/pwa-builder.py --profile <slug> -b [--android]`
- **Build Android APK / AAB:** `./pwa-guide-and-tools/android_build.sh --profile <slug> [--release | --bundle]`
- **Build neutral white-label APK (`org.masjid.app`):** `./pwa-guide-and-tools/android_build.sh --neutral`
- **Generate release signing key:** `python3 pwa-guide-and-tools/generate-android-signing-key.py --profile <slug>`
- **Package WordPress plugin ZIP:** `./wp-plugin/build-zip.sh`
- **Sync Capacitor Android:** `npm run cap:sync`

## Universal Rules

1. **Keep tracked files 100% white-label / masjid-agnostic.** Never hardcode a specific masjid's name, domain, package ID, logo, bank details, or contact info in tracked files. All per-masjid customizations belong in gitignored `pwa-guide-and-tools/profiles/<slug>/` (only `profiles/example/` is tracked).
2. **Never edit generated or copied artifacts.** Edit sources instead of `pwa-guide-and-tools/pwa-build-workspace/`, `android/app/src/main/assets/public/`, `android/app/src/masjidCustom/`, `android/app/masjid-build.properties`, or `wp-plugin/dist/`.
3. **Protect signing secrets and private profiles.** Never commit `signing.properties`, `*.jks`, `*.keystore`, `pwa-guide-and-tools/.active-profile`, or private `pwa-guide-and-tools/profiles/<slug>/` folders.
4. **Scope changes cleanly and skip noise paths.** Skip `node_modules/`, `android-build/`, `android/.gradle/`, `android/app/build/`, `wp-plugin/dist/`, `.venv/`, `*.tar.gz`, `*.zip`, `*.apk`, `*.aab`, `*.min.js`, `*.min.css`, and binary media/fonts unless explicitly debugging them.
5. **Preserve backward compatibility.** Keep `/masjid-content` alongside legacy `/wp-content`, and preserve `/wp-json` compatibility routes in `masjid-web-app/` and `wp-plugin/`.

## Scoped Rules (`.agents/rules/`)

Load the relevant rule file when working on a specific area:

- `pwa-web-app.md` — `masjid-web-app/` versioning, service worker caching, Smart TV compatibility, Arabic RTL/BiDi rules
- `android-capacitor.md` — `android/` native Java, Azan pipeline, Android Auto media service, widgets, Capacitor overlay build flow
- `pwa-builder.md` — `pwa-guide-and-tools/` multi-profile builder, Pillow asset generation, release signing helper
- `wp-plugin.md` — `wp-plugin/masjid-pwa-manager/` WordPress plugin architecture, security/memory invariants, ZIP packaging
