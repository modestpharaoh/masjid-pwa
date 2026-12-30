# Masjid PWA Onboarding Guide (WordPress + Android)

This end-to-end guide takes your masjid from a fresh clone of the repository to:

1. **Customizing** the PWA & Android branding using `pwa-guide-and-tools`
2. **Building** the deployable `*.tar.gz` PWA package
3. **Installing & configuring** the **Masjid PWA Manager** WordPress plugin
4. **Uploading** the PWA to Development, testing, and promoting to **Production**
5. **Managing Iqamah schedules & announcements** visually (with copy-paste JSON examples)
6. **Embedding Prayer Times** on your WordPress site with zero custom HTML
7. **Generating a release signing key** and building a signed **Android APK** for phones and **Masjid Android TV**

---

## Prerequisites

- **Local computer:** Linux, macOS, or Windows (WSL2 Ubuntu recommended for Android builds)
- **Python 3.8+** (`python3`) — required for `pwa-guide-and-tools/pwa-builder.py`
- **Pillow** (`python3 -m pip install Pillow` or `sudo apt install python3-pil`) — required only when generating Android icons/splashes/TV banners
- **WordPress site** (Apache or Nginx, PHP 8.1+, **Pretty Permalinks** set to **Post name**)
- **Android builds only:** Node.js `>= 22.12.0`, OpenJDK 21, and Android SDK `compileSdk = 36` (see [Android Build & Signing Guide](android-build.md))

---

## Overview of the Onboarding Flow

```text
[1. Create Private Profile] ──► [2. Customize & Build .tar.gz] ──► [3. Install WP Plugin]
                                                                          │
[6. Sign & Build Android APK] ◄── [5. Embed on WP Pages] ◄── [4. Upload Dev → Prod & Edit Schedules]
```

---

## Part 1: Customize Your PWA & Build the `.tar.gz` Package

All masjid-specific branding, schedules, logos, and Android settings live inside isolated, automatically **gitignored** profiles under `pwa-guide-and-tools/profiles/<your-masjid>/`. Only `profiles/example/` is tracked in Git.

### Option A: Interactive Web Portal (Recommended)

Launch the local builder portal from the repository root:

```bash
python3 pwa-guide-and-tools/pwa-builder.py
```

Open `http://localhost:8080` in your browser.

![Masjid PWA & Android Builder — Dark Theme (Header, Profile Bar & Branding)](screenshots/masjid-portal-builder-dark-1.png)

1. Click **+ New Profile** and enter a short slug (for example, `my-masjid`).
2. Fill in **Branding & Identity**:
   - **Masjid Short Name**, **Full Title**, **Website Display**, **Base URL** (e.g., `https://mymasjid.org`)
   - **Description / Story** and **About Page Features**
3. Fill in **Location & Contact** (`masjidLat`, `masjidLng`, address, phone, email, optional Google Map).
4. Configure **Feature Toggles** (enable/disable Yearly Timetable, Quran Radio, Quran Reader, Azkar, Digital Tasbih, Qiblah Compass, Settings, Posts/Blog, Events, Donations, About, Contact).

![Masjid PWA & Android Builder — Full Sections Overview (Dark Theme)](screenshots/masjid-portal-builder-dark-overview.png)

5. Configure **Donation & Bank Details**, **Social Links**, **PWA Manifest** colors, and **Android App Settings** (unique `applicationId` like `org.mymasjid.app`, app name, TV banner option).
6. Upload your custom logo (`custom-masjid-logo.png`, `.svg`, or `.webp`) and optional building image.
7. Optionally import or edit your full-year **Adhan timetable** (`prayers-schedule.json`), **Ramadan timetable**, **Iqamah rules**, and **Announcements**.
8. Click **Save Info**, then click **Test PWA** to preview your customized app locally.
9. Click **Build & Download .tar.gz** (or **Build only .tar.gz**).

The archive is created at:

```text
pwa-guide-and-tools/my-masjid-pwa-v11.30.0.tar.gz
```

> **Tip:** To bump the patch version automatically on every build, use the CLI flag `-i` (`--build -i`) so browsers and Service Workers pick up your update right away.

### Option B: Headless CLI

```bash
# 1. Copy the neutral example profile into your private gitignored folder
cp -r pwa-guide-and-tools/profiles/example pwa-guide-and-tools/profiles/my-masjid

# 2. Edit profiles/my-masjid/profile.json and replace custom-masjid-logo.png

# 3. Build the PWA .tar.gz package
python3 pwa-guide-and-tools/pwa-builder.py --profile my-masjid -b

# 4. (Optional) Build PWA + generate Android overlay in one step
python3 pwa-guide-and-tools/pwa-builder.py --profile my-masjid -b --android
```

Check your active profile and generated output at any time:

```bash
python3 pwa-guide-and-tools/pwa-builder.py --status --profile my-masjid
```

---

## Part 2: Build & Install the WordPress Plugin (`Masjid PWA Manager`)

The **Masjid PWA Manager** plugin hosts your PWA inside WordPress with Production/Staging slots, visual schedule & announcement editors, role-based access control (RBAC), `/wp-json/dpt/v1/prayertime`, and zero-code page embeds.

### 2.1 Get the Plugin ZIP

Either download `masjid-pwa-manager-v*.zip` from **GitHub Releases**, or build it locally:

```bash
./wp-plugin/build-zip.sh
# Output: wp-plugin/dist/masjid-pwa-manager-v<version>.zip
```

### 2.2 Upload & Activate in WordPress

1. Log in to **WP Admin** (`https://your-masjid-site.org/wp-admin/`) as an **Administrator**.
2. Go to **Plugins → Add New Plugin → Upload Plugin**.
3. Choose `masjid-pwa-manager-v<version>.zip` and click **Install Now**, then **Activate Plugin**.
4. Confirm **Settings → Permalinks** is set to **Post name** (required for Apache rewrites and `/wp-json/dpt/v1/prayertime`).
5. A new **Masjid PWA** menu appears in the left sidebar with four pages:
   - **PWA Releases**
   - **Iqamah Schedule**
   - **Announcements**
   - **Settings & API**

### 2.3 Configure Paths & Check Server Diagnostics

1. Open **Masjid PWA → Settings & API**.
2. Under **PWA Serving Paths & Headers**:
   - **Production URL Slug:** e.g., `prayers-web-app` → `https://your-site/prayers-web-app/`
   - **Development / Staging URL Slug:** e.g., `masjid-pwa-dev` → `https://your-site/masjid-pwa-dev/`
   - Keep **Enable Development / Staging URL rewrite** checked.
   - Keep **Send CORS headers on `wp-content/app-config/*.json` and `/wp-json/dpt/v1/prayertime`** checked (with `*` so Android Capacitor apps can fetch live schedules).
3. Under **Legacy Prayer API**, keep **Enable native WordPress REST API at `/wp-json/dpt/v1/prayertime`** checked.
4. Click **Save All Settings**.
5. Scroll to **Server Diagnostics** and confirm:
   - `Phar (.tar.gz)` and `ZipArchive (.zip)` are enabled.
   - `Uploads Writable`, `wp-content/app-config Writable`, and `Root .htaccess Writable` are green.
   - `upload_max_filesize` and `post_max_size` are **at least 16M** (32M recommended; customized PWA archives are typically 6–10 MB).

> **Nginx Hosting:** Copy the auto-generated **Nginx Server Block Snippet** shown in **Settings & API** into your site's Nginx config and reload Nginx.

![WordPress Plugin — Settings & API](screenshots/wp-plugin-settings.png)

---

## Part 3: Upload Your PWA `.tar.gz` (Dev → Test → Production)

1. Go to **Masjid PWA → PWA Releases**.
2. In the **Development / Staging Slot** card, drag & drop your `my-masjid-pwa-v*.tar.gz` file and click **Upload to Development**.
3. Wait for the progress bar to finish and confirm the version badge updates (e.g., `v11.30.0`).
4. Click the **Public URL** link (`https://your-site/masjid-pwa-dev/`) to test on your phone, desktop, and Masjid TV browser.
5. Once verified, click **Promote Dev → Production** at the top right and confirm.
6. Open your **Production Public URL** (`https://your-site/prayers-web-app/`) and verify everything renders cleanly.

| Mobile PWA View | Desktop / TV Landscape View |
| :---: | :---: |
| ![Mobile Prayer View](screenshots/masjid-pwa-portait-prayers-table-sunrise.png) | ![Desktop Prayer View](screenshots/masjid-pwa-landscape-prayers-table-sunrise.png) |

### Rollback & Security
- Every deployment automatically creates a saved backup. Expand **Saved Backups & Rollback** on either slot card and click **Restore** for instant 1-click rollback.
- The uploader enforces a strict static-file allowlist and rejects `.php`, `.phtml`, `.phar`, `.htaccess`, symlinks, and path-traversal entries automatically.

![WordPress Plugin — PWA Releases](screenshots/wp-plugin-releases.png)

---

## Part 4: Manage Iqamah Times & Announcements

Once the plugin is active, your masjid's live **Iqamah schedule** and **announcements** are stored under `wp-content/app-config/` and served with `Cache-Control: no-cache` and CORS headers — so both the **PWA** and your **Android / TV apps** pick up changes immediately without rebuilding or re-uploading the PWA.

### 4.1 Iqamah Schedule (`iqamah-settings.json`)

1. Open **Masjid PWA → Iqamah Schedule**.
2. Use the **Visual Editor** tab to add or edit schedule blocks (**+ Add Rule**), collapse/expand cards, sort by date, or import an existing JSON file (**Import JSON**).
3. Test any date before publishing using the **Live Prayer Preview Calculator** at the top (even unsaved changes work!).
   - Test **today's date** to verify Adhan, Iqamah, Hijri date, DST, and Jumuah shifts.
   - Test a **summer date** if Isha is combined after Maghrib.
   - Test a **Ramadan date** to confirm the Ramadan block activates.
4. Enter an optional change note (e.g., `Updated Summer DST and Jumuah times`) and click **Save & Publish Schedule**.
5. Click **Open Live `iqamah-settings.json` ↗** to confirm the live JSON endpoint responds properly.

#### Example `iqamah-settings.json`

Each block takes effect starting on `startDate` (`YYYY-MM-DD`) and remains active until the next block's `startDate`:

```json
[
  {
    "startDate": "2026-01-01",
    "description": "Winter Schedule",
    "fajr": { "type": "offset", "value": 25 },
    "zuhr": { "type": "fixed", "value": "13:15" },
    "asr": { "type": "offset", "value": 15 },
    "maghrib": { "type": "offset", "value": 5 },
    "isha": { "type": "offset", "value": 15 },
    "jumuah": ["13:15", "14:15"],
    "hijriOffset": 0
  },
  {
    "startDate": "2026-03-29",
    "description": "Summer Time (DST) — Combined Isha",
    "fajr": { "type": "offset", "value": 20 },
    "zuhr": { "type": "fixed", "value": "13:30" },
    "asr": { "type": "offset", "value": 15 },
    "maghrib": { "type": "offset", "value": 5 },
    "isha": { "type": "maghrib" },
    "jumuah": ["13:15", "14:15"],
    "hijriOffset": 0
  }
]
```

**Supported rule types:**
- `offset`: Minutes after Adhan (e.g., `{"type": "offset", "value": 15}`).
- `fixed`: Exact 24-hour clock time (e.g., `{"type": "fixed", "value": "13:30"}`).
- `maghrib` *(Isha only)*: Follows immediately after Maghrib Iqamah (plus the optional offset configured in **Settings & API**).
- `hijriOffset`: Integer adjustment (`-1`, `0`, `+1`) for moon-sighting alignment.

![WordPress Plugin — Iqamah Schedule Manager](screenshots/wp-plugin-iqamah.png)

### 4.2 Announcements (`notifications.json`)

1. Open **Masjid PWA → Announcements**.
2. Click **+ Add Announcement** (or **Import JSON**).
3. Set:
   - **Message** (multi-line supported)
   - **Start Date** / **End Date** (`YYYY-MM-DD`)
   - **Duration** (seconds shown on rotating displays/TVs)
   - **Important** toggle (priority highlight styling)
   - **Font Size** (`1`–`3`)
   - Optional **QR Link** (URL rendered as a scannable QR code on the display)
   - Optional **Hide in portrait** / **TV only** flags
4. Filter by **All Statuses**, **Active Today**, **Scheduled (Future)**, or **Expired** to keep the list tidy.
5. Click **Save & Publish Announcements**.
6. Both pages keep a **20-save Revision History** with 1-click **Restore**.

#### Example `notifications.json`

```json
[
  {
    "message": "Please silence your mobile phone before entering the prayer hall.",
    "startDate": "2026-01-01",
    "endDate": "2100-01-01",
    "duration": 6,
    "important": false,
    "fontSize": 3,
    "hide-in-portrait": true,
    "tv-only": true
  },
  {
    "message": "Community Iftar & Dinner this Saturday after Maghrib.\nRegister using the QR code.",
    "startDate": "2026-02-18",
    "endDate": "2026-03-20",
    "duration": 10,
    "important": true,
    "fontSize": 2,
    "qrLink": "https://your-masjid-site.org/events",
    "hide-in-portrait": false,
    "tv-only": false
  }
]
```

![WordPress Plugin — Announcements Manager](screenshots/wp-plugin-announcements.png)

### 4.3 Delegate Updates Safely (No Admin Required!)

To let an Imam or committee member update **Iqamah Schedule** and **Announcements** without giving them WordPress Administrator access:

1. Go to **Users → Add New User**.
2. Assign the dedicated **`Masjid Schedule Manager`** role.
3. When they log in, they will see **only** `Iqamah Schedule` and `Announcements` — not `PWA Releases`, `Settings & API`, Plugins, Themes, or WordPress Settings.
4. You can also grant individual capabilities to existing roles (such as **Editor**) under **Settings & API → Role Permissions**.

---

## Part 5: Embed Prayer Times in WordPress Pages

No custom HTML or iframes needed. On any WordPress Page or Post, use either a **Shortcode** or the **`Masjid PWA Embed`** Gutenberg block:

| Shortcode | Output |
| :--- | :--- |
| `[masjid_pwa]` or `[masjid_prayers]` | Today's Prayer Schedule (default) |
| `[masjid_pwa view="today" open_button="true"]` | Today's Schedule + **"Open Full App"** button |
| `[masjid_pwa view="app" height="85vh"]` | Full Masjid PWA App |
| `[masjid_pwa view="yearly" height="85vh"]` | Yearly Prayer Timetable |
| `[masjid_pwa view="ramadan" height="85vh"]` | Ramadan Timetable |
| `[masjid_pwa view="quran" height="85vh"]` | Digital Quran Reader |
| `[masjid_pwa view="radio" height="80vh"]` | Quran Radio & Recitations |
| `[masjid_pwa view="today" slot="dev"]` | Preview the Development/Staging slot |

In the Gutenberg Block Editor, click **`+`**, search for **`Masjid PWA Embed`**, and pick the **View**, **Slot**, and **Height** in the right sidebar Inspector panel.

> **Verify REST API & URLs:** Open **Masjid PWA → Settings & API** and click **Run Live URL Self-Test** to confirm every endpoint returns **HTTP 200**.

---

## Part 6: Build a Signed Android App (Phones & Masjid TV)

The Capacitor 8 Android wrapper generates all per-masjid icons (24 mipmaps), light/dark splashes (26 PNGs), monochrome notification icon (`ic_stat_masjid.png`), and **Android TV Leanback banner (`ic_banner.png`)** automatically from your profile into gitignored overlay directories.

> For full SDK installation steps, see the [Android Build & Signing Guide](android-build.md).

### 6.1 Generate Your Release Signing Key (One-Time)

Generate a dedicated 4096-bit RSA PKCS12 keystore **outside** the Git repository:

```bash
python3 pwa-guide-and-tools/generate-android-signing-key.py --profile my-masjid
```

What this creates:
- Keystore: `~/.android-signing/my-masjid-release.jks` (`chmod 600`)
- Profile config: `pwa-guide-and-tools/profiles/my-masjid/signing.properties` (`chmod 600`, **gitignored**)

> **Critical:** Back up the `.jks` file, `storePassword`, `keyAlias`, and `keyPassword` together in a password vault (Bitwarden, 1Password, KeePass) plus an encrypted offline copy. You **cannot** publish updates to an already-installed Android app without the same signing key.

### 6.2 Build the Signed APK or Play Store Bundle (AAB)

```bash
# Signed release APK (for direct install on phones, tablets & Masjid Android TV)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --release

# Signed Play Store App Bundle (.aab — for Google Play Console uploads)
./pwa-guide-and-tools/android_build.sh --profile my-masjid --bundle

# Debug APK (for quick local phone/emulator testing)
./pwa-guide-and-tools/android_build.sh --profile my-masjid
```

Final builds are placed in `android-build/` at the repository root.

### 6.3 Installing on a Masjid Android TV

1. Copy the signed `.apk` from `android-build/` onto a USB drive (or share it via a local file transfer app like **Send Files to TV** / `adb install`).
2. On the Android TV, enable **Install from unknown sources** for your file manager or sideloader.
3. Install the APK — it appears on the TV home screen with your masjid's custom `320×180` Leanback banner (`ic_banner.png`) and supports D-pad navigation.
4. Set the app to open **Prayer Times** in landscape mode. It automatically fetches live updates from your WordPress site's `wp-content/app-config/iqamah-settings.json` and `notifications.json`!

> **Upgrading later:** Android blocks installing a release-signed APK directly over a debug APK. Uninstall any debug build once before switching to your signed release APK.

---

## Next Steps & Further Reading

- [PWA Customization Reference](customization.md) — detailed field descriptions, JSON schemas, assets, and server CSP/CORS rules.
- [WordPress Plugin Guide](wordpress-plugin.md) — local Docker test setup, full QA checklist, and migrating an existing live server.
- [Android Build & Signing Guide](android-build.md) — OpenJDK 21 / Android SDK 36 setup, neutral white-label builds, Android Auto, and troubleshooting.
