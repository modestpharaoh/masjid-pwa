# Masjid PWA Documentation

Welcome to the official documentation for the **Masjid PWA**, **Capacitor 8 Android App**, and **Masjid PWA Manager WordPress Plugin**.

Every tracked file in this repository is 100% **white-label / masjid-agnostic**. All masjid-specific branding, schedules, logos, and Android signing settings live inside private gitignored profiles (`pwa-guide-and-tools/profiles/<your-masjid>/`).

---

## Guides

| Guide | Purpose |
| :--- | :--- |
| **[Onboarding Guide](onboarding-guide.md)** | **Start here.** End-to-end walkthrough: customize your PWA with `pwa-guide-and-tools`, build the `.tar.gz`, install the WordPress plugin, manage Iqamah times & announcements (with examples & screenshots), embed views in WordPress, and build a signed Android APK / TV app. |
| **[PWA Customization Reference](customization.md)** | Full reference for `profile.json`, `prayers-schedule.json`, `ramadan-schedule.json`, `iqamah-settings.json`, `notifications.json`, `nearby-masjids.json`, assets, manifest/SEO, and server CSP/CORS headers. |
| **[WordPress Plugin Guide](wordpress-plugin.md)** | Local Docker WordPress test setup, end-to-end verification checklist, RBAC delegation, `/wp-json/dpt/v1/prayertime` REST API, and live server migration steps. |
| **[Android Build & Signing Guide](android-build.md)** | Prerequisites (OpenJDK 21, Android SDK 36), generating a release signing keystore, building debug/release `.apk` and Play Store `.aab` packages, Android TV / Auto notes, and common troubleshooting. |

---

## Documentation Structure

```text
docs/
├── README.md                  # This index
├── onboarding-guide.md        # Complete WordPress + PWA + Android onboarding walkthrough
├── customization.md           # Config, JSON data schemas, assets, and server headers
├── wordpress-plugin.md        # WordPress staging, testing checklist, and migration guide
├── android-build.md           # Capacitor 8 Android builds, signing keys, and Android TV
└── screenshots/               # App, PWA Builder, and WordPress Admin screenshots
```

## Quick Links

- **Root overview:** [../README.md](../README.md)
- **Builder CLI reference:** [../pwa-guide-and-tools/README.md](../pwa-guide-and-tools/README.md)
- **WordPress plugin overview:** [../wp-plugin/masjid-pwa-manager/README.md](../wp-plugin/masjid-pwa-manager/README.md)
