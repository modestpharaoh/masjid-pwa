#!/usr/bin/env python3
"""
Masjid PWA & Android Builder - Local web portal and headless CLI for customizing
the Masjid PWA and Capacitor Android app from isolated masjid profiles.

Usage:
  python3 pwa-builder.py [--port 8080] [--profile <name>]
  python3 pwa-builder.py --build, -b [--profile <name>] [--android]
  python3 pwa-builder.py --build --increment-patch, -i [--profile <name>] [--android]
  python3 pwa-builder.py --build --patch, -p <N> [--profile <name>] [--android]
  python3 pwa-builder.py --android [--profile <name>]
  python3 pwa-builder.py --clean-android
  python3 pwa-builder.py --list-profiles
  python3 pwa-builder.py --print-profile-meta [--profile <name>]
  python3 pwa-builder.py --status, -s [--profile <name>]
  python3 pwa-builder.py --help, -h

Requires: Python 3.8+ (stdlib only for PWA builds; optional Pillow for --android).
"""
import base64
import html as html_mod
import http.server
import json
import mimetypes
import os
import re
import shutil
import socketserver
import sys
import tarfile
from urllib.parse import parse_qs, unquote, urlparse

# --- Configuration ---
PORT = int(sys.argv[sys.argv.index('--port') + 1]) if '--port' in sys.argv else 8080
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.normpath(os.path.join(SCRIPT_DIR, '..'))
SOURCE_DIR = os.path.normpath(os.path.join(REPO_ROOT, 'masjid-web-app'))
ANDROID_APP_DIR = os.path.join(REPO_ROOT, 'android', 'app')
HTML_FILE = os.path.join(SCRIPT_DIR, 'pwa-builder.html')
PROFILES_DIR = os.path.join(SCRIPT_DIR, 'profiles')
ACTIVE_PROFILE_FILE = os.path.join(SCRIPT_DIR, '.active-profile')
DEFAULT_PROFILE_NAME = 'example'
BUILD_ROOT = os.path.join(SCRIPT_DIR, 'pwa-build-workspace')
BUILD_DIR = os.path.join(BUILD_ROOT, 'masjid-pwa')

MAX_REQUEST_BYTES = 25 * 1024 * 1024
MAX_ARCHIVE_DOWNLOAD_BYTES = 200 * 1024 * 1024  # 200 MB guard for in-memory archive download
MULTILINE_STRING_KEYS = {'masjidDescription', 'masjidDonationMessage'}
ALLOWED_IMAGE_EXTENSIONS = ('svg', 'png', 'webp')
STATE_EXCLUDED_KEYS = {
    '_profile', 'prepareAndroidOverlay',
    'masjidLogo', 'masjidBuildingImage',
    'masjidLogoUploadData', 'masjidLogoUploadName',
    'masjidBuildingUploadData', 'masjidBuildingUploadName',
    'androidIconUploadData', 'androidIconUploadName',
    'androidNotifIconUploadData', 'androidNotifIconUploadName',
    'androidTvBannerUploadData', 'androidTvBannerUploadName',
    'prayersSchedule',
    'iqamahSettings', 'notificationsData', 'nearbyMasjids',
    'featureTitle', 'featureIcon', 'featureDescription',
    'rfTitle', 'rfIcon', 'rfDescription',
}

SOCIAL_KEYS = ['facebook', 'instagram', 'x', 'youtube', 'whatsapp', 'telegram']

SOURCE_DATA_FILES = {
    'prayers': os.path.join('assets', 'data', 'prayers-schedule.json'),
    'ramadan': os.path.join('assets', 'data', 'ramadan-schedule.json'),
    'iqamah': os.path.join('assets', 'data', 'iqamah-settings.json'),
    'notifications': os.path.join('assets', 'data', 'notifications.json'),
    'nearby': os.path.join('assets', 'data', 'nearby-masjids.json'),
}

# Active profile context (updated dynamically per CLI invocation or portal selection)
ACTIVE_PROFILE = DEFAULT_PROFILE_NAME


# --- Profile Helpers ---

def sanitize_profile_name(name):
    """Validate and normalize a profile slug to prevent path traversal."""
    cleaned = str(name or '').strip()
    if not cleaned or cleaned in ('.', '..'):
        return None
    if not re.fullmatch(r'[a-zA-Z0-9._-]+', cleaned):
        return None
    return cleaned


def list_profiles():
    """Return sorted list of available profile names under profiles/."""
    profiles = []
    if os.path.isdir(PROFILES_DIR):
        for entry in sorted(os.listdir(PROFILES_DIR)):
            safe = sanitize_profile_name(entry)
            if not safe:
                continue
            prof_dir = os.path.join(PROFILES_DIR, safe)
            if os.path.isdir(prof_dir) and os.path.isfile(os.path.join(prof_dir, 'profile.json')):
                profiles.append(safe)
    if DEFAULT_PROFILE_NAME in profiles:
        # Keep example first or sorted cleanly — put private profiles first, example last for clarity,
        # or keep alphabetical. Alphabetical with example clearly tagged in UI is super predictable.
        pass
    return profiles


def profile_dir_for(profile_name):
    safe = sanitize_profile_name(profile_name)
    if not safe:
        raise ValueError(f"Invalid profile name: '{profile_name}'. Use letters, digits, '-', '_' or '.'.")
    target = os.path.abspath(os.path.join(PROFILES_DIR, safe))
    root = os.path.abspath(PROFILES_DIR)
    if not target.startswith(root + os.sep):
        raise ValueError('Invalid profile directory path.')
    return target


def profile_paths(profile_name=None):
    """Return all file paths belonging to a profile."""
    name = sanitize_profile_name(profile_name or ACTIVE_PROFILE) or DEFAULT_PROFILE_NAME
    pdir = profile_dir_for(name)
    return {
        'name': name,
        'dir': pdir,
        'state': os.path.join(pdir, 'profile.json'),
        'prayers': os.path.join(pdir, 'custom-prayers-schedule.json'),
        'iqamah': os.path.join(pdir, 'custom-iqamah-schedule.json'),
        'notifications': os.path.join(pdir, 'custom-notifications.json'),
        'nearby': os.path.join(pdir, 'custom-nearby-masjids.json'),
        'signing': os.path.join(pdir, 'signing.properties'),
    }


def read_saved_active_profile():
    try:
        with open(ACTIVE_PROFILE_FILE, 'r', encoding='utf-8') as f:
            safe = sanitize_profile_name(f.read())
            if safe and os.path.isfile(os.path.join(PROFILES_DIR, safe, 'profile.json')):
                return safe
    except FileNotFoundError:
        pass
    return None


def set_active_profile(profile_name):
    global ACTIVE_PROFILE
    safe = sanitize_profile_name(profile_name)
    if not safe:
        raise ValueError(f"Invalid profile name: '{profile_name}'.")
    ACTIVE_PROFILE = safe
    write_text(ACTIVE_PROFILE_FILE, safe + '\n')
    return safe


def resolve_initial_profile(cli_profile=None):
    """Resolve profile priority: CLI --profile -> MASJID_PROFILE env -> .active-profile -> example."""
    if cli_profile:
        safe = sanitize_profile_name(cli_profile)
        if not safe:
            raise ValueError(f"Invalid profile name: '{cli_profile}'.")
        if not os.path.isfile(os.path.join(PROFILES_DIR, safe, 'profile.json')):
            avail = ', '.join(list_profiles()) or '(none)'
            raise FileNotFoundError(f"Profile '{safe}' not found under profiles/. Available: {avail}")
        return safe

    env_prof = sanitize_profile_name(os.environ.get('MASJID_PROFILE'))
    if env_prof and os.path.isfile(os.path.join(PROFILES_DIR, env_prof, 'profile.json')):
        return env_prof

    saved = read_saved_active_profile()
    if saved:
        return saved

    if os.path.isfile(os.path.join(PROFILES_DIR, DEFAULT_PROFILE_NAME, 'profile.json')):
        return DEFAULT_PROFILE_NAME

    avail = list_profiles()
    if avail:
        return avail[0]
    return DEFAULT_PROFILE_NAME


def create_profile(name, copy_from=None):
    """Create a new private gitignored profile under profiles/<name>/."""
    safe = sanitize_profile_name(name)
    if not safe:
        raise ValueError("Profile name must use only letters, digits, hyphens, underscores, or dots.")
    dest_dir = profile_dir_for(safe)
    if os.path.exists(dest_dir):
        raise ValueError(f"Profile '{safe}' already exists.")

    src_name = sanitize_profile_name(copy_from) or DEFAULT_PROFILE_NAME
    src_dir = os.path.join(PROFILES_DIR, src_name)
    if os.path.isdir(src_dir):
        shutil.copytree(
            src_dir,
            dest_dir,
            ignore=shutil.ignore_patterns('signing.properties', '*.keystore', '*.jks', 'README.md'),
        )
    else:
        os.makedirs(dest_dir, exist_ok=True)
        write_json_file(os.path.join(dest_dir, 'profile.json'), {})

    set_active_profile(safe)
    return safe


def _import_android_assets():
    if SCRIPT_DIR not in sys.path:
        sys.path.insert(0, SCRIPT_DIR)
    import android_assets  # noqa: PLC0415
    return android_assets


def is_pillow_available():
    try:
        import PIL  # noqa: F401, PLC0415
        return True
    except ImportError:
        return False


def is_android_overlay_active():
    return os.path.isfile(os.path.join(ANDROID_APP_DIR, 'masjid-build.properties'))


# --- File I/O ---

def read_text(path):
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()


def write_text(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)


def read_json_file(path, fallback=None):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return fallback


def write_json_file(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write('\n')


def load_state(profile_name=None):
    paths = profile_paths(profile_name)
    return read_json_file(paths['state'], {}) or {}


def save_state(params, profile_name=None):
    paths = profile_paths(profile_name)
    persist_external_inputs(params, paths)
    state = {k: v for k, v in params.items() if k not in STATE_EXCLUDED_KEYS}
    write_json_file(paths['state'], state)


def bool_param(params, key):
    return params.get(key) in (True, 'true', 'on', '1', 1)


def escape_js_string(value):
    value = str(value)
    value = value.replace('\\', '\\\\')
    value = value.replace('"', '\\"')
    value = value.replace('\n', '\\n')
    value = value.replace('\r', '')
    return value


def is_enabled(params, key):
    return bool_param(params, key)


def plain_text(value):
    return re.sub(r'\s+', ' ', str(value or '').replace('<br>', ' ')).strip()


def slugify(value, fallback='masjid'):
    raw = re.sub(r'[^a-z0-9]+', '-', str(value or '').strip().lower()).strip('-')
    return raw or fallback


def build_app_config_json(params):
    """Build the app-config JSON dict from builder params."""
    FEATURE_KEYS = [
        'enableRamadan', 'enablePrayerTimesYear', 'enableRadio', 'enableQuran',
        'enableAzkar', 'enableTasbih', 'enableQiblah', 'enableSettings',
        'enablePosts', 'enableEvents', 'enableDonation', 'enableAbout',
        'enableContact', 'showRamadanAnimation', 'showGoogleMap'
    ]
    _SOCIAL_KEYS = ['facebook', 'instagram', 'x', 'youtube', 'whatsapp', 'telegram']
    STRING_KEYS = [
        'masjidName', 'masjidFullTitle', 'masjidSite', 'masjidBaseUrl',
        'masjidDescription', 'masjidLogo', 'masjidBuildingImage',
        'masjidAddress', 'masjidPhone', 'masjidEmail',
        'masjidTimeZone', 'masjidCapacitorHostname',
        'masjidDonationMessage',
        'masjidBankName', 'masjidBankAccountName', 'masjidBankIban',
        'masjidBankBic', 'masjidBankAccountNumber',
        'masjidDonationSumUpUrl', 'masjidDonationPayPalUrl',
        'alternativeIqamahSettingsPath', 'alternativeNotificationsPath',
        'masjidEventsPath', 'masjidPostsPath'
    ]
    NUMBER_KEYS = ['masjidLat', 'masjidLng', 'ishaIqamahOffsetFromMaghrib', 'ramadanDaysBefore']
    ARRAY_KEYS = ['masjidFeatures', 'ramadanFeaturesCards']

    config = {}

    for key in STRING_KEYS:
        val = params.get(key)
        if val is not None:
            config[key] = str(val)

    for key in NUMBER_KEYS:
        val = params.get(key)
        if val is not None:
            try:
                config[key] = float(val)
            except (TypeError, ValueError):
                config[key] = 0

    for key in FEATURE_KEYS:
        val = params.get(key)
        if val is not None:
            config[key] = bool_param(params, key)

    social_links = {}
    has_social = False
    for key in _SOCIAL_KEYS:
        val = params.get(f'social_{key}')
        if val is not None:
            social_links[key] = str(val)
            has_social = True
    if has_social:
        config['masjidSocialLinks'] = social_links

    for key in ARRAY_KEYS:
        raw = params.get(key)
        if raw is not None:
            if isinstance(raw, str):
                raw = raw.strip()
                if raw:
                    parsed = json.loads(raw)
                    if isinstance(parsed, list):
                        config[key] = parsed
            elif isinstance(raw, list):
                config[key] = raw

    return config


def write_app_config_json(build_dir, params):
    """Write the resolved app config as assets/data/app-config.json in the build output."""
    config = build_app_config_json(params)
    config_path = os.path.join(build_dir, 'assets', 'data', 'app-config.json')
    write_json_file(config_path, config)
    return config


def inject_config_into_js(build_dir, config_obj):
    """Inject the resolved config into config.js by replacing the _LOADED_CONFIG placeholder."""
    config_path = os.path.join(build_dir, 'assets', 'js', 'config.js')
    content = read_text(config_path)
    json_str = json.dumps(config_obj, ensure_ascii=False)
    content = content.replace(
        'const _LOADED_CONFIG = {};',
        f'const _LOADED_CONFIG = {json_str};'
    )
    write_text(config_path, content)


def update_manifest(content, params):
    """Update manifest.json with branding info."""
    manifest = json.loads(content)

    name = params.get('masjidFullTitle', '')
    short = params.get('masjidName', '')
    desc = plain_text(params.get('masjidDescription', ''))
    theme = params.get('themeColor', '#10b981')
    bg = params.get('backgroundColor', '#ecfdf5')

    if name:
        manifest['name'] = f"{name} Prayers Web App"
    if short:
        manifest['short_name'] = f"{short} Prayers"
    if desc:
        manifest['description'] = desc[:200]
    if theme:
        manifest['theme_color'] = theme
    if bg:
        manifest['background_color'] = bg

    return json.dumps(manifest, indent=2, ensure_ascii=False) + '\n'


def update_index_html(content, params):
    """Update SEO metadata in index.html."""
    name = params.get('masjidName', 'Masjid')
    full = params.get('masjidFullTitle', name)
    desc = plain_text(params.get('masjidDescription', ''))
    safe_name = html_mod.escape(str(name), quote=True)
    safe_full = html_mod.escape(str(full), quote=True)
    safe_desc = html_mod.escape(str(desc)[:200], quote=True) if desc else f"{safe_full} Prayers Web App"

    content = re.sub(r'<title>.*?</title>', f'<title>{safe_name} Prayers</title>', content)
    content = re.sub(
        r'<meta\s+name="description"\s+content="[^"]*"',
        f'<meta name="description" content="{safe_desc}"',
        content
    )
    content = re.sub(
        r'<meta\s+property="og:title"\s+content="[^"]*"',
        f'<meta property="og:title" content="{safe_full} Prayers"',
        content
    )
    content = re.sub(
        r'<meta\s+property="og:description"\s+content="[^"]*"',
        f'<meta property="og:description" content="{safe_desc}"',
        content
    )
    return content


def update_version_js(content, params):
    """Set the custom build version using the original major.minor and user patch."""
    explicit_version = str(params.get('appVersion', '')).strip()
    version_base = str(params.get('appVersionBase', '')).strip()
    version_patch = str(params.get('appVersionPatch', '')).strip()

    if explicit_version:
        version = explicit_version
    elif version_base and re.fullmatch(r'\d+', version_patch):
        version = f'{version_base}.{version_patch}'
    else:
        original = parse_semver(current_version())
        version = current_version() if original else '1.0.0'
    suffix = ' // Custom build generated by PWA Builder'

    header = [
        '// This file is the Single Source of Truth for the app version.',
        '// Update the version here and it will propagate to the UI and Service Worker automatically.',
    ]
    return '\n'.join(header) + f'\nconst APP_VERSION = "{escape_js_string(version)}";{suffix}\n'


def parse_semver(version):
    match = re.match(r'^(\d+)\.(\d+)\.(\d+)', str(version or '').strip())
    if not match:
        return None
    return {
        'major': int(match.group(1)),
        'minor': int(match.group(2)),
        'patch': int(match.group(3)),
        'base': f'{match.group(1)}.{match.group(2)}',
        'version': f'{match.group(1)}.{match.group(2)}.{match.group(3)}',
    }


def validate_and_parse_json(raw_value, label):
    if raw_value is None or str(raw_value).strip() == '':
        return None
    try:
        return json.loads(raw_value)
    except json.JSONDecodeError as exc:
        raise ValueError(f'{label} JSON is invalid: {exc.msg}') from exc


def validate_prayers_schedule(value):
    if value is None:
        return None
    if not isinstance(value, dict) or not isinstance(value.get('standard'), dict) or not isinstance(value.get('leap'), dict):
        raise ValueError('Full year schedule must be an object with standard and leap objects.')
    return value


def validate_list(value, label):
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError(f'{label} must be a JSON array.')
    return value


def write_custom_data_files(build_dir, params):
    """Write user-imported JSON data files into the custom build."""
    data_dir = os.path.join(build_dir, 'assets', 'data')

    prayers = validate_prayers_schedule(validate_and_parse_json(params.get('prayersSchedule'), 'Full year schedule'))
    if prayers is not None:
        write_json_file(os.path.join(data_dir, 'prayers-schedule.json'), prayers)

    iqamah = validate_list(validate_and_parse_json(params.get('iqamahSettings'), 'Iqamah settings'), 'Iqamah settings')
    if iqamah is not None:
        write_json_file(os.path.join(data_dir, 'iqamah-settings.json'), iqamah)

    notifications = validate_list(validate_and_parse_json(params.get('notificationsData'), 'Notifications'), 'Notifications')
    if notifications is not None:
        write_json_file(os.path.join(data_dir, 'notifications.json'), notifications)

    nearby = validate_list(validate_and_parse_json(params.get('nearbyMasjids'), 'Nearby masjids'), 'Nearby masjids')
    if nearby is not None:
        write_json_file(os.path.join(data_dir, 'nearby-masjids.json'), nearby)


def custom_asset_path(base_dir, filename_prefix, ext):
    return os.path.join(base_dir, f'{filename_prefix}.{ext}')


def find_custom_asset(base_dir, filename_prefix):
    for ext in ALLOWED_IMAGE_EXTENSIONS:
        path = custom_asset_path(base_dir, filename_prefix, ext)
        if os.path.isfile(path):
            return path, f'{filename_prefix}.{ext}'
    return None, None


def write_uploaded_image(base_dir, params, field_prefix, filename_prefix):
    data_url = str(params.get(f'{field_prefix}Data', '')).strip()
    original_name = str(params.get(f'{field_prefix}Name', '')).strip()
    if not data_url:
        return None

    ext = os.path.splitext(original_name)[1].lower().lstrip('.')
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise ValueError(f'{field_prefix} upload must be one of: svg, png, webp.')

    if ',' in data_url:
        data_url = data_url.split(',', 1)[1]
    try:
        binary = base64.b64decode(data_url, validate=True)
    except (ValueError, base64.binascii.Error) as exc:
        raise ValueError(f'{field_prefix} upload data is invalid.') from exc

    os.makedirs(base_dir, exist_ok=True)
    for old_ext in ALLOWED_IMAGE_EXTENSIONS:
        old_path = custom_asset_path(base_dir, filename_prefix, old_ext)
        if os.path.exists(old_path):
            os.remove(old_path)

    target_path = custom_asset_path(base_dir, filename_prefix, ext)
    with open(target_path, 'wb') as f:
        f.write(binary)
    return f'{filename_prefix}.{ext}'


def persist_custom_image(base_dir, params, enabled_key, field_prefix, filename_prefix, required=True):
    if not bool_param(params, enabled_key):
        return None
    uploaded_filename = write_uploaded_image(base_dir, params, field_prefix, filename_prefix)
    if uploaded_filename:
        return uploaded_filename
    _, existing_filename = find_custom_asset(base_dir, filename_prefix)
    if existing_filename:
        return existing_filename
    if required:
        raise ValueError(f'{filename_prefix}.(svg|png|webp) is required when custom image is enabled.')
    return None


def persist_external_inputs(params, paths):
    pdir = paths['dir']
    logo_filename = persist_custom_image(pdir, params, 'useCustomLogo', 'masjidLogoUpload', 'custom-masjid-logo')
    params['masjidLogo'] = logo_filename or 'masjid-logo.png'

    building_filename = persist_custom_image(pdir, params, 'useCustomBuildingImage', 'masjidBuildingUpload', 'custom-masjid-building')
    params['masjidBuildingImage'] = building_filename or 'masjid-building-optimized.svg'

    # Optional Android-specific visual overrides (saved alongside profile.json)
    persist_custom_image(pdir, params, 'useCustomAndroidIcon', 'androidIconUpload', 'custom-android-icon', required=False)
    persist_custom_image(pdir, params, 'useCustomAndroidNotifIcon', 'androidNotifIconUpload', 'custom-android-notif-icon', required=False)
    persist_custom_image(pdir, params, 'useCustomAndroidTvBanner', 'androidTvBannerUpload', 'custom-android-tv-banner', required=False)

    persist_custom_schedule(params, 'useCustomPrayersSchedule', 'prayersSchedule', paths['prayers'], 'Full year schedule', validate_prayers_schedule)
    persist_json_data(params, 'iqamahSettings', paths['iqamah'], 'Iqamah settings')
    persist_json_data(params, 'notificationsData', paths['notifications'], 'Notifications')
    persist_json_data(params, 'nearbyMasjids', paths['nearby'], 'Nearby masjids')


def persist_custom_schedule(params, enabled_key, data_key, path, label, validator):
    if not bool_param(params, enabled_key):
        params[data_key] = ''
        return
    raw = str(params.get(data_key, '')).strip()
    if raw:
        value = validator(validate_and_parse_json(raw, label))
        write_json_file(path, value)
        params[data_key] = json.dumps(value, ensure_ascii=False)
        return
    if os.path.isfile(path):
        params[data_key] = read_text(path)
        return
    raise ValueError(f'{label} custom file is required when custom schedule is enabled.')


def persist_json_data(params, data_key, path, label):
    """Persist JSON list data to its profile file."""
    raw = str(params.get(data_key, '')).strip()
    if raw:
        value = validate_list(validate_and_parse_json(raw, label), label)
        if value is not None:
            write_json_file(path, value)
            params[data_key] = json.dumps(value, ensure_ascii=False)
            return
    if os.path.isfile(path):
        params[data_key] = read_text(path)
        return
    params[data_key] = ''


def copy_custom_images_to_build(build_dir, params, paths):
    pdir = paths['dir']
    if bool_param(params, 'useCustomLogo'):
        source, filename = find_custom_asset(pdir, 'custom-masjid-logo')
        if not source:
            raise ValueError('custom-masjid-logo.(svg|png|webp) is required when custom logo is enabled.')
        target = os.path.join(build_dir, 'assets', 'images', 'logos', filename)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copyfile(source, target)
        params['masjidLogo'] = filename

    if bool_param(params, 'useCustomBuildingImage'):
        source, filename = find_custom_asset(pdir, 'custom-masjid-building')
        if not source:
            raise ValueError('custom-masjid-building.(svg|png|webp) is required when custom building image is enabled.')
        target = os.path.join(build_dir, 'assets', 'images', 'backgrounds', filename)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copyfile(source, target)
        params['masjidBuildingImage'] = filename


def safe_archive_name(params):
    raw_name = str(params.get('masjidName', 'masjid')).lower().replace(' ', '-')
    safe_name = re.sub(r'[^a-zA-Z0-9-]', '', raw_name) or 'masjid'
    version = str(params.get('appVersion', '1.0.0'))
    return f'{safe_name}-pwa-v{version}.tar.gz'


def create_archive(build_dir, archive_path):
    with tarfile.open(archive_path, mode='w:gz') as tar:
        tar.add(build_dir, arcname='masjid-pwa')


def generate_pwa(params, profile_name=None):
    """Copy source, apply customizations, write archive, return metadata."""
    if not os.path.isdir(SOURCE_DIR):
        raise FileNotFoundError(f'Source directory not found: {SOURCE_DIR}')

    paths = profile_paths(profile_name)

    os.makedirs(BUILD_ROOT, exist_ok=True)
    if os.path.isdir(BUILD_DIR):
        shutil.rmtree(BUILD_DIR)

    shutil.copytree(SOURCE_DIR, BUILD_DIR, ignore=shutil.ignore_patterns(
        '.git', '.gitignore', 'DOCS', '__pycache__', '*.pyc'
    ))

    persist_external_inputs(params, paths)
    copy_custom_images_to_build(BUILD_DIR, params, paths)

    app_config = write_app_config_json(BUILD_DIR, params)
    inject_config_into_js(BUILD_DIR, app_config)

    manifest_path = os.path.join(BUILD_DIR, 'manifest.json')
    manifest_content = update_manifest(read_text(manifest_path), params)
    write_text(manifest_path, manifest_content)

    index_path = os.path.join(BUILD_DIR, 'index.html')
    index_content = update_index_html(read_text(index_path), params)
    write_text(index_path, index_content)

    version_path = os.path.join(BUILD_DIR, 'version.js')
    version_content = update_version_js(read_text(version_path), params)
    write_text(version_path, version_content)

    write_custom_data_files(BUILD_DIR, params)

    archive_name = safe_archive_name(params)
    archive_path = os.path.join(SCRIPT_DIR, archive_name)
    create_archive(BUILD_DIR, archive_path)

    archive_size = os.path.getsize(archive_path)
    return {
        'archive_path': archive_path,
        'archive_name': archive_name,
        'archive_size': archive_size,
        'build_dir': BUILD_DIR,
        'preview_url': f'http://localhost:{PORT}/pwa/',
        'profile': paths['name'],
    }


def prepare_android_overlay(params, profile_name=None):
    """Generate gitignored Android overlay resources + masjid-build.properties for a profile."""
    paths = profile_paths(profile_name)
    android_assets = _import_android_assets()

    # Pass effective optional custom images only when their toggles are enabled
    effective_params = dict(params)
    profile_dir = paths['dir']
    # If user unchecked custom Android icon/notif/banner, do not accidentally pick up an old file
    # Wait: android_assets reads custom-android-*.png from profile_dir if present;
    # honor explicit False toggles by filtering via a lightweight check inside android_assets or removing disabled overrides?
    # Better: keep files on disk in case user re-enables, and pass explicit paths cleanly.
    result = android_assets.generate_android_overlay(
        repo_root=REPO_ROOT,
        params=effective_params,
        profile_dir=profile_dir,
    )
    set_active_profile(paths['name'])
    result['profile'] = paths['name']
    return result


def get_profile_meta(profile_name=None):
    """Return concise metadata dict for shell scripts (android_build.sh, test_android.sh, etc.)."""
    paths = profile_paths(profile_name)
    state = load_state(paths['name'])
    masjid_name = str(state.get('masjidName') or 'Masjid').strip() or 'Masjid'
    app_version = str(state.get('appVersion') or current_version() or '1.0.0').strip()
    app_id = str(state.get('androidAppId') or 'org.masjid.app').strip() or 'org.masjid.app'
    app_name = str(state.get('androidAppName') or f'{masjid_name} App').strip()
    output_slug = str(state.get('androidOutputSlug') or f'{slugify(masjid_name)}-app').strip()
    return {
        'profile': paths['name'],
        'profileDir': paths['dir'],
        'masjidName': masjid_name,
        'appVersion': app_version,
        'androidAppId': app_id,
        'androidAppName': app_name,
        'androidOutputSlug': output_slug,
        'hasSigningProperties': os.path.isfile(paths['signing']),
    }


def get_source_json(kind):
    rel_path = SOURCE_DATA_FILES.get(kind)
    if not rel_path:
        raise FileNotFoundError('Unknown source JSON.')
    path = os.path.join(SOURCE_DIR, rel_path)
    return read_json_file(path, None)


def read_app_config_defaults():
    """Read default feature arrays from assets/data/app-config.json."""
    config_path = os.path.join(SOURCE_DIR, 'assets', 'data', 'app-config.json')
    config = read_json_file(config_path, {})
    return {
        'masjidFeatures': config.get('masjidFeatures', []),
        'ramadanFeaturesCards': config.get('ramadanFeaturesCards', []),
    }


def current_version():
    version_path = os.path.join(SOURCE_DIR, 'version.js')
    try:
        content = read_text(version_path)
    except FileNotFoundError:
        return ''
    match = re.search(r'APP_VERSION\s*=\s*"([^"]+)"', content)
    return match.group(1) if match else ''


def collect_defaults(profile_name=None):
    paths = profile_paths(profile_name)
    pdir = paths['dir']
    original_version = current_version()
    version_parts = parse_semver(original_version) or {'base': '1.0', 'patch': 0, 'version': original_version}
    saved_state = load_state(paths['name'])
    saved_version = parse_semver(saved_state.get('appVersion'))
    defaults = {
        'activeProfile': paths['name'],
        'profiles': list_profiles(),
        'isExampleProfile': paths['name'] == DEFAULT_PROFILE_NAME,
        'pillowAvailable': is_pillow_available(),
        'androidOverlayActive': is_android_overlay_active(),
        'hasSigningProperties': os.path.isfile(paths['signing']),
        'appVersionDefault': original_version,
        'appVersionBase': version_parts['base'],
        'appVersionPatch': saved_version['patch'] if saved_version else version_parts['patch'],
        'customLogoFilename': find_custom_asset(pdir, 'custom-masjid-logo')[1],
        'customBuildingFilename': find_custom_asset(pdir, 'custom-masjid-building')[1],
        'customAndroidIconFilename': find_custom_asset(pdir, 'custom-android-icon')[1],
        'customAndroidNotifIconFilename': find_custom_asset(pdir, 'custom-android-notif-icon')[1],
        'customAndroidTvBannerFilename': find_custom_asset(pdir, 'custom-android-tv-banner')[1],
        'customPrayersData': read_json_file(paths['prayers'], None),
        'customIqamahData': read_json_file(paths['iqamah'], None),
        'customNotificationsData': read_json_file(paths['notifications'], None),
        'customNearbyData': read_json_file(paths['nearby'], None),
        'sourceFiles': {
            key: f'/export/{key}'
            for key in SOURCE_DATA_FILES
        },
    }
    for key in SOURCE_DATA_FILES:
        defaults[f'{key}Data'] = get_source_json(key)

    app_config_defaults = read_app_config_defaults()
    defaults['masjidFeatures'] = app_config_defaults.get('masjidFeatures', [])
    defaults['ramadanFeaturesCards'] = app_config_defaults.get('ramadanFeaturesCards', [])

    return defaults


def _safe_filename(name: str) -> str:
    """Strip characters that could inject CRLF headers from a Content-Disposition filename."""
    return re.sub(r'[\r\n";]', '_', name)


class PWABuilderHandler(http.server.BaseHTTPRequestHandler):
    """HTTP request handler for the PWA & Android Builder portal."""

    protocol_version = "HTTP/1.1"

    def address_string(self):
        return self.client_address[0]

    def log_message(self, format, *args):
        sys.stderr.write(f"[PWA Builder] {self.address_string()} - {format % args}\n")

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path in ('/', '/index.html'):
            self._serve_html()
            return
        if path == '/favicon.png':
            workspace_favicon = os.path.join(BUILD_DIR, 'assets', 'icons', 'favicon.png')
            source_favicon = os.path.join(SOURCE_DIR, 'assets', 'icons', 'favicon.png')
            favicon_path = workspace_favicon if os.path.isfile(workspace_favicon) else source_favicon
            self._serve_file_if_exists(favicon_path, 'image/png')
            return
        if path == '/health':
            archives = [f for f in os.listdir(SCRIPT_DIR) if f.endswith('.tar.gz')]
            latest = max(archives, key=lambda f: os.path.getmtime(os.path.join(SCRIPT_DIR, f))) if archives else None
            paths = profile_paths()
            self._send_json(200, {
                'status': 'ok',
                'activeProfile': paths['name'],
                'profiles': list_profiles(),
                'source': SOURCE_DIR,
                'stateFile': paths['state'],
                'buildDir': BUILD_DIR,
                'androidOverlayActive': is_android_overlay_active(),
                'pillowAvailable': is_pillow_available(),
                'archive': os.path.join(SCRIPT_DIR, latest) if latest else None,
            })
            return
        if path == '/profiles':
            self._send_json(200, {
                'activeProfile': ACTIVE_PROFILE,
                'profiles': list_profiles(),
            })
            return
        if path == '/state':
            req_profile = qs.get('profile', [None])[0]
            try:
                target_profile = resolve_initial_profile(req_profile) if req_profile else ACTIVE_PROFILE
                self._send_json(200, {
                    'activeProfile': target_profile,
                    'profiles': list_profiles(),
                    'state': load_state(target_profile),
                    'defaults': collect_defaults(target_profile),
                })
            except (ValueError, FileNotFoundError) as e:
                self._send_json(400, {'error': str(e)})
            return
        if path.startswith('/export/'):
            self._serve_export(path.rsplit('/', 1)[-1])
            return
        if path == '/download/archive':
            self._serve_archive()
            return
        if path == '/pwa' or path.startswith('/pwa/'):
            self._serve_pwa(path)
            return
        if path.startswith('/pwa-build-workspace/'):
            rel = path[len('/pwa-build-workspace/'):].strip('/')
            full = os.path.abspath(os.path.join(BUILD_ROOT, rel))
            root = os.path.abspath(BUILD_ROOT)
            if not (full == root or full.startswith(root + os.sep)):
                self.send_error(403)
                return
            if not os.path.isfile(full):
                source_rel = rel.replace('masjid-pwa/', '', 1) if rel.startswith('masjid-pwa/') else rel
                full = os.path.abspath(os.path.join(SOURCE_DIR, source_rel))
                source_root = os.path.abspath(SOURCE_DIR)
                if not (full == source_root or full.startswith(source_root + os.sep)):
                    self.send_error(403)
                    return
                if not os.path.isfile(full):
                    self.send_error(404)
                    return
            ct = mimetypes.guess_type(full)[0] or 'application/octet-stream'
            self._send_file(full, ct)
            return

        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        try:
            if parsed.path == '/clean-build':
                self._clean_build()
                return
            if parsed.path == '/clean-archives':
                self._clean_archives()
                return
            if parsed.path == '/clean-android':
                self._clean_android()
                return
            if parsed.path == '/reset-all':
                self._reset_all()
                return
            params = self._read_params()
            if parsed.path == '/profiles/select':
                target = resolve_initial_profile(params.get('profile'))
                set_active_profile(target)
                self._send_json(200, {
                    'ok': True,
                    'activeProfile': target,
                    'profiles': list_profiles(),
                    'state': load_state(target),
                    'defaults': collect_defaults(target),
                })
                return
            if parsed.path == '/profiles/create':
                created = create_profile(params.get('name'), params.get('copyFrom') or ACTIVE_PROFILE)
                self._send_json(200, {
                    'ok': True,
                    'activeProfile': created,
                    'profiles': list_profiles(),
                    'state': load_state(created),
                    'defaults': collect_defaults(created),
                })
                return
            target_profile = sanitize_profile_name(params.get('_profile')) or ACTIVE_PROFILE
            if parsed.path == '/save':
                save_state(params, target_profile)
                paths = profile_paths(target_profile)
                self._send_json(200, {'ok': True, 'profile': target_profile, 'stateFile': paths['state']})
                return
            if parsed.path == '/prepare-android':
                self._handle_prepare_android(params, target_profile)
                return
            if parsed.path == '/build':
                self._handle_build(params, target_profile)
                return
            self.send_error(404)
        except ValueError as e:
            self._send_json(400, {'error': str(e)})
        except FileNotFoundError as e:
            self._send_json(500, {'error': str(e)})
        except RuntimeError as e:
            self._send_json(400, {'error': str(e)})
        except Exception as e:
            self._send_json(500, {'error': f'Operation failed: {str(e)}'})

    def _read_params(self):
        content_length = int(self.headers.get('Content-Length', 0))
        if content_length == 0:
            raise ValueError('Empty request body')
        if content_length > MAX_REQUEST_BYTES:
            raise ValueError('Request too large')

        raw = self.rfile.read(content_length).decode('utf-8')
        content_type = self.headers.get('Content-Type', '')
        if 'application/json' in content_type:
            params = json.loads(raw)
            if not isinstance(params, dict):
                raise ValueError('Request JSON must be an object.')
            return params

        raw_params = parse_qs(raw, keep_blank_values=True)
        return {k: v[0] for k, v in raw_params.items()}

    def _handle_prepare_android(self, params, target_profile):
        if not str(params.get('masjidName', '')).strip():
            self._send_json(400, {'error': 'Masjid Name is required'})
            return
        save_state(params, target_profile)
        pwa_meta = generate_pwa(params, target_profile)
        overlay_meta = prepare_android_overlay(params, target_profile)
        self._send_json(200, {
            'ok': True,
            'message': (
                f"Prepared Android overlay for '{target_profile}' "
                f"({overlay_meta['applicationId']}, v{overlay_meta['versionName']} / code {overlay_meta['versionCode']}, "
                f"{overlay_meta['pngCount']} PNGs)."
            ),
            'profile': target_profile,
            'buildDir': pwa_meta['build_dir'],
            'android': overlay_meta,
        })

    def _handle_build(self, params, target_profile):
        if not str(params.get('masjidName', '')).strip():
            self._send_json(400, {'error': 'Masjid Name is required'})
            return
        if not str(params.get('masjidBaseUrl', '')).strip():
            self._send_json(400, {'error': 'Base URL is required'})
            return

        save_state(params, target_profile)
        meta = generate_pwa(params, target_profile)
        overlay_meta = None
        if bool_param(params, 'prepareAndroidOverlay'):
            overlay_meta = prepare_android_overlay(params, target_profile)

        mode = params.get('buildMode', 'download')
        keep_temp = is_enabled(params, 'keepTempDir')
        keep_archive = is_enabled(params, 'keepArchive')

        if mode == 'build':
            if not keep_archive:
                self._remove_archive_files(meta['archive_path'])
            if not keep_temp and os.path.isdir(BUILD_DIR):
                shutil.rmtree(BUILD_DIR, ignore_errors=True)
            self._send_json(200, {
                'ok': True,
                'message': 'Build complete.',
                'profile': target_profile,
                'archive': meta['archive_name'] if keep_archive else None,
                'archivePath': meta['archive_path'] if keep_archive else None,
                'buildDir': meta['build_dir'] if keep_temp else None,
                'previewUrl': meta['preview_url'] if keep_temp else None,
                'android': overlay_meta,
            })
            return

        with open(meta['archive_path'], 'rb') as f:
            tar_data = f.read()

        if not keep_archive:
            self._remove_archive_files(meta['archive_path'])
        if not keep_temp and os.path.isdir(BUILD_DIR):
            shutil.rmtree(BUILD_DIR, ignore_errors=True)

        self.send_response(200)
        self.send_header('Content-Type', 'application/gzip')
        safe_archive = _safe_filename(meta['archive_name'])
        self.send_header('Content-Disposition', f'attachment; filename="{safe_archive}"')
        self.send_header('Content-Length', str(len(tar_data)))
        self.send_header('X-Preview-Url', meta['preview_url'] if keep_temp else '')
        self.end_headers()
        self.wfile.write(tar_data)

    def _remove_archive_files(self, archive_path):
        if archive_path and os.path.exists(archive_path):
            os.remove(archive_path)

    def _clean_build(self):
        self._clean_build_files_only()
        self._send_json(200, {'ok': True, 'message': 'Local temp build directory was deleted.'})

    def _clean_android(self):
        android_assets = _import_android_assets()
        removed = android_assets.clean_android_overlay(REPO_ROOT)
        self._send_json(200, {
            'ok': True,
            'message': 'Android overlay cleaned (reverted to neutral defaults).' if removed else 'No Android overlay to clean.',
        })

    def _clean_archives(self):
        count = 0
        for f in os.listdir(SCRIPT_DIR):
            if f.endswith('.tar.gz'):
                try:
                    os.remove(os.path.join(SCRIPT_DIR, f))
                    count += 1
                except OSError:
                    pass
        self._send_json(200, {'ok': True, 'message': f'Deleted {count} old archive files.'})

    def _reset_all(self):
        self._clean_build_files_only()
        android_assets = _import_android_assets()
        android_assets.clean_android_overlay(REPO_ROOT)
        paths = profile_paths()
        if paths['name'] != DEFAULT_PROFILE_NAME:
            for filename in (
                'custom-masjid-logo.svg', 'custom-masjid-logo.png', 'custom-masjid-logo.webp',
                'custom-masjid-building.svg', 'custom-masjid-building.png', 'custom-masjid-building.webp',
                'custom-android-icon.svg', 'custom-android-icon.png', 'custom-android-icon.webp',
                'custom-android-notif-icon.svg', 'custom-android-notif-icon.png', 'custom-android-notif-icon.webp',
                'custom-android-tv-banner.svg', 'custom-android-tv-banner.png', 'custom-android-tv-banner.webp',
                'custom-prayers-schedule.json',
                'custom-iqamah-schedule.json', 'custom-notifications.json', 'custom-nearby-masjids.json',
            ):
                p = os.path.join(paths['dir'], filename)
                if os.path.exists(p):
                    os.remove(p)
        self._send_json(200, {
            'ok': True,
            'message': f"Reset temp build, Android overlay, and custom assets for profile '{paths['name']}'.",
        })

    def _clean_build_files_only(self):
        shutil.rmtree(BUILD_ROOT, ignore_errors=True)

    def _serve_html(self):
        try:
            data = read_text(HTML_FILE).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except FileNotFoundError:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b'Error: pwa-builder.html not found alongside pwa-builder.py')

    def _serve_export(self, kind):
        data = get_source_json(kind)
        if data is None:
            self.send_error(404)
            return
        pretty = json.dumps(data, indent=2, ensure_ascii=False).encode('utf-8')
        filename = os.path.basename(SOURCE_DATA_FILES[kind])
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
        self.send_header('Content-Length', str(len(pretty)))
        self.end_headers()
        self.wfile.write(pretty)

    def _serve_archive(self):
        archives = [f for f in os.listdir(SCRIPT_DIR) if f.endswith('.tar.gz')]
        if not archives:
            self.send_error(404, 'No archive has been built yet.')
            return

        latest = max(archives, key=lambda f: os.path.getmtime(os.path.join(SCRIPT_DIR, f)))
        path = os.path.join(SCRIPT_DIR, latest)
        archive_size = os.path.getsize(path)
        if archive_size > MAX_ARCHIVE_DOWNLOAD_BYTES:
            self.send_error(500, 'Archive too large to serve in-memory.')
            return
        self._send_file(path, 'application/gzip', latest)

    def _serve_file_if_exists(self, path, content_type):
        if not os.path.isfile(path):
            self.send_error(404)
            return
        self._send_file(path, content_type)

    def _serve_pwa(self, request_path):
        if not os.path.isdir(BUILD_DIR):
            self._send_html_message(404, 'No customized PWA has been built yet.')
            return
        rel_path = request_path[len('/pwa/'):].strip('/') if request_path.startswith('/pwa/') else ''
        if rel_path == '':
            rel_path = 'index.html'
        rel_path = unquote(rel_path)
        full_path = os.path.abspath(os.path.join(BUILD_DIR, rel_path))
        build_root = os.path.abspath(BUILD_DIR)
        if not (full_path == build_root or full_path.startswith(build_root + os.sep)):
            self.send_error(403)
            return

        blacklist = {
            'index.html', 'manifest.json', 'version.js', 'assets/js/config.js',
            'assets/data/app-config.json', 'assets/data/prayers-schedule.json',
            'assets/data/iqamah-settings.json', 'assets/data/notifications.json',
            'assets/data/nearby-masjids.json'
        }
        if rel_path not in blacklist:
            source_file = os.path.join(SOURCE_DIR, rel_path)
            if os.path.isfile(source_file):
                if not os.path.isfile(full_path) or os.path.getmtime(source_file) > os.path.getmtime(full_path):
                    try:
                        os.makedirs(os.path.dirname(full_path), exist_ok=True)
                        shutil.copy2(source_file, full_path)
                    except Exception as e:
                        sys.stderr.write(f"[PWA Builder] Failed to auto-sync {rel_path}: {e}\n")

        if os.path.isdir(full_path):
            full_path = os.path.join(full_path, 'index.html')
        if not os.path.isfile(full_path):
            self.send_error(404)
            return
        content_type = mimetypes.guess_type(full_path)[0] or 'application/octet-stream'
        self._serve_pwa_file(full_path, content_type)

    def _serve_pwa_file(self, path, content_type, filename=None):
        with open(path, 'rb') as f:
            data = f.read()
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        if filename:
            safe_name = _safe_filename(filename)
            self.send_header('Content-Disposition', f'attachment; filename="{safe_name}"')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_file(self, path, content_type, filename=None):
        with open(path, 'rb') as f:
            data = f.read()
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        if filename:
            safe_name = _safe_filename(filename)
            self.send_header('Content-Disposition', f'attachment; filename="{safe_name}"')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_html_message(self, code, message):
        data = f'<!doctype html><title>PWA Preview</title><p>{html_mod.escape(message)}</p>'.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


# --- CLI Helper Functions ---

def has_arg(long_name, short_name=None):
    return long_name in sys.argv or (short_name and short_name in sys.argv)


def get_arg_value(long_name, short_name=None):
    for i, arg in enumerate(sys.argv):
        if arg == long_name or (short_name and arg == short_name):
            if i + 1 < len(sys.argv):
                return sys.argv[i + 1]
    return None


def print_box(title):
    print(f"\n{'=' * 60}")
    print(f"  {title}")
    print(f"{'=' * 60}")


def handle_help():
    print_box("Masjid PWA & Android Builder - Usage Guide")
    print("\n  Interactive Portal:")
    print("    python3 pwa-builder.py [--port 8080] [--profile <name>]")
    print("    Starts a local web portal for PWA & Android customization.")

    print("\n  Profiles:")
    print("    python3 pwa-builder.py --list-profiles")
    print("    python3 pwa-builder.py --status, -s [--profile <name>]")
    print("    python3 pwa-builder.py --print-profile-meta [--profile <name>]")

    print("\n  Headless PWA & Android Builds:")
    print("    python3 pwa-builder.py --build, -b [--profile <name>] [--android]")
    print("    python3 pwa-builder.py --build -i [--profile <name>] [--android]")
    print("    python3 pwa-builder.py --build -p <N> [--profile <name>] [--android]")
    print("    python3 pwa-builder.py --android [--profile <name>]")
    print("    python3 pwa-builder.py --clean-android")

    print("\n  General:")
    print("    --help, -h       Show this help message.")
    print(f"{'=' * 60}\n")
    sys.exit(0)


def handle_list_profiles():
    print_box("Available Masjid Profiles")
    profiles = list_profiles()
    if not profiles:
        print("  (No profiles found under profiles/)")
    for p in profiles:
        marker = " *" if p == ACTIVE_PROFILE else "  "
        tag = " (tracked sample)" if p == DEFAULT_PROFILE_NAME else " (private / gitignored)"
        print(f"{marker} {p}{tag}")
    print(f"{'=' * 60}\n")
    sys.exit(0)


def handle_status():
    print_box("Masjid PWA & Android Builder Status")
    paths = profile_paths()
    state = load_state()
    defaults = collect_defaults()

    version = state.get('appVersion') or defaults.get('appVersionDefault')
    print(f"  Active Profile:   {paths['name']}")
    print(f"  Available:        {', '.join(list_profiles()) or '(none)'}")
    print(f"  Current Version:  {version}")
    print(f"  Android App ID:   {state.get('androidAppId') or 'org.masjid.app'}")
    print(f"  Android Overlay:  {'Active (gitignored)' if is_android_overlay_active() else 'Neutral (default)'}")
    print(f"  Pillow Installed: {'Yes' if is_pillow_available() else 'No (install Pillow for --android)'}")
    print(f"  Source PWA:       {SOURCE_DIR}")
    print(f"  Build Workspace:  {BUILD_DIR}")
    print(f"  Profile File:     {paths['state']}")

    for key, path in [
        ('Prayers Schedule', paths['prayers']),
        ('Iqamah Schedule', paths['iqamah']),
        ('Notifications', paths['notifications']),
        ('Nearby Masjids', paths['nearby']),
        ('Android Signing', paths['signing']),
    ]:
        exists = "Exists" if os.path.isfile(path) else "Not Found"
        print(f"  {key:<18}: {exists}")

    print(f"{'=' * 60}\n")
    sys.exit(0)


def handle_clean_android():
    print_box("Clean Android Overlay")
    android_assets = _import_android_assets()
    removed = android_assets.clean_android_overlay(REPO_ROOT)
    if removed:
        for item in removed:
            print(f"  Removed: {item}")
    else:
        print("  Android overlay already clean (neutral defaults active).")
    print(f"{'=' * 60}\n")
    sys.exit(0)


def _sync_state_version_from_cli(state):
    updated_state = False

    source_ver = current_version()
    source_parts = parse_semver(source_ver)
    if source_parts:
        old_base = state.get('appVersionBase')
        if old_base != source_parts['base']:
            print(f"  Syncing Version:  {old_base} -> {source_parts['base']} (from source)")
            state['appVersionBase'] = source_parts['base']
            state['appVersionPatch'] = '0'
            state['appVersion'] = f"{source_parts['base']}.0"
            updated_state = True

    new_patch = get_arg_value('--patch', '-p')
    if new_patch:
        if re.fullmatch(r'\d+', new_patch):
            state['appVersionPatch'] = new_patch
            base = state.get('appVersionBase', '1.0')
            state['appVersion'] = f"{base}.{new_patch}"
            print(f"  Version Override: {state['appVersion']}")
            updated_state = True
        else:
            print(f"ERROR: Invalid patch number: {new_patch}")
            sys.exit(1)
    elif has_arg('--increment-patch', '-i'):
        current_patch = state.get('appVersionPatch', '0')
        if not str(current_patch).isdigit():
            current_patch = '0'
        new_patch = str(int(current_patch) + 1)
        state['appVersionPatch'] = new_patch
        base = state.get('appVersionBase', '1.0')
        state['appVersion'] = f"{base}.{new_patch}"
        print(f"  Incremented to:   {state['appVersion']}")
        updated_state = True

    return updated_state


def handle_headless_build(with_android=False, android_only=False):
    title = "Masjid Android Overlay Build" if android_only else (
        "Masjid PWA + Android Headless Build" if with_android else "Masjid PWA Headless Build"
    )
    print_box(title)

    try:
        state = load_state()
        if not state:
            print(f"ERROR: No saved state found for profile '{ACTIVE_PROFILE}'.")
            sys.exit(1)

        updated_state = _sync_state_version_from_cli(state)
        state['buildMode'] = 'build'
        state['keepTempDir'] = True
        state['keepArchive'] = True

        if updated_state:
            save_state(state)

        set_active_profile(ACTIVE_PROFILE)

        if not android_only:
            meta = generate_pwa(state)
            print(f"  Profile:  {ACTIVE_PROFILE}")
            print(f"  PWA Dir:  {meta['build_dir']}")
            print(f"  Archive:  {meta['archive_path']}")
            print(f"  Version:  {state.get('appVersion', 'unknown')}")

        if with_android or android_only:
            overlay = prepare_android_overlay(state)
            print(f"  Android App ID:   {overlay['applicationId']}")
            print(f"  Android Version:  {overlay['versionName']} (code {overlay['versionCode']})")
            print(f"  Generated PNGs:   {overlay['pngCount']}")
            print(f"  Overlay Dir:      {overlay['overlayDir']}")
            print(f"  Build Props:      {overlay['propsFile']}")

        print("  Status:   SUCCESS")
        print(f"{'=' * 60}\n")
        sys.exit(0)
    except Exception as e:
        print("  Status:   FAILED")
        print(f"  Error:    {str(e)}")
        print(f"{'=' * 60}\n")
        sys.exit(1)


def main():
    global ACTIVE_PROFILE

    if not os.path.isdir(SOURCE_DIR):
        print(f"ERROR: Source PWA directory not found at: {SOURCE_DIR}")
        print("Make sure 'masjid-web-app' exists alongside 'pwa-guide-and-tools'.")
        sys.exit(1)

    if has_arg('--help', '-h'):
        handle_help()

    if has_arg('--clean-android'):
        handle_clean_android()

    cli_profile = get_arg_value('--profile')
    try:
        ACTIVE_PROFILE = resolve_initial_profile(cli_profile)
    except (ValueError, FileNotFoundError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)

    if has_arg('--list-profiles'):
        handle_list_profiles()

    if has_arg('--print-profile-meta'):
        print(json.dumps(get_profile_meta(ACTIVE_PROFILE)))
        sys.exit(0)

    if has_arg('--status', '-s'):
        handle_status()

    if has_arg('--build', '-b'):
        handle_headless_build(with_android=has_arg('--android'), android_only=False)

    if has_arg('--android'):
        handle_headless_build(with_android=True, android_only=True)

    if not os.path.isfile(HTML_FILE):
        print(f"ERROR: UI file not found at: {HTML_FILE}")
        print("Make sure 'pwa-builder.html' exists in the same directory as this script.")
        sys.exit(1)

    print_box("Masjid PWA & Android Builder")
    print(f"  Portal:   http://localhost:{PORT}")
    print(f"  Preview:  http://localhost:{PORT}/pwa/")
    print(f"  Profile:  {ACTIVE_PROFILE}")
    print(f"  Source:   {SOURCE_DIR}")
    print(f"  State:    {profile_paths()['state']}")
    print("  Press Ctrl+C to stop")
    print(f"{'=' * 60}\n")

    with ReusableTCPServer(('', PORT), PWABuilderHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down PWA Builder...")
            httpd.shutdown()


if __name__ == '__main__':
    main()
