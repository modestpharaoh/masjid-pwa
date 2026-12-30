# Masjid PWA Manager — WordPress Import, Testing & Migration Guide

This guide walks you step-by-step through importing **`masjid-pwa-manager-v1.0.3.zip`** into a **staging / local / test WordPress site** first, thoroughly testing every feature (PWA Prod/Dev slots, Iqamah & Announcements editors, non-admin RBAC, `/wp-json/dpt/v1/prayertime` API, and `[masjid_pwa]` embeds), and then migrating a live WordPress server cleanly.

---

## Step 1: Build the Plugin ZIP & a Fresh PWA Package

From the repository root:

```bash
# 1. Build the WordPress plugin ZIP
./wp-plugin/build-zip.sh
# -> wp-plugin/dist/masjid-pwa-manager-v1.0.3.zip

# 2. Build a customized PWA .tar.gz to upload inside WordPress (e.g. your profile or example)
python3 pwa-guide-and-tools/pwa-builder.py --profile my-masjid -b
# -> pwa-guide-and-tools/my-masjid-pwa-v11.30.0.tar.gz
```

*(If running on Windows/WSL2, grab the Windows path of the ZIP with `wslpath -w wp-plugin/dist/masjid-pwa-manager-v1.0.3.zip`.)*

---

## Step 2: Import & Activate in WordPress (Staging / Test Site First)

### Option A: Upload via WordPress Admin (Recommended)
1. Log into your **WordPress Admin** (`https://your-test-site/wp-admin/`) as an **Administrator**.
2. Go to **Plugins → Add New Plugin → Upload Plugin**.
3. Click **Choose File**, select `wp-plugin/dist/masjid-pwa-manager-v1.0.3.zip`, and click **Install Now**.
4. Click **Activate Plugin**.
5. Confirm a new **Masjid PWA** item appears in the left WordPress Admin sidebar with 4 tabs:
   - **PWA Releases**
   - **Iqamah Schedule**
   - **Announcements**
   - **Settings & API**

### Option B: Spin Up a Local Docker WordPress Test Site (Zero Risk!)
If you want to test completely locally on your laptop before touching any live server:

```bash
mkdir -p /tmp/wp-masjid-test && cd /tmp/wp-masjid-test
cat <<'EOF' > docker-compose.yml
services:
  db:
    image: mariadb:11
    environment:
      MYSQL_ROOT_PASSWORD: root
      MYSQL_DATABASE: wordpress
      MYSQL_USER: wp
      MYSQL_PASSWORD: wp
  wordpress:
    image: wordpress:php8.3-apache
    ports:
      - "8090:80"
    environment:
      WORDPRESS_DB_HOST: db
      WORDPRESS_DB_USER: wp
      WORDPRESS_DB_PASSWORD: wp
      WORDPRESS_DB_NAME: wordpress
    volumes:
      - ./uploads.ini:/usr/local/etc/php/conf.d/uploads.ini
EOF

cat <<'EOF' > uploads.ini
upload_max_filesize = 32M
post_max_size = 32M
EOF

docker compose up -d
# Open http://localhost:8090, finish the 30-second WP setup, enable Pretty Permalinks
# (Settings -> Permalinks -> Post name), then upload masjid-pwa-manager-v1.0.3.zip!
```

> **Important:** In WordPress **Settings → Permalinks**, ensure permalinks are set to **Post name** (not "Plain"), so Apache `.htaccess` and `/wp-json/dpt/v1/prayertime` work properly.

---

## Step 3: Configure Paths & Verify Server Diagnostics

1. Open **Masjid PWA → Settings & API**.
2. Under **PWA Serving Paths & Headers**:
   - Set **Production URL Slug** (e.g., `prayers-web-app`).
   - Set **Development / Staging URL Slug** (e.g., `masjid-pwa-dev` or your custom staging path).
   - Keep **Enable Development / Staging URL rewrite** and **Send CORS headers (`*`)** checked.
3. Under **Legacy Prayer API**:
   - Keep **Enable native WordPress REST API at `/wp-json/dpt/v1/prayertime`** checked.
   - Check **Also mirror static JSON files...** only if an external display/script reads `/wp-content/legacy-prayer-api/prayertime/today.json` directly.
4. Click **Save All Settings**.
5. Scroll to **Server Diagnostics** and check:
   - `Phar (.tar.gz): ✅` and `ZipArchive (.zip): ✅`
   - `Uploads Writable: ✅`, `wp-content/app-config Writable: ✅`, `Root .htaccess Writable: ✅`, `Root Markers Active: ✅`
   - `Upload Limit`: should be **>= 16M** (if it shows `2M` or `8M`, raise `upload_max_filesize = 32M` and `post_max_size = 32M` in `php.ini` / `.user.ini` / hosting panel).
   - *(On Nginx hosts, copy the auto-generated **Nginx Server Block Snippet** into your server config and reload Nginx.)*

---

## Step 4: End-to-End Testing Checklist

### Test 1 — Upload Dev PWA, Promote to Prod & Rollback
1. Go to **Masjid PWA → PWA Releases**.
2. In the **Development / Staging Slot** card, drag & drop your `*-pwa-v11.30.0.tar.gz` file and click **Upload to Development**.
3. Verify the progress bar completes and the version badge shows `v11.30.0`.
4. Click the **Public URL** link (`https://your-site/<dev-slug>/`) — confirm the full PWA loads, Service Worker registers, and assets render with zero 404s.
5. Click **Promote Dev → Production** at the top right and confirm.
6. Open the **Production Public URL** (`https://your-site/<prod-slug>/`) and verify it serves `v11.30.0`.
7. Upload a second test build (e.g., patch bumped via `pwa-builder.py -b -i`) to Dev, then expand **Saved Backups & Rollback** and click **Restore** to confirm 1-click rollback restores the prior version cleanly.
8. *(Security check)* Try uploading a `.zip` containing a dummy `evil.php` file — confirm the plugin rejects it with `Security block: executable or server config file rejected`.

### Test 2 — Iqamah Schedule Editor, Live Preview & Revisions
1. Go to **Masjid PWA → Iqamah Schedule**.
2. Click **Import JSON** and select your `iqamah-settings.json` (or click **+ Add Rule** to create/edit rules visually).
3. Test the **Live Prayer Preview Calculator** at the top:
   - Pick **today's date**, click **Preview Date** → confirm Azan, Iqamah, Hijri date, DST flag, and Jumuah shifts calculate accurately.
   - Pick a **summer combined Isha date** (e.g., June 15) → confirm Isha Iqamah follows Maghrib Iqamah + offset.
   - Pick a **Ramadan date** → confirm Ramadan rule activates cleanly.
4. Switch to the **Raw JSON** tab, verify formatting, switch back to **Visual Editor**, enter a change note, and click **Save & Publish Schedule**.
5. Click **Open Live `iqamah-settings.json` ↗** — confirm `/wp-content/app-config/iqamah-settings.json` serves your exact JSON with `Cache-Control: no-cache` and `Access-Control-Allow-Origin: *`.
6. Make a small edit, save again, then click **Restore** on the previous entry in **Revision History** and verify it restores cleanly.

### Test 3 — Announcements Editor
1. Go to **Masjid PWA → Announcements**.
2. Click **Import JSON** (or **+ Add Announcement**), verify status pills (**Active Now** / **Scheduled** / **Expired**), test reordering (`↑` / `↓`), and click **Save & Publish Announcements**.
3. Open your live Production PWA and click its manual **Refresh** button — verify your new announcement appears immediately!

### Test 4 — Non-Admin Role Delegation (RBAC)
1. In WordPress **Users → Add New User**, create a test account (e.g. `imam_test`) and set its Role to **`Masjid Schedule Manager`**.
2. Open a private/incognito browser window and log in as `imam_test`.
3. Verify the sidebar shows **ONLY**:
   - **Masjid PWA → Iqamah Schedule**
   - **Masjid PWA → Announcements**
   - *(And does NOT show PWA Releases, Settings & API, Plugins, Themes, or WP Settings!)*
4. Confirm `imam_test` can edit & save both `iqamah-settings.json` and `notifications.json`, and gets `Permission denied` if trying to access `admin.php?page=masjid-pwa-releases` directly.
5. *(Optional)* As Admin, test granting **Manage Announcements** to WordPress's built-in **Editor** role under **Settings & API → Role Permissions**.

### Test 5 — Native Legacy Prayer REST API (`/wp-json/dpt/v1/prayertime`)
1. Go to **Masjid PWA → Settings & API** and click **Run Live URL Self-Test** — confirm every check returns **HTTP 200**.
2. Click the three quick test links:
   - `/wp-json/dpt/v1/prayertime?filter=today` → verify `[ { d_date, fajr_begins, fajr_jamah, ..., jamah_changes, tomorrow, jumuah, jumuah_label, next_prayer } ]`
   - `/wp-json/dpt/v1/prayertime?filter=month` → verify double-array `[ [ ...days ] ]`
   - `/wp-json/dpt/v1/prayertime?filter=year` → verify double-array `[ [ ...365/366 days ] ]`
3. If you enabled **Static Mirror**, click **Regenerate Static Mirror Now** and verify `/wp-content/legacy-prayer-api/prayertime/today.json` returns HTTP 200.

### Test 6 — Zero-Code Page Embeds (`[masjid_pwa]` & Gutenberg Block)
1. Create a new WordPress Page (e.g. **Prayer Times Test**).
2. **Shortcode test:** Add a Shortcode block containing:
   ```text
   [masjid_pwa view="today" open_button="true"]
   ```
   *(Or try `[masjid_prayers]`, `[masjid_pwa view="yearly" height="85vh"]`, or `[masjid_pwa view="app" height="85vh"]`.)*
3. **Gutenberg block test:** Click **`+`** → search **`Masjid PWA Embed`** → pick a View and Height in the right Inspector panel.
4. Click **Preview / Publish** and confirm the embedded Today Prayer Schedule fills the page smoothly on both desktop and mobile without scrollbars or `X-Frame-Options` errors!

---

## Step 5: Migrating Safely From an Existing Manual Server Setup

When you are 100% satisfied on staging and ready to cut over your live WordPress site:

1. **Back up first** (SSH on server):
   ```bash
   sudo mkdir -p /root/pre-plugin-migration-backup
   sudo cp -a /var/www/html/.htaccess /root/pre-plugin-migration-backup/
   sudo cp -a /var/www/html/wp-content/app-config /root/pre-plugin-migration-backup/
   ```
2. **Install & activate** `masjid-pwa-manager-v1.0.3.zip` in WP Admin.
3. In **Masjid PWA → Settings & API**:
   - Set **Production URL Slug** = `prayers-web-app`
   - Set **Development URL Slug** = `masjid-pwa-dev` (or your existing staging slug)
   - Enable **Legacy Prayer API** (and **Static Mirror** if anything still fetches `/wp-content/legacy-prayer-api/prayertime/*.json`).
   - Click **Save All Settings**.
4. In **Masjid PWA → PWA Releases**, upload your latest `my-masjid-pwa-v*.tar.gz` to both **Production** and **Development**.
   - Confirm **Iqamah Schedule** and **Announcements** automatically display your existing `wp-content/app-config/*.json` data (re-save once to seed revision #1 and write `wp-content/app-config/.htaccess`).
5. **Remove the old manual webroot folders & legacy cron/rewrites** (Apache serves real folders before `.htaccess` rewrites, so moving them out activates the plugin's rewrite rules cleanly):
   ```bash
   sudo mv /var/www/html/prayers-web-app /root/pre-plugin-migration-backup/
   sudo mv /var/www/html/masjid-pwa-dev /root/pre-plugin-migration-backup/
   # Also remove any old manual RewriteRule for /wp-json/dpt/v1/prayertime from .htaccess
   # and disable any old cron entry running a legacy prayer JSON generator script
   ```
6. Click **Run Live URL Self-Test** in **Masjid PWA → Settings & API** and verify all 5 checks return **HTTP 200**!
7. Replace any old custom HTML iframe snippet on your WordPress Prayer Times page with `[masjid_pwa view="today" open_button="true"]`.
