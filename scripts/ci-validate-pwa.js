#!/usr/bin/env node
/**
 * Zero-dependency PWA & White-Label integrity validator for CI and `npm test`.
 *
 * Checks:
 *  1. masjid-web-app/version.js semver (major.minor.0 convention)
 *  2. JS syntax (`node --check`) across all non-minified PWA JS files,
 *     capacitor.config.js, and inline <script> blocks in pwa-builder.html
 *  3. JSON syntax across all data/config JSON files
 *  4. Service Worker `staticUrlsToCache` entries all exist on disk
 *  5. Dynamic `capacitor.config.js` resolution (neutral + example profile)
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PWA_DIR = path.join(ROOT, 'masjid-web-app');
let failures = 0;

function pass(msg) {
  console.log(`  PASS: ${msg}`);
}

function fail(msg) {
  console.error(`  FAIL: ${msg}`);
  failures += 1;
}

function walkFiles(dir, predicate, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, results);
    } else if (predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function checkNodeSyntax(filePath, label) {
  try {
    execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
  } catch (err) {
    fail(`JS syntax error in ${label}: ${err.stderr?.toString() || err.message}`);
  }
}

console.log('=== 1. Checking masjid-web-app/version.js ===');
const versionJs = fs.readFileSync(path.join(PWA_DIR, 'version.js'), 'utf8');
const verMatch = versionJs.match(/const\s+APP_VERSION\s*=\s*"(\d+\.\d+\.\d+)"/);
if (!verMatch) {
  fail('Could not find valid semver APP_VERSION in masjid-web-app/version.js');
} else {
  const version = verMatch[1];
  if (!version.endsWith('.0')) {
    fail(`Source APP_VERSION (${version}) must end with .0 (patch reserved for custom builds)`);
  } else {
    pass(`APP_VERSION = "${version}"`);
  }
}

console.log('=== 2. Checking JavaScript syntax ===');
const jsFiles = [
  path.join(ROOT, 'capacitor.config.js'),
  path.join(PWA_DIR, 'version.js'),
  path.join(PWA_DIR, 'service_worker.js'),
  ...walkFiles(path.join(PWA_DIR, 'assets', 'js'), (_, name) => name.endsWith('.js') && !name.endsWith('.min.js')),
];
for (const file of jsFiles) {
  checkNodeSyntax(file, path.relative(ROOT, file));
}
pass(`Checked ${jsFiles.length} JavaScript files`);

// Check inline <script> blocks inside pwa-builder.html
const builderHtml = fs.readFileSync(path.join(ROOT, 'pwa-guide-and-tools', 'pwa-builder.html'), 'utf8');
const scriptBlocks = [...builderHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scriptBlocks.length === 0) {
  fail('No <script> blocks found in pwa-builder.html');
} else {
  scriptBlocks.forEach((match, idx) => {
    const tmp = path.join(os.tmpdir(), `pwa-builder-script-${process.pid}-${idx}.js`);
    fs.writeFileSync(tmp, match[1], 'utf8');
    try {
      checkNodeSyntax(tmp, `pwa-builder.html <script #${idx + 1}>`);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });
  pass(`Checked ${scriptBlocks.length} inline <script> block(s) in pwa-builder.html`);
}

console.log('=== 3. Checking JSON files ===');
const jsonFiles = [
  path.join(ROOT, 'package.json'),
  path.join(PWA_DIR, 'manifest.json'),
  ...walkFiles(path.join(PWA_DIR, 'assets', 'data'), (_, name) => name.endsWith('.json')),
  path.join(ROOT, 'pwa-guide-and-tools', 'profiles', 'example', 'profile.json'),
];
for (const file of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in ${path.relative(ROOT, file)}: ${err.message}`);
  }
}
pass(`Validated ${jsonFiles.length} JSON files`);

console.log('=== 4. Checking Service Worker staticUrlsToCache paths ===');
const swSource = fs.readFileSync(path.join(PWA_DIR, 'service_worker.js'), 'utf8');
const cacheMatch = swSource.match(/const\s+staticUrlsToCache\s*=\s*\[([\s\S]*?)\];/);
if (!cacheMatch) {
  fail('Could not locate staticUrlsToCache array in service_worker.js');
} else {
  const entries = [...cacheMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  let checked = 0;
  for (const entry of entries) {
    if (entry === './' || entry === '/' || entry.startsWith('http://') || entry.startsWith('https://')) {
      continue;
    }
    const cleanRel = entry.replace(/^\.\//, '').split('?')[0];
    const target = path.join(PWA_DIR, cleanRel);
    if (!fs.existsSync(target)) {
      fail(`Missing Service Worker precache file: masjid-web-app/${cleanRel}`);
    }
    checked += 1;
  }
  pass(`Verified ${checked} local staticUrlsToCache entries exist on disk`);
}

console.log('=== 5. Checking capacitor.config.js resolution ===');
for (const [profile, expectedAppId] of [
  ['neutral', 'org.masjid.app'],
  ['example', 'org.masjid.app'],
]) {
  const out = execFileSync(
    process.execPath,
    ['-e', 'console.log(JSON.stringify(require("./capacitor.config.js")))'],
    { cwd: ROOT, env: { ...process.env, MASJID_PROFILE: profile }, encoding: 'utf8' }
  );
  const cfg = JSON.parse(out);
  if (cfg.appId !== expectedAppId) {
    fail(`capacitor.config.js (${profile}) appId=${cfg.appId}, expected ${expectedAppId}`);
  }
  if (cfg.plugins?.LocalNotifications?.smallIcon !== 'ic_stat_masjid') {
    fail(`capacitor.config.js (${profile}) smallIcon must be ic_stat_masjid`);
  }
}
pass('Verified capacitor.config.js neutral & example resolution');

if (failures > 0) {
  console.error(`\nValidation failed with ${failures} error(s).`);
  process.exit(1);
}
console.log('\nAll PWA & builder checks passed!');
