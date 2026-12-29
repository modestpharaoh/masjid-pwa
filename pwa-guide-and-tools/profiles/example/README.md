# Masjid Builder Profiles

This `example/` profile is tracked in Git as a neutral white-label template.

## Creating Your Own Private Masjid Profile

Every sibling folder under `pwa-guide-and-tools/profiles/<your-masjid>/` is **automatically gitignored**, so your masjid's logos, bank details, domain names, schedules, and Android signing configuration will never be accidentally committed.

1. Copy this folder:
   ```bash
   cp -r pwa-guide-and-tools/profiles/example pwa-guide-and-tools/profiles/my-masjid
   ```
   *(Or use the **+ New Profile** button in `python3 pwa-guide-and-tools/pwa-builder.py`.)*
2. Edit `profile.json` and replace `custom-masjid-logo.png` (and optional `custom-android-icon.png`, `custom-android-notif-icon.png`, `custom-android-tv-banner.png`, `custom-iqamah-schedule.json`, `custom-notifications.json`, `custom-prayers-schedule.json`).
3. Build the customized PWA + Android overlay:
   ```bash
   python3 pwa-guide-and-tools/pwa-builder.py --profile my-masjid -b --android
   ```
4. Build the customized Android APK:
   ```bash
   ./pwa-guide-and-tools/android_build.sh --profile my-masjid
   ```

## Optional Release Signing (`signing.properties`)

To build signed release APKs/AABs (`./pwa-guide-and-tools/android_build.sh --profile my-masjid --release`), run `python3 pwa-guide-and-tools/generate-android-signing-key.py --profile my-masjid` or place a gitignored `signing.properties` inside `pwa-guide-and-tools/profiles/<your-masjid>/` pointing to a keystore **outside** the repository:

```properties
storeFile=/absolute/path/to/your-release.keystore
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```
