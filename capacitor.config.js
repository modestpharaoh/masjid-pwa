const fs = require('fs');
const path = require('path');

const ROOT_DIR = __dirname;
const BUILDER_DIR = path.join(ROOT_DIR, 'pwa-guide-and-tools');
const PROFILES_DIR = path.join(BUILDER_DIR, 'profiles');
const ACTIVE_PROFILE_FILE = path.join(BUILDER_DIR, '.active-profile');
const BUILT_WEB_DIR_REL = 'pwa-guide-and-tools/pwa-build-workspace/masjid-pwa';
const SOURCE_WEB_DIR_REL = 'masjid-web-app';

function sanitizeProfileName(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed || !/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function resolveProfile() {
  const envProfile = process.env.MASJID_PROFILE;
  if (envProfile !== undefined) {
    const normalized = String(envProfile).trim().toLowerCase();
    if (!normalized || normalized === 'neutral' || normalized === 'none' || normalized === 'default') {
      return { name: null, data: {}, forceSourceWebDir: true };
    }
    const safeEnv = sanitizeProfileName(envProfile);
    if (!safeEnv) {
      return { name: null, data: {}, forceSourceWebDir: false };
    }
    const profilePath = path.join(PROFILES_DIR, safeEnv, 'profile.json');
    if (fs.existsSync(profilePath)) {
      return {
        name: safeEnv,
        data: JSON.parse(fs.readFileSync(profilePath, 'utf8')),
        forceSourceWebDir: false,
      };
    }
    return { name: safeEnv, data: {}, forceSourceWebDir: false };
  }

  if (fs.existsSync(ACTIVE_PROFILE_FILE)) {
    const safeActive = sanitizeProfileName(fs.readFileSync(ACTIVE_PROFILE_FILE, 'utf8'));
    if (safeActive) {
      const profilePath = path.join(PROFILES_DIR, safeActive, 'profile.json');
      if (fs.existsSync(profilePath)) {
        return {
          name: safeActive,
          data: JSON.parse(fs.readFileSync(profilePath, 'utf8')),
          forceSourceWebDir: false,
        };
      }
    }
  }

  return { name: null, data: {}, forceSourceWebDir: false };
}

const resolved = resolveProfile();
const profile = resolved.data || {};
const builtWebDirAbs = path.join(ROOT_DIR, BUILT_WEB_DIR_REL);
const webDir =
  process.env.MASJID_WEB_DIR ||
  (!resolved.forceSourceWebDir && fs.existsSync(builtWebDirAbs)
    ? BUILT_WEB_DIR_REL
    : SOURCE_WEB_DIR_REL);

const masjidName = String(profile.masjidName || '').trim();
const appId = String(profile.androidAppId || 'org.masjid.app').trim() || 'org.masjid.app';
const appName =
  String(profile.androidAppName || '').trim() ||
  (masjidName ? `${masjidName} App` : 'Masjid App');
const hostname =
  String(profile.masjidCapacitorHostname || '').trim() || 'masjid-app';
const notifIconColor =
  String(profile.androidNotifIconColor || '').trim() || '#10b981';

/** @type {import('@capacitor/cli').CapacitorConfig} */
const config = {
  appId,
  appName,
  webDir,
  server: {
    allowNavigation: ['*'],
    hostname,
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: true,
    adjustMarginsForEdgeToEdge: 'auto',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_masjid',
      iconColor: notifIconColor,
    },
  },
};

module.exports = config;
