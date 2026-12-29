/**
 * MP3Quran & Radio Data Service (DOM-free shared core)
 *
 * Fetches, normalizes, and caches the full mp3quran.net v3 reciters catalog
 * (both English & Arabic), joins with offline assets/data/quran-chapters.json,
 * and manages Favorites & Resume state in localStorage.
 *
 * Strict ES5/WebOS compatible (no ?., ??, or Promise.prototype.finally).
 */
(function () {
    'use strict';

    var API_BASE = 'https://www.mp3quran.net/api/v3/reciters?language=';
    var CATALOG_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
    var FETCH_TIMEOUT_MS = 10000;

    var KEY_CAT_EN = 'masjid_mp3quran_catalog_en';
    var KEY_CAT_EN_TS = 'masjid_mp3quran_catalog_en_ts';
    var KEY_CAT_AR = 'masjid_mp3quran_catalog_ar';
    var KEY_CAT_AR_TS = 'masjid_mp3quran_catalog_ar_ts';

    var KEY_FAV_STATIONS = 'masjid_radio_fav_stations';
    var KEY_FAV_RECITERS = 'masjid_mp3quran_fav_reciters';
    var KEY_FAV_SURAHS = 'masjid_mp3quran_fav_surahs';
    var KEY_RESUME = 'masjid_mp3quran_resume';

    // Verified popular moshaf IDs from mp3quran.net (priority order for quick-pick shelf)
    var POPULAR_MOSHAF_IDS = [
        123, // Mishary Rashid Alafasy
        53,  // AbdulBaset AbdulSamad (Murattal)
        118, // Mahmoud Khalil Al-Husary (Murattal)
        112, // Mohamed Siddiq Al-Minshawi (Murattal)
        54,  // Abdur-Rahman as-Sudais
        102, // Maher Al Mueaqly
        5,   // Ahmad Al-Ajmy
        30,  // Saad Al-Ghamdi
        74,  // Ali Alhuthaifi
        4,   // Abu Bakr al-Shatri
        31,  // Saud ash-Shuraim
        89,  // Hani ar-Rifai
        125, // Mustafa Ismail
        106, // Mohamed al-Tablawi
        51,  // AbdulBaset (Mujawwad)
        332  // Al-Husary (Muallim)
    ];

    // Short display names for popular reciters (keyed by moshaf ID)
    var POPULAR_SHORT_NAMES = {
        123: { en: 'Alafasy', ar: 'العفاسي' },
        53:  { en: 'AbdulBaset', ar: 'عبدالباسط' },
        118: { en: 'Al-Husary', ar: 'الحصري' },
        112: { en: 'Al-Minshawi', ar: 'المنشاوي' },
        54:  { en: 'As-Sudais', ar: 'السديس' },
        102: { en: 'Al-Muaiqly', ar: 'المعيقلي' },
        5:   { en: 'Al-Ajmy', ar: 'العجمي' },
        30:  { en: 'Al-Ghamdi', ar: 'الغامدي' },
        74:  { en: 'Al-Huthaifi', ar: 'الحذيفي' },
        4:   { en: 'Al-Shatri', ar: 'الشاطري' },
        31:  { en: 'Ash-Shuraim', ar: 'الشريم' },
        89:  { en: 'Ar-Rifai', ar: 'الرفاعي' },
        125: { en: 'M. Ismail', ar: 'مصطفى إسماعيل' },
        106: { en: 'Al-Tablawi', ar: 'الطبلاوي' },
        51:  { en: 'AbdulBaset (Muj.)', ar: 'عبدالباسط (مجود)' },
        332: { en: 'Al-Husary (Muallim)', ar: 'الحصري (معلم)' }
    };

    function getShortReciterName(fullName, moshafId, lang) {
        var langKey = (lang === 'ar') ? 'ar' : 'en';
        if (moshafId && Object.prototype.hasOwnProperty.call(POPULAR_SHORT_NAMES, moshafId)) {
            return POPULAR_SHORT_NAMES[moshafId][langKey];
        }
        var clean = String(fullName || '').trim();
        if (!clean) return '';
        var parts = clean.split(/\s+/);
        if (parts.length <= 2) return clean;
        // Return first + last token for concise pill display
        return parts[0] + ' ' + parts[parts.length - 1];
    }

    var memoryCatalogs = { en: null, ar: null };
    var inFlightCatalogs = { en: null, ar: null };
    var chaptersCache = null;
    var chaptersPromise = null;

    function pad3(n) {
        var s = String(parseInt(n, 10) || 0);
        if (s.length === 1) return '00' + s;
        if (s.length === 2) return '0' + s;
        return s;
    }

    function normalizeHttpsServer(raw) {
        if (!raw || typeof raw !== 'string') return '';
        var url = raw.trim();
        if (url.indexOf('http://') === 0) {
            url = 'https://' + url.substring(7);
        }
        if (url.indexOf('https://') !== 0) {
            return '';
        }
        if (/[\u0000-\u001F\s]/.test(url)) return '';
        try {
            if (typeof URL !== 'undefined') {
                var parsed = new URL(url);
                if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
                    return '';
                }
                url = parsed.origin + parsed.pathname;
            }
        } catch (e) {
            return '';
        }
        if (url.charAt(url.length - 1) !== '/') {
            url += '/';
        }
        return url;
    }

    function buildSurahUrl(server, surahId) {
        var clean = normalizeHttpsServer(server);
        var id = parseInt(surahId, 10);
        if (!clean || isNaN(id) || id < 1 || id > 114) return '';
        return clean + pad3(id) + '.mp3';
    }

    function parseSurahList(listCsv) {
        if (!listCsv || typeof listCsv !== 'string') return [];
        var parts = listCsv.split(',');
        var seen = Object.create(null);
        var out = [];
        for (var i = 0; i < parts.length; i++) {
            var n = parseInt(parts[i].trim(), 10);
            if (!isNaN(n) && n >= 1 && n <= 114 && !seen[n]) {
                seen[n] = true;
                out.push(n);
            }
        }
        out.sort(function (a, b) { return a - b; });
        return out;
    }

    /**
     * Normalize Arabic (strip tashkeel, tatweel, unify alef/ta-marbuta/ya)
     * and Latin text for forgiving instant search.
     */
    function normalizeSearchText(str) {
        if (!str) return '';
        return String(str)
            .toLowerCase()
            .replace(/[\u064B-\u065F\u0670\u0640\u00AD]/g, '')
            .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
            .replace(/\u0629/g, '\u0647')
            .replace(/\u0649/g, '\u064A')
            .replace(/['`\-\u2019]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function fetchWithTimeout(url, options, timeoutMs) {
        var ms = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : FETCH_TIMEOUT_MS;
        var opts = {};
        if (options && typeof options === 'object') {
            for (var k in options) {
                if (Object.prototype.hasOwnProperty.call(options, k)) {
                    opts[k] = options[k];
                }
            }
        }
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

    function normalizeRecitersPayload(rawRoot) {
        if (!rawRoot || !Array.isArray(rawRoot.reciters)) return [];
        var out = [];
        for (var i = 0; i < rawRoot.reciters.length; i++) {
            var r = rawRoot.reciters[i];
            if (!r || !r.id || !r.name || !Array.isArray(r.moshaf) || r.moshaf.length === 0) continue;
            var cleanMoshafs = [];
            for (var j = 0; j < r.moshaf.length; j++) {
                var m = r.moshaf[j];
                if (!m || !m.id || !m.server || !m.surah_list) continue;
                var srv = normalizeHttpsServer(m.server);
                if (!srv) continue;
                var total = parseInt(m.surah_total, 10);
                if (isNaN(total) || total <= 0) {
                    total = parseSurahList(m.surah_list).length;
                }
                if (total <= 0) continue;
                cleanMoshafs.push({
                    id: parseInt(m.id, 10),
                    n: String(m.name || '').replace(/\u00AD/g, '').trim(),
                    s: srv,
                    t: total,
                    sl: String(m.surah_list || '')
                });
            }
            if (cleanMoshafs.length === 0) continue;
            // Sort reciter's moshafs so complete 114-surah moshafs come first
            cleanMoshafs.sort(function (a, b) { return b.t - a.t; });
            out.push({
                id: parseInt(r.id, 10),
                n: String(r.name).replace(/\u00AD/g, '').trim(),
                l: String(r.letter || '').trim(),
                m: cleanMoshafs
            });
        }
        return out;
    }

    function expandReciter(c) {
        var moshafs = [];
        var maxSurahs = 0;
        for (var j = 0; j < c.m.length; j++) {
            var cm = c.m[j];
            if (cm.t > maxSurahs) maxSurahs = cm.t;
            moshafs.push({
                id: cm.id,
                name: cm.n,
                server: cm.s,
                surahTotal: cm.t,
                surahList: cm.sl
            });
        }
        return {
            id: c.id,
            name: c.n,
            letter: c.l || '',
            maxSurahs: maxSurahs,
            moshafs: moshafs,
            searchKey: normalizeSearchText(c.n)
        };
    }

    function expandCatalog(compactArr) {
        if (!Array.isArray(compactArr)) return [];
        var list = [];
        for (var i = 0; i < compactArr.length; i++) {
            var c = compactArr[i];
            if (c && c.id && c.n && Array.isArray(c.m) && c.m.length > 0) {
                list.push(expandReciter(c));
            }
        }
        return list;
    }

    function readCachedCatalog(langKey) {
        var dataKey = (langKey === 'ar') ? KEY_CAT_AR : KEY_CAT_EN;
        var tsKey = (langKey === 'ar') ? KEY_CAT_AR_TS : KEY_CAT_EN_TS;
        try {
            var raw = localStorage.getItem(dataKey);
            if (!raw) return null;
            var ts = parseInt(localStorage.getItem(tsKey) || '0', 10);
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed) || parsed.length === 0) return null;
            return {
                list: expandCatalog(parsed),
                ts: isNaN(ts) ? 0 : ts,
                isFresh: !isNaN(ts) && (Date.now() - ts < CATALOG_TTL_MS)
            };
        } catch (e) {
            return null;
        }
    }

    function writeCachedCatalog(langKey, compactArr) {
        var dataKey = (langKey === 'ar') ? KEY_CAT_AR : KEY_CAT_EN;
        var tsKey = (langKey === 'ar') ? KEY_CAT_AR_TS : KEY_CAT_EN_TS;
        try {
            localStorage.setItem(dataKey, JSON.stringify(compactArr));
            localStorage.setItem(tsKey, String(Date.now()));
        } catch (e) {
            // QuotaExceededError — keep in memory only without breaking other caches
            console.warn('Mp3QuranService: localStorage cache skipped (quota):', e);
        }
    }

    function fetchReciters(lang, force) {
        var langKey = (lang === 'ar') ? 'ar' : 'en';
        var apiLang = (langKey === 'ar') ? 'ar' : 'eng';

        if (!force && memoryCatalogs[langKey] && memoryCatalogs[langKey].length > 0) {
            return Promise.resolve({ reciters: memoryCatalogs[langKey], fromCache: true, ok: true });
        }

        var cached = readCachedCatalog(langKey);
        if (!force && cached && cached.isFresh) {
            memoryCatalogs[langKey] = cached.list;
            return Promise.resolve({ reciters: cached.list, fromCache: true, ok: true });
        }

        if (inFlightCatalogs[langKey]) {
            return inFlightCatalogs[langKey];
        }

        var promise = fetchWithTimeout(API_BASE + apiLang, { cache: 'no-store' }, FETCH_TIMEOUT_MS)
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (json) {
                var compact = normalizeRecitersPayload(json);
                if (compact.length === 0) throw new Error('Empty reciters catalog');
                writeCachedCatalog(langKey, compact);
                var expanded = expandCatalog(compact);
                memoryCatalogs[langKey] = expanded;
                inFlightCatalogs[langKey] = null;
                return { reciters: expanded, fromCache: false, ok: true };
            })
            .catch(function (err) {
                inFlightCatalogs[langKey] = null;
                console.warn('Mp3QuranService: fetchReciters(' + langKey + ') failed:', err);
                if (memoryCatalogs[langKey] && memoryCatalogs[langKey].length > 0) {
                    return { reciters: memoryCatalogs[langKey], fromCache: true, ok: false };
                }
                if (cached && cached.list && cached.list.length > 0) {
                    memoryCatalogs[langKey] = cached.list;
                    return { reciters: cached.list, fromCache: true, ok: false };
                }
                return { reciters: [], fromCache: false, ok: false };
            });

        inFlightCatalogs[langKey] = promise;
        return promise;
    }

    function getPopularReciters(reciters) {
        if (!Array.isArray(reciters) || reciters.length === 0) return [];
        var byMoshaf = Object.create(null);
        for (var i = 0; i < reciters.length; i++) {
            var r = reciters[i];
            for (var j = 0; j < r.moshafs.length; j++) {
                byMoshaf[r.moshafs[j].id] = { reciter: r, moshaf: r.moshafs[j] };
            }
        }
        var seenReciter = Object.create(null);
        var popular = [];
        for (var k = 0; k < POPULAR_MOSHAF_IDS.length; k++) {
            var hit = byMoshaf[POPULAR_MOSHAF_IDS[k]];
            if (hit && !seenReciter[hit.reciter.id]) {
                seenReciter[hit.reciter.id] = true;
                popular.push(hit);
            }
        }
        return popular;
    }

    function loadChapters() {
        if (chaptersCache) return Promise.resolve(chaptersCache);
        if (chaptersPromise) return chaptersPromise;

        chaptersPromise = fetch('../data/quran-chapters.json')
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (json) {
                var arr = (json && Array.isArray(json.chapters)) ? json.chapters : [];
                var byId = Object.create(null);
                var list = [];
                for (var i = 0; i < arr.length; i++) {
                    var ch = arr[i];
                    if (!ch || !ch.id) continue;
                    var tName = (ch.translated_name && ch.translated_name.name) ? String(ch.translated_name.name) : '';
                    var item = {
                        id: parseInt(ch.id, 10),
                        nameSimple: String(ch.name_simple || ('Surah ' + ch.id)),
                        nameArabic: String(ch.name_arabic || ''),
                        translatedName: tName,
                        versesCount: parseInt(ch.verses_count, 10) || 0,
                        place: String(ch.revelation_place || ''),
                        searchKey: normalizeSearchText(
                            String(ch.id) + ' ' +
                            String(ch.name_simple || '') + ' ' +
                            String(ch.name_arabic || '') + ' ' +
                            tName
                        )
                    };
                    byId[item.id] = item;
                    list.push(item);
                }
                chaptersCache = { list: list, byId: byId };
                chaptersPromise = null;
                return chaptersCache;
            })
            .catch(function (err) {
                chaptersPromise = null;
                console.error('Mp3QuranService: loadChapters failed:', err);
                return { list: [], byId: {} };
            });

        return chaptersPromise;
    }

    function readJsonList(key) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return [];
            var parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function writeJsonList(key, arr) {
        try {
            localStorage.setItem(key, JSON.stringify(arr));
        } catch (e) { /* ignore */ }
    }

    function toggleInList(key, val) {
        var list = readJsonList(key);
        var idx = list.indexOf(val);
        var added = false;
        if (idx === -1) {
            list.push(val);
            added = true;
        } else {
            list.splice(idx, 1);
        }
        writeJsonList(key, list);
        return { list: list, added: added };
    }

    function getResumeData() {
        try {
            var raw = localStorage.getItem(KEY_RESUME);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            if (!obj || !obj.reciterId || !obj.surahId || !obj.server) return null;
            if (!normalizeHttpsServer(obj.server)) return null;
            return obj;
        } catch (e) {
            return null;
        }
    }

    function saveResumeData(data) {
        if (!data || !data.reciterId || !data.surahId || !data.server) return;
        try {
            localStorage.setItem(KEY_RESUME, JSON.stringify(data));
        } catch (e) { /* ignore */ }
    }

    function clearResumeData() {
        try { localStorage.removeItem(KEY_RESUME); } catch (e) { /* ignore */ }
    }

    window.Mp3QuranService = {
        POPULAR_MOSHAF_IDS: POPULAR_MOSHAF_IDS,
        getShortReciterName: getShortReciterName,
        pad3: pad3,
        normalizeHttpsServer: normalizeHttpsServer,
        buildSurahUrl: buildSurahUrl,
        parseSurahList: parseSurahList,
        normalizeSearchText: normalizeSearchText,
        fetchReciters: fetchReciters,
        getPopularReciters: getPopularReciters,
        loadChapters: loadChapters,
        getFavStations: function () { return readJsonList(KEY_FAV_STATIONS); },
        toggleFavStation: function (url) { return toggleInList(KEY_FAV_STATIONS, String(url)); },
        getFavReciters: function () { return readJsonList(KEY_FAV_RECITERS); },
        toggleFavReciter: function (id) { return toggleInList(KEY_FAV_RECITERS, parseInt(id, 10)); },
        getFavSurahs: function () { return readJsonList(KEY_FAV_SURAHS); },
        toggleFavSurah: function (id) { return toggleInList(KEY_FAV_SURAHS, parseInt(id, 10)); },
        getResumeData: getResumeData,
        saveResumeData: saveResumeData,
        clearResumeData: clearResumeData
    };
})();
