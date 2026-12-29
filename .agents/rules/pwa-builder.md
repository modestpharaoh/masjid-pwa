---
trigger: model_decision
description: Rules for the Multi-Profile PWA & Android Builder under pwa-guide-and-tools/.
---

# PWA & Android Builder (`pwa-guide-and-tools/`)

## Dependencies & Architecture
- `pwa-builder.py` and `generate-android-signing-key.py` use **Python 3 standard library only** (zero pip dependencies required for PWA builds or signing key generation).
- `android_assets.py` optionally uses **Pillow** (`PIL`) when generating the 56 Android PNG assets (`--android`).
- Keep all tracked files in `pwa-guide-and-tools/` 100% white-label / masjid-agnostic.

## Multi-Profile Isolation
- `pwa-guide-and-tools/profiles/example/` is tracked in Git as a neutral sample masjid.
- All other `pwa-guide-and-tools/profiles/<slug>/` folders, `pwa-guide-and-tools/.active-profile`, and `signing.properties` are **gitignored** so private logos, bank details, schedules, and Android keystores are never committed.
- Never store Android release keystores (`.jks` / `.keystore`) inside the repository — keep them outside (e.g., `~/.android-signing/<slug>-release.jks`, `chmod 600`).

## Common Commands
- Interactive portal: `python3 pwa-guide-and-tools/pwa-builder.py`
- List profiles: `python3 pwa-guide-and-tools/pwa-builder.py --list-profiles`
- Status: `python3 pwa-guide-and-tools/pwa-builder.py --profile <slug> -s`
- Build PWA only: `python3 pwa-guide-and-tools/pwa-builder.py --profile <slug> -b`
- Build PWA + Android overlay: `python3 pwa-guide-and-tools/pwa-builder.py --profile <slug> -b --android`
- Build with incremented patch: `python3 pwa-guide-and-tools/pwa-builder.py --profile <slug> -b -i [--android]`
- Reset Android overlay to neutral: `python3 pwa-guide-and-tools/pwa-builder.py --clean-android`
- Generate release signing key: `python3 pwa-guide-and-tools/generate-android-signing-key.py --profile <slug>`
- Build Android APK / AAB: `./pwa-guide-and-tools/android_build.sh --profile <slug> [--release | --bundle]`
- Build neutral APK: `./pwa-guide-and-tools/android_build.sh --neutral`

## Generated Outputs (Gitignored — Do Not Commit)
- `pwa-guide-and-tools/pwa-build-workspace/masjid-pwa/`
- `pwa-guide-and-tools/*.tar.gz`
- `android/app/src/masjidCustom/` and `android/app/masjid-build.properties`
- `android-build/*.apk` and `android-build/*.aab`
