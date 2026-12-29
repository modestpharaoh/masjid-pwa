/**
 * Prayer Schedule Service (DOM-free shared core)
 *
 * Shared by prayer-times.html and ramadan.html.
 * Generates accurate prayer/iqamah timetables for ANY Gregorian year offline
 * from prayers-schedule.json (standard/leap) + iqamah-settings.json, with:
 *   - Per-date DST offset & dstDelta transition detection (+60 / -60 / 0)
 *   - Per-year localStorage + in-memory caching without clobbering adjacent years
 *   - Automatic cache invalidation when remote iqamah settings change (fingerprint)
 *   - Ramadan Hijri-year lookup across Gregorian Dec/Jan boundaries
 *   - Non-current-year & projected-schedule flags
 *
 * Kept free of optional chaining (?.) and nullish coalescing (??) for older
 * LG WebOS Smart TV and Android WebView compatibility.
 */
(function () {
    'use strict';

    var CACHE_PREFIX = 'masjid_prayer_times_year_';
    var CACHE_TS_PREFIX = 'masjid_prayer_times_year_ts_';
    var CACHE_FP_KEY = 'masjid_prayer_times_iqamah_fp';
    var CACHE_DURATION = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.cacheDurationPrayerYear)
        ? APP_CONFIG.cacheDurationPrayerYear
        : 24 * 60 * 60 * 1000;

    var IQAMAH_CACHE_KEY = 'masjid_iqamah_settings_cache';
    var IQAMAH_CACHE_TIME_KEY = 'masjid_iqamah_settings_cache_time';
    var IQAMAH_CACHE_DURATION = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.cacheDurationWeb)
        ? APP_CONFIG.cacheDurationWeb
        : 8 * 60 * 60 * 1000;

    var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    // Single source of truth for navigable year range offsets
    var MIN_YEAR_OFFSET = -1;
    var MAX_YEAR_OFFSET = 5;

    // In-memory state (bounded LRU to prevent heap growth on 24/7 displays)
    var MAX_MEMORY_YEARS = 4;
    var rawScheduleJSON = null;
    var iqamahSettings = null;
    var settingsFingerprint = '';
    var latestRuleDate = null;
    var loadPromise = null;
    var refreshAllPromise = null;
    var settingsLoadSeq = 0;
    var lastSettingsCheckMs = 0;
    var memoryYearCache = {};
    var memoryYearOrder = [];
    var FETCH_TIMEOUT_MS = 10000;

    function fetchWithTimeout(url, options, timeoutMs) {
        var ms = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : FETCH_TIMEOUT_MS;
        var opts = options ? Object.assign({}, options) : {};
        var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        if (controller) {
            opts.signal = controller.signal;
        }
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setTimeout(function () {
                if (settled) return;
                settled = true;
                if (controller) {
                    try { controller.abort(); } catch (e) { /* ignore */ }
                }
                reject(new Error('Fetch timeout after ' + ms + 'ms'));
            }, ms);

            fetch(url, opts).then(function (res) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(res);
            }, function (err) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(err);
            });
        });
    }

    function pad2(n) {
        var s = String(n);
        return s.length < 2 ? '0' + s : s;
    }

    function isLeapYear(y) {
        return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
    }

    function daysInGregorianMonth(year, month1) {
        return new Date(year, month1, 0).getDate();
    }

    function formatTime(h, m) {
        return pad2(((h % 24) + 24) % 24) + ':' + pad2(m);
    }

    function toISODate(year, month1, day) {
        return String(year) + '-' + pad2(month1) + '-' + pad2(day);
    }

    /**
     * Compute a compact deterministic fingerprint for iqamahSettings so remote
     * schedule updates automatically invalidate cached multi-year tables.
     */
    function computeSettingsFingerprint(settingsArray) {
        if (!Array.isArray(settingsArray) || settingsArray.length === 0) return 'empty';
        var str = JSON.stringify(settingsArray);
        var hash = 5381;
        for (var i = 0; i < str.length; i++) {
            hash = ((hash << 5) + hash) + str.charCodeAt(i);
            hash = hash & hash; // 32-bit int
        }
        return String(settingsArray.length) + ':' + String(hash >>> 0);
    }

    function getLatestRuleDate(settingsArray) {
        if (!Array.isArray(settingsArray) || settingsArray.length === 0) return null;
        var latest = null;
        for (var i = 0; i < settingsArray.length; i++) {
            var s = settingsArray[i];
            if (s && typeof s.startDate === 'string' && s.startDate) {
                if (!latest || s.startDate > latest) {
                    latest = s.startDate;
                }
            }
        }
        return latest;
    }

    /**
     * Per-date DST offset (in minutes: 0 or +60) using APP_CONFIG.masjidTimeZone.
     * Evaluated at noon to avoid early-morning transition edge cases.
     */
    function getDSTOffsetMinutes(date) {
        try {
            var tz = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.masjidTimeZone)
                ? APP_CONFIG.masjidTimeZone
                : 'Europe/Dublin';
            var checkDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);

            var getOffsetMins = function (d) {
                var parts = new Intl.DateTimeFormat('en-US', {
                    timeZone: tz,
                    timeZoneName: 'longOffset'
                }).formatToParts(d);
                var tzPart = null;
                for (var i = 0; i < parts.length; i++) {
                    if (parts[i].type === 'timeZoneName') {
                        tzPart = parts[i].value;
                        break;
                    }
                }
                if (!tzPart) return 0;
                var match = tzPart.match(/([+-])(\d{2}):(\d{2})/);
                if (!match) return 0;
                var sign = match[1] === '+' ? 1 : -1;
                return sign * (parseInt(match[2], 10) * 60 + parseInt(match[3], 10));
            };

            var janOffset = getOffsetMins(new Date(date.getFullYear(), 0, 1, 12, 0, 0));
            var julOffset = getOffsetMins(new Date(date.getFullYear(), 6, 1, 12, 0, 0));
            var stdOffset = Math.min(janOffset, julOffset);
            return getOffsetMins(checkDate) - stdOffset;
        } catch (e) {
            return 0;
        }
    }

    function getDSTShift(date) {
        return Math.round(getDSTOffsetMinutes(date) / 60);
    }

    function parseHHMMToMinutes(str) {
        if (!str || typeof str !== 'string') return null;
        var parts = str.split(':');
        if (parts.length < 2) return null;
        var h = parseInt(parts[0], 10);
        var m = parseInt(parts[1], 10);
        if (isNaN(h) || isNaN(m)) return null;
        return h * 60 + m;
    }

    function computeFastDurationMinutes(fajrStr, maghribStr) {
        var f = parseHHMMToMinutes(fajrStr);
        var m = parseHHMMToMinutes(maghribStr);
        if (f === null || m === null) return null;
        var diff = m - f;
        if (diff < 0) diff += 1440;
        return diff;
    }

    var NOTIFY_CACHE_KEY = 'masjid_notify_cache';
    var NOTIFY_CACHE_TIME_KEY = 'masjid_notify_cache_time';

    function getLastRefreshedMs() {
        try {
            var raw = parseInt(localStorage.getItem(IQAMAH_CACHE_TIME_KEY) || '0', 10);
            return isNaN(raw) || raw < 0 ? 0 : raw;
        } catch (e) {
            return 0;
        }
    }

    function fetchIqamahSettingsResult(force) {
        var primaryUrl = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.iqamahSettingsPath)
            ? APP_CONFIG.iqamahSettingsPath
            : '';
        var fallbackUrl = '../data/iqamah-settings.json';
        var nowMs = Date.now();
        var lastFetchTime = getLastRefreshedMs();
        var cachedStr = null;
        try { cachedStr = localStorage.getItem(IQAMAH_CACHE_KEY); } catch (e) { cachedStr = null; }
        var parsedCache = null;

        var ttl = getActiveSettingsTtl();

        if (cachedStr) {
            try {
                var tmp = JSON.parse(cachedStr);
                if (Array.isArray(tmp)) {
                    parsedCache = tmp;
                    if (!force && (nowMs - lastFetchTime < ttl)) {
                        return Promise.resolve({ data: parsedCache, ok: true, fromRemote: false });
                    }
                }
            } catch (e) { /* ignore malformed cache */ }
        }

        if (typeof APP_CONFIG !== 'undefined' && !APP_CONFIG.alternativeIqamahSettingsPath) {
            return fetchWithTimeout(fallbackUrl + '?_t=' + nowMs, { cache: 'no-store' })
                .then(function (res) {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then(function (data) {
                    if (!Array.isArray(data)) throw new Error('Invalid iqamah settings format');
                    return { data: data, ok: true, fromRemote: false };
                })
                .catch(function () { return { data: parsedCache || [], ok: false, fromRemote: false }; });
        }

        if (!primaryUrl) {
            return fetchWithTimeout(fallbackUrl + '?_t=' + nowMs, { cache: 'no-store' })
                .then(function (res) {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then(function (data) {
                    if (!Array.isArray(data)) throw new Error('Invalid iqamah settings format');
                    return { data: data, ok: true, fromRemote: false };
                })
                .catch(function () { return { data: parsedCache || [], ok: false, fromRemote: false }; });
        }

        return fetchWithTimeout(primaryUrl + '?_t=' + nowMs, { cache: 'no-store' })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                if (!Array.isArray(data)) throw new Error('Invalid iqamah settings format');
                try {
                    localStorage.setItem(IQAMAH_CACHE_KEY, JSON.stringify(data));
                    localStorage.setItem(IQAMAH_CACHE_TIME_KEY, String(nowMs));
                } catch (e) { /* ignore quota */ }
                return { data: data, ok: true, fromRemote: true };
            })
            .catch(function (err) {
                console.warn('Primary iqamah settings load failed:', err);
                if (parsedCache) return { data: parsedCache, ok: false, fromRemote: false };
                return fetchWithTimeout(fallbackUrl, { cache: 'no-store' })
                    .then(function (res) {
                        if (!res.ok) throw new Error('HTTP ' + res.status);
                        return res.json();
                    })
                    .then(function (localData) {
                        return { data: Array.isArray(localData) ? localData : [], ok: false, fromRemote: false };
                    })
                    .catch(function () { return { data: [], ok: false, fromRemote: false }; });
            });
    }

    function fetchIqamahSettings(force) {
        return fetchIqamahSettingsResult(Boolean(force)).then(function (res) {
            return res.data;
        });
    }

    function refreshNotifications() {
        var primaryUrl = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.notificationPath)
            ? APP_CONFIG.notificationPath
            : '';
        var hasAlt = (typeof APP_CONFIG !== 'undefined') ? Boolean(APP_CONFIG.alternativeNotificationsPath) : false;
        var nowMs = Date.now();

        if (!hasAlt || !primaryUrl) {
            return fetchWithTimeout('../data/notifications.json?_t=' + nowMs, { cache: 'no-store' })
                .then(function (res) {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then(function (data) {
                    if (!Array.isArray(data)) throw new Error('Invalid notifications format');
                    return { ok: true, data: data, fromRemote: false };
                })
                .catch(function () {
                    return { ok: false, data: null, fromRemote: false };
                });
        }

        return fetchWithTimeout(primaryUrl + '?_t=' + nowMs, { cache: 'no-store' })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                if (!Array.isArray(data)) throw new Error('Invalid notifications format');
                try {
                    localStorage.setItem(NOTIFY_CACHE_KEY, JSON.stringify(data));
                    localStorage.setItem(NOTIFY_CACHE_TIME_KEY, String(nowMs));
                } catch (e) { /* ignore quota */ }
                return { ok: true, data: data, fromRemote: true };
            })
            .catch(function (err) {
                console.warn('Manual notifications refresh failed:', err);
                return { ok: false, data: null, fromRemote: false };
            });
    }

    function getActiveIqamahSettings(settingsArray, year, month1, day) {
        if (!Array.isArray(settingsArray) || settingsArray.length === 0) return null;
        var localISODate = toISODate(year, month1, day);
        var sorted = settingsArray.slice().sort(function (a, b) {
            return String(b.startDate || '').localeCompare(String(a.startDate || ''));
        });
        for (var i = 0; i < sorted.length; i++) {
            if (sorted[i] && sorted[i].startDate <= localISODate) {
                return sorted[i];
            }
        }
        return sorted[sorted.length - 1];
    }

    function sanitizeHHMM(val, fallback) {
        if (typeof val !== 'string') return fallback;
        var m = val.trim().match(/^(\d{1,2}):(\d{2})/);
        if (!m) return fallback;
        var hh = parseInt(m[1], 10);
        var mm = parseInt(m[2], 10);
        if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
        return pad2(hh) + ':' + pad2(mm);
    }

    function applyIqamahRule(baseTimeStr, rule, context) {
        if (!rule) return baseTimeStr;
        if (rule.type === 'fixed') {
            return sanitizeHHMM(String(rule.value || ''), baseTimeStr);
        } else if (rule.type === 'offset') {
            var parts = baseTimeStr.split(':');
            var d = new Date(2000, 0, 1, parseInt(parts[0], 10), parseInt(parts[1], 10), 0);
            d.setMinutes(d.getMinutes() + (parseInt(rule.value, 10) || 0));
            return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
        } else if (rule.type === 'maghrib') {
            if (context && context.maghrib_iqamah) {
                var mParts = context.maghrib_iqamah.split(':');
                var md = new Date(2000, 0, 1, parseInt(mParts[0], 10), parseInt(mParts[1], 10), 0);
                var offset = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.ishaIqamahOffsetFromMaghrib !== undefined)
                    ? APP_CONFIG.ishaIqamahOffsetFromMaghrib
                    : 10;
                md.setMinutes(md.getMinutes() + offset);
                return pad2(md.getHours()) + ':' + pad2(md.getMinutes());
            }
            return baseTimeStr;
        }
        return baseTimeStr;
    }

    function clearCache() {
        memoryYearCache = {};
        memoryYearOrder = [];
        try {
            var keysToRemove = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && (k.indexOf(CACHE_PREFIX) === 0 || k.indexOf(CACHE_TS_PREFIX) === 0 || k === CACHE_FP_KEY)) {
                    keysToRemove.push(k);
                }
            }
            for (var j = 0; j < keysToRemove.length; j++) {
                localStorage.removeItem(keysToRemove[j]);
            }
        } catch (e) { /* ignore */ }
    }

    function shouldPersistYear(year) {
        var now = new Date();
        var todayYear = now.getFullYear();
        if (year === todayYear) return true;
        // Also persist next year during Nov/Dec for instant year-rollover cold boot
        if (year === todayYear + 1 && now.getMonth() >= 10) return true;
        return false;
    }

    function pruneOldCachedYears() {
        var now = new Date();
        var todayYear = now.getFullYear();
        var maxKeep = (now.getMonth() >= 10) ? todayYear + 1 : todayYear;
        try {
            var keysToRemove = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k) continue;
                if (k.indexOf(CACHE_TS_PREFIX) === 0) {
                    var yTs = parseInt(k.substring(CACHE_TS_PREFIX.length), 10);
                    if (!isNaN(yTs) && (yTs < todayYear || yTs > maxKeep)) {
                        keysToRemove.push(k);
                    }
                } else if (k.indexOf(CACHE_PREFIX) === 0 && k.indexOf(CACHE_TS_PREFIX) !== 0) {
                    var y = parseInt(k.substring(CACHE_PREFIX.length), 10);
                    if (!isNaN(y) && (y < todayYear || y > maxKeep)) {
                        keysToRemove.push(k);
                    }
                }
            }
            for (var j = 0; j < keysToRemove.length; j++) {
                localStorage.removeItem(keysToRemove[j]);
            }
        } catch (e) { /* ignore */ }
    }

    function readYearFromStorage(year) {
        try {
            var savedFp = localStorage.getItem(CACHE_FP_KEY);
            if (savedFp !== settingsFingerprint) return null;
            var ts = localStorage.getItem(CACHE_TS_PREFIX + year);
            if (!ts) return null;
            if ((Date.now() - parseInt(ts, 10)) >= CACHE_DURATION) return null;
            var raw = localStorage.getItem(CACHE_PREFIX + year);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].year === year && parsed[0].dstDelta !== undefined && parsed[0].iqamah_types) {
                return parsed;
            }
        } catch (e) { /* ignore */ }
        return null;
    }

    function writeYearToStorage(year, data) {
        try {
            pruneOldCachedYears();
            localStorage.setItem(CACHE_FP_KEY, settingsFingerprint);
            localStorage.setItem(CACHE_PREFIX + year, JSON.stringify(data));
            localStorage.setItem(CACHE_TS_PREFIX + year, String(Date.now()));
        } catch (e) { /* ignore quota */ }
    }

    function generateYearSchedule(year) {
        if (!rawScheduleJSON) return [];
        var key = isLeapYear(year) ? 'leap' : 'standard';
        var yearSchedule = rawScheduleJSON[key];
        if (!yearSchedule) return [];

        var result = [];
        var prevDate = new Date(year - 1, 11, 31, 12, 0, 0);
        var prevDstMins = getDSTOffsetMinutes(prevDate);
        var jumuahDefaultDST = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.jumuahFallbackDST)
            ? APP_CONFIG.jumuahFallbackDST
            : [{ time: '13:15', label: '' }, { time: '14:15', label: '' }];
        var jumuahDefaultStd = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.jumuahFallbackStandard)
            ? APP_CONFIG.jumuahFallbackStandard
            : [{ time: '12:15', label: '' }, { time: '13:15', label: '' }];

        for (var m = 1; m <= 12; m++) {
            var monthData = yearSchedule[String(m)];
            if (!monthData) continue;
            var daysInMonth = daysInGregorianMonth(year, m);

            for (var d = 1; d <= daysInMonth; d++) {
                var dayArr = monthData[String(d)];
                if (!dayArr && m === 2 && d === 29) {
                    dayArr = monthData['28'];
                }
                if (!dayArr) continue;

                var dateObj = new Date(year, m - 1, d, 12, 0, 0);
                var dstOffsetMins = getDSTOffsetMinutes(dateObj);
                var dstDelta = dstOffsetMins - prevDstMins;
                prevDstMins = dstOffsetMins;

                var dstHours = Math.round(dstOffsetMins / 60);
                var isDst = dstOffsetMins > 0;
                var dow = dateObj.getDay();

                var activeSettings = getActiveIqamahSettings(iqamahSettings, year, m, d) || {};

                var fBase = formatTime(dayArr[0][0] + dstHours, dayArr[0][1]);
                var sBase = formatTime(dayArr[1][0] + dstHours, dayArr[1][1]);
                var zBase = formatTime(dayArr[2][0] + dstHours, dayArr[2][1]);
                var aBase = formatTime(dayArr[3][0] + dstHours, dayArr[3][1]);
                var mBase = formatTime(dayArr[4][0] + dstHours, dayArr[4][1]);
                var iBase = formatTime(dayArr[5][0] + dstHours, dayArr[5][1]);

                var jumuahFallback = isDst ? jumuahDefaultDST : jumuahDefaultStd;
                var jTimes = Array.isArray(activeSettings.jumuah) ? activeSettings.jumuah : jumuahFallback;

                var hijriOffset = (typeof activeSettings.hijriOffset === 'number') ? activeSettings.hijriOffset : 0;
                var hParts = (typeof window.getHijriParts === 'function')
                    ? window.getHijriParts(dateObj, hijriOffset)
                    : null;
                var hijriStr = hParts
                    ? hParts.formatted
                    : (typeof window.getHijriDateFallback === 'function' ? window.getHijriDateFallback(dateObj, hijriOffset) : '-');

                var localISODate = toISODate(year, m, d);
                var scheduleChange = null;
                if (Array.isArray(iqamahSettings)) {
                    for (var sIdx = 0; sIdx < iqamahSettings.length; sIdx++) {
                        if (iqamahSettings[sIdx] && iqamahSettings[sIdx].startDate === localISODate) {
                            scheduleChange = iqamahSettings[sIdx];
                            break;
                        }
                    }
                }
                var description = (scheduleChange && scheduleChange.description) ? scheduleChange.description : null;
                var mJamah = applyIqamahRule(mBase, activeSettings.maghrib);
                var isProjected = Boolean(latestRuleDate && localISODate > latestRuleDate);

                result.push({
                    year: year,
                    month: m,
                    day: d,
                    weekdayIdx: dow,
                    weekday: DAY_NAMES[dow],
                    dateStr: localISODate,
                    description: description,
                    hijri: hijriStr,
                    hd: hParts ? hParts.hd : null,
                    hm: hParts ? hParts.hm : null,
                    hy: hParts ? hParts.hy : null,
                    hijriOffset: hijriOffset,
                    dstOffsetMins: dstOffsetMins,
                    dstDelta: dstDelta,
                    isProjected: isProjected,
                    fajr: fBase,
                    fajr_iqamah: applyIqamahRule(fBase, activeSettings.fajr),
                    sunrise: sBase,
                    dhuhr: zBase,
                    dhuhr_iqamah: applyIqamahRule(zBase, activeSettings.zuhr),
                    asr: aBase,
                    asr_iqamah: applyIqamahRule(aBase, activeSettings.asr),
                    maghrib: mBase,
                    maghrib_iqamah: mJamah,
                    isha: iBase,
                    isha_iqamah: applyIqamahRule(iBase, activeSettings.isha, { maghrib_iqamah: mJamah }),
                    iqamah_types: {
                        fajr: (activeSettings.fajr && activeSettings.fajr.type) ? activeSettings.fajr.type : 'offset',
                        zuhr: (activeSettings.zuhr && activeSettings.zuhr.type) ? activeSettings.zuhr.type : 'offset',
                        asr: (activeSettings.asr && activeSettings.asr.type) ? activeSettings.asr.type : 'offset',
                        maghrib: (activeSettings.maghrib && activeSettings.maghrib.type) ? activeSettings.maghrib.type : 'offset',
                        isha: (activeSettings.isha && activeSettings.isha.type) ? activeSettings.isha.type : 'offset'
                    },
                    jumuah: jTimes
                });
            }
        }
        return result;
    }

    function putMemoryYearCache(year, data) {
        if (!memoryYearCache[year]) {
            memoryYearOrder.push(year);
            while (memoryYearOrder.length > MAX_MEMORY_YEARS) {
                var evicted = memoryYearOrder.shift();
                delete memoryYearCache[evicted];
            }
        } else {
            var idx = memoryYearOrder.indexOf(year);
            if (idx !== -1) {
                memoryYearOrder.splice(idx, 1);
                memoryYearOrder.push(year);
            }
        }
        memoryYearCache[year] = data;
    }

    function getActiveSettingsTtl() {
        return (window.isTV && typeof APP_CONFIG !== 'undefined' && APP_CONFIG.cacheDurationTV)
            ? APP_CONFIG.cacheDurationTV
            : IQAMAH_CACHE_DURATION;
    }

    function applyLoadedSettings(newSettings) {
        iqamahSettings = Array.isArray(newSettings) ? newSettings : [];
        var newFp = computeSettingsFingerprint(iqamahSettings);
        var oldFp = settingsFingerprint;
        if (!oldFp) {
            try { oldFp = localStorage.getItem(CACHE_FP_KEY) || ''; } catch (e) { /* ignore */ }
        }
        if (oldFp && oldFp !== newFp) {
            clearCache();
        }
        settingsFingerprint = newFp;
        latestRuleDate = getLatestRuleDate(iqamahSettings);
        lastSettingsCheckMs = Date.now();
    }

    function ensureLoaded(forceSettingsRefresh) {
        // Initial cold load: fetch both iqamah settings and static prayers-schedule.json
        if (!rawScheduleJSON) {
            if (loadPromise) return loadPromise;
            var initSeq = settingsLoadSeq;

            loadPromise = Promise.all([
                fetchIqamahSettings().catch(function (err) {
                    console.warn('PrayerScheduleService: fetchIqamahSettings failed', err);
                    return [];
                }),
                fetchWithTimeout('../data/prayers-schedule.json', { cache: 'no-store' })
                    .then(function (r) {
                        if (!r.ok) throw new Error('HTTP ' + r.status);
                        return r.json();
                    })
            ]).then(function (results) {
                rawScheduleJSON = results[1];
                // Do not clobber newer settings if forceRefreshAll() completed in the meantime
                if (initSeq === settingsLoadSeq) {
                    applyLoadedSettings(results[0]);
                }
                loadPromise = null;
                return true;
            }).catch(function (err) {
                loadPromise = null;
                throw err;
            });

            return loadPromise;
        }

        // Subsequent checks on long-running 24/7 displays: re-check iqamah settings when TTL expires or forced
        var nowMs = Date.now();
        if (!forceSettingsRefresh && (nowMs - lastSettingsCheckMs < getActiveSettingsTtl())) {
            return Promise.resolve(true);
        }
        if (loadPromise) return loadPromise;
        var checkSeq = settingsLoadSeq;

        loadPromise = fetchIqamahSettings(Boolean(forceSettingsRefresh))
            .then(function (freshSettings) {
                if (checkSeq === settingsLoadSeq) {
                    applyLoadedSettings(freshSettings);
                }
                loadPromise = null;
                return true;
            })
            .catch(function (err) {
                console.warn('PrayerScheduleService: periodic iqamah refresh failed', err);
                if (checkSeq === settingsLoadSeq) {
                    lastSettingsCheckMs = Date.now();
                }
                loadPromise = null;
                return true;
            });

        return loadPromise;
    }

    /**
     * Manual force-refresh of both iqamah-settings.json and notifications.json.
     * Bypasses TTLs, clears derived year caches only on success, and leaves
     * existing cached data intact if the network request fails.
     */
    function forceRefreshAll() {
        if (refreshAllPromise) return refreshAllPromise;
        var mySeq = ++settingsLoadSeq;

        var iqamahPromise = fetchIqamahSettingsResult(true).then(function (res) {
            if (res.ok && Array.isArray(res.data) && mySeq === settingsLoadSeq) {
                clearCache();
                applyLoadedSettings(res.data);
            }
            return res;
        }).catch(function () {
            return { data: iqamahSettings || [], ok: false, fromRemote: false };
        });

        // Ensure static base schedule JSON is also loaded if missing
        var basePromise = rawScheduleJSON
            ? Promise.resolve(true)
            : fetchWithTimeout('../data/prayers-schedule.json', { cache: 'no-store' })
                .then(function (r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.json();
                })
                .then(function (json) {
                    rawScheduleJSON = json;
                    return true;
                })
                .catch(function () { return false; });

        var notifyPromise = refreshNotifications();

        refreshAllPromise = Promise.all([iqamahPromise, notifyPromise, basePromise]).then(function (results) {
            refreshAllPromise = null;
            var iqRes = results[0];
            var notifyRes = results[1];
            return {
                iqamahOk: Boolean(iqRes && iqRes.ok),
                notifyOk: Boolean(notifyRes && notifyRes.ok),
                notifyData: (notifyRes && Array.isArray(notifyRes.data)) ? notifyRes.data : null,
                updatedAtMs: getLastRefreshedMs()
            };
        }, function (err) {
            refreshAllPromise = null;
            throw err;
        });

        return refreshAllPromise;
    }

    function getYearSchedule(year) {
        var y = parseInt(year, 10);
        if (isNaN(y) || y < 1970 || y > 2200) return [];
        if (memoryYearCache[y]) {
            putMemoryYearCache(y, memoryYearCache[y]);
            return memoryYearCache[y];
        }
        var cached = readYearFromStorage(y);
        if (cached) {
            putMemoryYearCache(y, cached);
            return cached;
        }
        var generated = generateYearSchedule(y);
        if (generated.length > 0) {
            putMemoryYearCache(y, generated);
            // Only persist current year (and next year in Nov/Dec) to keep localStorage lean
            if (shouldPersistYear(y)) {
                writeYearToStorage(y, generated);
            }
        }
        return generated;
    }

    function getDaySchedule(dateObj) {
        var dt = dateObj instanceof Date ? dateObj : new Date(dateObj);
        if (isNaN(dt.getTime())) return null;
        var y = dt.getFullYear();
        var m = dt.getMonth() + 1;
        var d = dt.getDate();
        var iso = toISODate(y, m, d);
        var yearRows = getYearSchedule(y);
        for (var i = 0; i < yearRows.length; i++) {
            if (yearRows[i].dateStr === iso) {
                var row = yearRows[i];
                return Object.assign({}, row, {
                    isFutureYear: y > new Date().getFullYear(),
                    latestRuleDate: latestRuleDate
                });
            }
        }
        return null;
    }

    function getMonthSchedule(year, month1) {
        var y = parseInt(year, 10);
        var m = parseInt(month1, 10);
        var todayYear = new Date().getFullYear();
        var yearRows = getYearSchedule(y);
        var rows = [];
        var dstChanges = [];
        var hasProjected = false;
        var hijriOffset = 0;

        for (var i = 0; i < yearRows.length; i++) {
            var r = yearRows[i];
            if (r.month === m) {
                rows.push(r);
                hijriOffset = r.hijriOffset;
                if (r.dstDelta !== 0) {
                    dstChanges.push({
                        dateStr: r.dateStr,
                        day: r.day,
                        month: r.month,
                        year: r.year,
                        delta: r.dstDelta
                    });
                }
                if (r.isProjected) {
                    hasProjected = true;
                }
            }
        }

        var hijriSpan = (typeof window.getHijriSpan === 'function')
            ? window.getHijriSpan(rows)
            : null;

        return {
            year: y,
            month: m,
            daysInMonth: daysInGregorianMonth(y, m),
            isLeap: isLeapYear(y),
            rows: rows,
            hijriSpan: hijriSpan,
            dstChanges: dstChanges,
            isNonCurrentYear: y !== todayYear,
            isProjected: hasProjected,
            latestRuleDate: latestRuleDate,
            hijriOffset: hijriOffset
        };
    }

    function getCurrentHijriOffset() {
        var now = new Date();
        var active = getActiveIqamahSettings(iqamahSettings, now.getFullYear(), now.getMonth() + 1, now.getDate());
        return (active && typeof active.hijriOffset === 'number') ? active.hijriOffset : 0;
    }

    /**
     * Determine the default Hijri Ramadan year:
     * If Ramadan of the current Hijri year has already ended, return upcoming Ramadan (currentHY + 1).
     */
    function getDefaultRamadanHijriYear() {
        var offset = getCurrentHijriOffset();
        var nowParts = (typeof window.getHijriParts === 'function')
            ? window.getHijriParts(new Date(), offset)
            : null;
        if (!nowParts) {
            return 1448;
        }
        // Months 1..9: current year's Ramadan is upcoming or active.
        // Months 10..12: current year's Ramadan has ended -> show upcoming Ramadan!
        if (nowParts.hm >= 10) {
            return nowParts.hy + 1;
        }
        return nowParts.hy;
    }

    function getAvailableGregorianYears() {
        var todayYear = new Date().getFullYear();
        var years = [];
        for (var y = todayYear + MIN_YEAR_OFFSET; y <= todayYear + MAX_YEAR_OFFSET; y++) {
            years.push(y);
        }
        return years;
    }

    function getAvailableHijriYears() {
        var offset = getCurrentHijriOffset();
        var nowParts = (typeof window.getHijriParts === 'function')
            ? window.getHijriParts(new Date(), offset)
            : { hy: 1448 };
        var baseHY = nowParts.hy;
        var years = [];
        for (var hy = baseHY + MIN_YEAR_OFFSET; hy <= baseHY + MAX_YEAR_OFFSET; hy++) {
            years.push(hy);
        }
        return years;
    }

    /**
     * Build a full Ramadan schedule for any Hijri year (handles Dec/Jan crossings cleanly).
     */
    function getRamadanSchedule(hijriYear) {
        var targetHY = parseInt(hijriYear, 10);
        var todayYear = new Date().getFullYear();
        var hijriOffset = getCurrentHijriOffset();
        var range = (typeof window.findRamadanDateRange === 'function')
            ? window.findRamadanDateRange(targetHY, hijriOffset)
            : null;

        if (!range) {
            return {
                hijriYear: targetHY,
                gregStartYear: todayYear,
                gregEndYear: todayYear,
                length: 0,
                is29DayMonth: false,
                nextDayIsEid: false,
                rows: [],
                dstChanges: [],
                isNonCurrentYear: false,
                isProjected: false,
                latestRuleDate: latestRuleDate,
                hijriOffset: hijriOffset
            };
        }

        // Load every Gregorian year touched by this Ramadan (including +1 day in case
        // a 29-day Ramadan needs an optional Day 30 that crosses Dec 31 -> Jan 1)
        var yearRowsMap = {};
        var endPlusOne = new Date(range.endDate.getFullYear(), range.endDate.getMonth(), range.endDate.getDate() + 1, 12, 0, 0);
        var maxGregYear = Math.max(range.gregEndYear, endPlusOne.getFullYear());
        for (var gy = range.gregStartYear; gy <= maxGregYear; gy++) {
            var yArr = getYearSchedule(gy);
            for (var i = 0; i < yArr.length; i++) {
                yearRowsMap[yArr[i].dateStr] = yArr[i];
            }
        }

        var rows = [];
        var dstChanges = [];
        var hasProjected = false;
        var cursor = new Date(range.startDate.getFullYear(), range.startDate.getMonth(), range.startDate.getDate(), 12, 0, 0);
        var endMs = new Date(range.endDate.getFullYear(), range.endDate.getMonth(), range.endDate.getDate(), 12, 0, 0).getTime();
        var ramadanDay = 1;

        var pushRamadanRow = function (baseRow, dayNum, isOptional30) {
            var fastMins = computeFastDurationMinutes(baseRow.fajr, baseRow.maghrib);
            var cloned = {
                year: baseRow.year,
                month: baseRow.month,
                day: baseRow.day,
                weekdayIdx: baseRow.weekdayIdx,
                weekday: baseRow.weekday,
                dateStr: baseRow.dateStr,
                description: baseRow.description,
                hijri: baseRow.hijri,
                hd: dayNum,
                hm: 9,
                hy: targetHY,
                hijriOffset: baseRow.hijriOffset,
                dstOffsetMins: baseRow.dstOffsetMins,
                dstDelta: baseRow.dstDelta,
                isProjected: baseRow.isProjected,
                fajr: baseRow.fajr,
                fajr_iqamah: baseRow.fajr_iqamah,
                sunrise: baseRow.sunrise,
                dhuhr: baseRow.dhuhr,
                dhuhr_iqamah: baseRow.dhuhr_iqamah,
                asr: baseRow.asr,
                asr_iqamah: baseRow.asr_iqamah,
                maghrib: baseRow.maghrib,
                maghrib_iqamah: baseRow.maghrib_iqamah,
                isha: baseRow.isha,
                isha_iqamah: baseRow.isha_iqamah,
                jumuah: baseRow.jumuah,
                ramadanDay: dayNum,
                fastMinutes: fastMins,
                isLast10: dayNum >= 21,
                isOptionalDay30: Boolean(isOptional30)
            };
            rows.push(cloned);
            if (cloned.dstDelta !== 0) {
                dstChanges.push({
                    dateStr: cloned.dateStr,
                    day: cloned.day,
                    month: cloned.month,
                    year: cloned.year,
                    delta: cloned.dstDelta
                });
            }
            if (cloned.isProjected) {
                hasProjected = true;
            }
        };

        while (cursor.getTime() <= endMs) {
            var iso = toISODate(cursor.getFullYear(), cursor.getMonth() + 1, cursor.getDate());
            var baseRow = yearRowsMap[iso];
            if (baseRow) {
                pushRamadanRow(baseRow, ramadanDay, false);
            }
            ramadanDay++;
            cursor.setDate(cursor.getDate() + 1);
        }

        var expectedLength = rows.length;
        var is29DayMonth = (expectedLength === 29);

        // Always show Day 30 in the Imsakia (marked optional if Umm al-Qura expects 29 days)
        if (is29DayMonth) {
            var day30Iso = toISODate(endPlusOne.getFullYear(), endPlusOne.getMonth() + 1, endPlusOne.getDate());
            var day30Base = yearRowsMap[day30Iso];
            if (day30Base) {
                pushRamadanRow(day30Base, 30, true);
            }
        }

        var effectiveEndYear = rows.length > 0 ? rows[rows.length - 1].year : range.gregEndYear;
        var isNonCurrentYear = (range.gregStartYear !== todayYear || effectiveEndYear !== todayYear);

        return {
            hijriYear: targetHY,
            gregStartYear: range.gregStartYear,
            gregEndYear: range.gregEndYear,
            expectedLength: expectedLength,
            length: rows.length,
            is29DayMonth: is29DayMonth,
            nextDayIsEid: range.nextDayIsEid,
            rows: rows,
            dstChanges: dstChanges,
            isNonCurrentYear: isNonCurrentYear,
            isProjected: hasProjected,
            latestRuleDate: latestRuleDate,
            hijriOffset: hijriOffset
        };
    }

    window.PrayerScheduleService = {
        MIN_YEAR_OFFSET: MIN_YEAR_OFFSET,
        MAX_YEAR_OFFSET: MAX_YEAR_OFFSET,
        isLeapYear: isLeapYear,
        daysInGregorianMonth: daysInGregorianMonth,
        getDSTOffsetMinutes: getDSTOffsetMinutes,
        getDSTShift: getDSTShift,
        computeFastDurationMinutes: computeFastDurationMinutes,
        ensureLoaded: ensureLoaded,
        getYearSchedule: getYearSchedule,
        getDaySchedule: getDaySchedule,
        getMonthSchedule: getMonthSchedule,
        getRamadanSchedule: getRamadanSchedule,
        getDefaultRamadanHijriYear: getDefaultRamadanHijriYear,
        getAvailableGregorianYears: getAvailableGregorianYears,
        getAvailableHijriYears: getAvailableHijriYears,
        getLatestRuleDate: function () { return latestRuleDate; },
        getCurrentHijriOffset: getCurrentHijriOffset,
        getLastRefreshedMs: getLastRefreshedMs,
        forceRefreshAll: forceRefreshAll,
        refreshNotifications: refreshNotifications,
        clearCache: clearCache
    };
})();
