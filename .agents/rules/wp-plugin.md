---
trigger: model_decision
description: Rules for developing, auditing, and packaging the white-label WordPress plugin under wp-plugin/masjid-pwa-manager/.
---

# WordPress Plugin — Masjid PWA Manager (`wp-plugin/`)

## Architecture & Scope
- Source lives under `wp-plugin/masjid-pwa-manager/` (100% white-label, zero third-party Composer or npm build dependencies; requires WordPress `6.0+` and PHP `7.4+`).
- Main entry point: `wp-plugin/masjid-pwa-manager/masjid-pwa-manager.php` (defines `MASJID_PWA_VERSION` and `MASJID_PWA_DB_VERSION`).
- Packaged ZIPs are built by `./wp-plugin/build-zip.sh` into gitignored `wp-plugin/dist/masjid-pwa-manager-v<version>.zip` — never commit `wp-plugin/dist/` or `*.zip`.

## Core Subsystems
- **PWA Release Slots (`includes/class-release-manager.php`):** Manages Production and Development/Staging slots under `wp-content/uploads/masjid-pwa/slots/{prod,dev}/`, rolling backups under `backups/`, and HTTP-blocked temporary staging under `staging/`.
- **Web Server Rules (`includes/class-htaccess-manager.php`):** Manages marker-delimited Apache `.htaccess` rules (root rewrites, `slots/.htaccess`, `staging/.htaccess`, `wp-content/app-config/.htaccess`) using `preg_replace_callback()` (never raw `preg_replace()` with `$1` backreferences) and generates matching Nginx snippets.
- **Schedule & Announcements Store (`includes/class-config-store.php`):** Reads/writes `wp-content/app-config/{iqamah-settings,notifications}.json` with atomic writes, schema validation, and 20-revision history in `{prefix}masjid_pwa_revisions`.
- **Native Legacy Prayer API (`includes/class-legacy-rest-api.php` & `includes/class-prayer-calculator.php`):** Serves `/wp-json/dpt/v1/prayertime?filter=today|month|year` with transient caching and optional static JSON mirror.
- **RBAC (`includes/class-capabilities.php`):** Registers the non-admin `masjid_schedule_manager` role and fine-grained capabilities (`masjid_pwa_manage_{iqamah,notifications,releases,settings}`).
- **Zero-Code Embeds (`includes/class-shortcodes.php` & `admin/js/block-embed.js`):** Provides `[masjid_pwa]`, `[masjid_prayers]`, and Gutenberg block `masjid-pwa/embed` with strict allowlisted views and CSS length validation.

## Security & Performance Invariants
- **Direct access guard:** Every PHP file must start with `if ( ! defined( 'ABSPATH' ) ) { exit; }` (or `WP_UNINSTALL_PLUGIN` in `uninstall.php`).
- **Archive extraction safety:** `.tar.gz` uploads must stream-gunzip in 64 KB chunks with a 60 MB uncompressed ceiling and `__HALT_COMPILER` stub rejection *before* opening `PharData`; block executable/config extensions in **any** dot-separated filename segment (`(?:\.|$)`), and always `unset($iterator, $phar)` in `finally`.
- **Public API DoS protection:** Strictly bound `year` (`[current_year - 1, current_year + 2]`) and `month` (`1..12`) before writing WordPress transients; purge `_transient_masjid_pwa_dpt_*` on schedule/release updates and uninstall.
- **AJAX & JSON limits:** Every `wp_ajax_*` handler must verify nonce + specific capability, enforce JSON payload byte limits (`256 KB` for schedules/notifications, `64 KB` for settings/roles) and decode depth (`<= 16`), and use `wp_safe_remote_get()` for diagnostics.
- **Frontend performance:** Keep upgrade/DB checks inside `is_admin()` with autoloaded version options so public WordPress requests incur zero extra SQL queries.
- **Output escaping:** Escape all PHP view output (`esc_html`, `esc_attr`, `esc_url`) and escape `& < > " '` in admin JS `escHtml()`.

## Verification
- PHP syntax: `find wp-plugin/masjid-pwa-manager -name '*.php' -exec php -l {} +`
- Admin JS syntax: `for f in wp-plugin/masjid-pwa-manager/admin/js/*.js; do node --check "$f"; done`
- Package & verify ZIP: `./wp-plugin/build-zip.sh && unzip -t wp-plugin/dist/masjid-pwa-manager-v*.zip`
