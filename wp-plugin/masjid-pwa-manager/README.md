# Masjid PWA Manager (WordPress Plugin)

White-label WordPress plugin for hosting and managing the **Masjid PWA** on any WordPress site without SSH, manual Apache edits, or Node.js cron scripts.

## Features

- **Production & Development PWA Slots:** Upload `.tar.gz` (from `pwa-builder.py`) or `.zip` directly in WP Admin, test on `/<dev-slug>/`, 1-click **Promote Dev → Production**, automatic backups, and 1-click **Rollback**.
- **Hardened Static Extraction:** Strict extension allowlist blocks `.php`, `.phtml`, `.phar`, `.htaccess`, symlinks, and path traversal, plus defense-in-depth `slots/.htaccess` disabling PHP execution.
- **Iqamah & Announcements Editors (`wp-content/app-config/`):** Dual **Visual Form + Raw JSON** editors with Import/Export, schema validation, **Live Prayer Preview Calculator** (test any date before saving), and 20-version revision history with 1-click restore.
- **Role-Based Access Control (RBAC):** Dedicated **`Masjid Schedule Manager`** role (sees only Iqamah Schedule & Announcements) plus a Settings permission matrix to delegate to existing WP roles without granting Administrator privileges.
- **Native Legacy Prayer REST API (`/wp-json/dpt/v1/prayertime`):** Live PHP calculation for `filter=today`, `filter=month`, `filter=year`, and `filter=day&date=YYYY-MM-DD` with Jumuah times & labels, global DST via `DateTimeZone`, Umm al-Qura Hijri + `hijriOffset`, live `next_prayer`, transient caching, and an optional static mirror under `wp-content/legacy-prayer-api/prayertime/`.
- **Zero-Code Page Embeds:** `[masjid_pwa]`, `[masjid_prayers]`, and native Gutenberg block **`Masjid PWA Embed`** supporting `view="today|app|yearly|ramadan|quran|radio|azkar|tasbih|qiblah|donate"`, `slot="prod|dev"`, `height`, `min_height`, and `open_button="true"`.

## Build Uploadable ZIP

```bash
./wp-plugin/build-zip.sh
# Output: wp-plugin/dist/masjid-pwa-manager-v1.0.3.zip
```

See [docs/wordpress-plugin.md](../../docs/wordpress-plugin.md) for full installation, testing, and production migration steps, and [docs/onboarding-guide.md](../../docs/onboarding-guide.md) for the end-to-end WordPress + PWA + Android onboarding walkthrough.
