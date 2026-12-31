/**
 * Quran Radio & MP3Quran Audio Hub Controller (radio.html)
 *
 * Manages:
 *  - Section 1: Live Quran Radio channels (radio-channels.json)
 *  - Section 2: Full MP3Quran.net Reciters Directory, Moshaf selector, and 114-Surah Browser
 *  - Speed, Repeat (Off / 2x..10x / Loop / Custom 1..99), Auto-Advance, Sleep Timer, Resume
 *  - Bilingual EN (LTR) / AR (RTL) synced via masjid_tt_lang
 *  - Two-way sync with parent window.GlobalRadio + Android hardware back button
 *
 * Strict ES5/WebOS compatible (no ?., ??, or Promise.prototype.finally).
 */
(function () {
    'use strict';

    var LANG_KEY = 'masjid_tt_lang';
    var TAB_SESSION_KEY = 'masjid_radio_active_tab';
    var _ua = (navigator.userAgent || '').toLowerCase();
    var IS_WEBOS = Boolean(
        window.isWebOS || window.isSmartTVBrowser ||
        /web0s|webos|netcast|lg[\s_-]?browser|webappmanager|\blge\b|dtv_w|tizen|smart[\s_-]?tv|opera tv|hbbtv|large screen/i.test(_ua) ||
        typeof window.webOSSystem !== 'undefined' ||
        typeof window.PalmSystem !== 'undefined'
    );

    var I18N = {
        en: {
            dir: 'ltr',
            pageTitle: 'Quran Radio',
            langSwitchText: 'ع',
            langSwitchTitle: 'Switch to Arabic',
            tabLive: 'Live Radio',
            tabMp3: 'MP3Quran',
            searchRadio: 'Search radio stations...',
            searchReciters: 'Search all reciters (EN / AR)...',
            searchSurahs: 'Search Surah by number or name...',
            filtAll: 'All',
            filtFav: '★ Favorites',
            filtBroadcast: 'Broadcasts',
            filtReciter: 'Reciters',
            filtComplete: 'Complete 114',
            filtHafs: 'Hafs',
            filtWarsh: 'Warsh',
            filtMujawwad: 'Mujawwad',
            filtMuallim: 'Muallim',
            filtMakki: 'Makki',
            filtMadani: 'Madani',
            liveBadge: 'LIVE',
            favoritesLabel: 'Favorite Reciters',
            popularLabel: 'Popular Reciters',
            removeFavorite: 'Remove from favorites',
            recitersCount: '{n} Reciters',
            reciterOne: '1 Reciter',
            surahsCount: '{n} Surahs',
            moshafsCount: '{n} Recitations',
            backReciters: 'Reciters',
            moshafLabel: 'Recitation:',
            speedLabel: 'Speed',
            repeatLabel: 'Repeat',
            repOff: 'Off (1×)',
            repLoop: '∞ Loop',
            repProgress: 'Rep {cur}/{tot}',
            repLoopCount: 'Rep {cur} · ∞',
            autoNext: 'Auto-Next',
            sleepLabel: 'Sleep',
            sleepOff: 'Off',
            sleepEnd: 'End of Surah',
            continueKicker: 'Continue Listening',
            surahPrefix: 'Surah ',
            makki: 'Makki',
            madani: 'Madani',
            ayahs: '{n} Ayahs',
            loadingStations: 'Loading radio stations...',
            loadingCatalog: 'Loading MP3Quran reciters catalog...',
            noStations: 'No matching radio stations found.',
            noReciters: 'No matching reciters found.',
            noSurahs: 'No matching surahs found.',
            errStations: 'Could not load radio stations.',
            errCatalog: 'Could not load MP3Quran catalog. Check your internet connection.',
            retry: 'Retry',
            refreshCatalog: 'Refresh Catalog'
        },
        ar: {
            dir: 'rtl',
            pageTitle: 'إذاعة القرآن والتلاوات',
            langSwitchText: 'EN',
            langSwitchTitle: 'التبديل إلى الإنجليزية',
            tabLive: 'الإذاعات المباشرة',
            tabMp3: 'تلاوات القرآن',
            searchRadio: 'ابحث في الإذاعات...',
            searchReciters: 'ابحث في جميع القراء...',
            searchSurahs: 'ابحث باسم أو رقم السورة...',
            filtAll: 'الكل',
            filtFav: '★ المفضلة',
            filtBroadcast: 'إذاعات مباشرة',
            filtReciter: 'إذاعات القراء',
            filtComplete: 'مصحف كامل (114)',
            filtHafs: 'حفص',
            filtWarsh: 'ورش',
            filtMujawwad: 'مجود',
            filtMuallim: 'معلم',
            filtMakki: 'مكية',
            filtMadani: 'مدنية',
            liveBadge: 'مباشر',
            favoritesLabel: 'القراء المفضلون',
            popularLabel: 'أشهر القراء',
            removeFavorite: 'إزالة من المفضلة',
            recitersCount: '{n} قارئ',
            reciterOne: 'قارئ واحد',
            surahsCount: '{n} سورة',
            moshafsCount: '{n} روايات',
            backReciters: 'القراء',
            moshafLabel: 'الرواية:',
            speedLabel: 'السرعة',
            repeatLabel: 'التكرار',
            repOff: 'إيقاف (1×)',
            repLoop: '∞ مستمر',
            repProgress: 'تكرار {cur}/{tot}',
            repLoopCount: 'تكرار {cur} · ∞',
            autoNext: 'التالي تلقائياً',
            sleepLabel: 'النوم',
            sleepOff: 'إيقاف',
            sleepEnd: 'نهاية السورة',
            continueKicker: 'متابعة الاستماع',
            surahPrefix: 'سورة ',
            makki: 'مكية',
            madani: 'مدنية',
            ayahs: '{n} آية',
            loadingStations: 'جارٍ تحميل الإذاعات...',
            loadingCatalog: 'جارٍ تحميل قائمة قراء MP3Quran...',
            noStations: 'لا توجد إذاعات مطابقة.',
            noReciters: 'لم يتم العثور على قراء مطابقين.',
            noSurahs: 'لا توجد سور مطابقة.',
            errStations: 'تعذر تحميل الإذاعات.',
            errCatalog: 'تعذر تحميل قائمة MP3Quran. يرجى التحقق من الاتصال بالإنترنت.',
            retry: 'إعادة المحاولة',
            refreshCatalog: 'تحديث القائمة'
        }
    };

    var state = {
        lang: loadLang(),
        activeTab: 'live',          // 'live' | 'mp3'
        stations: [],
        radioSearch: '',
        radioFilter: 'all',

        catalogLoadedLang: null,
        reciters: [],
        recitersEnById: {},
        recitersArById: {},
        chapters: { list: [], byId: {} },
        mp3Loading: false,
        mp3Error: false,
        reciterSearch: '',
        reciterFilter: 'all',

        selectedReciter: null,
        selectedMoshaf: null,
        surahSearch: '',
        surahFilter: 'all',

        favStations: [],
        favReciters: [],
        favSurahs: [],
        isUnloaded: false,
        catalogReqSeq: 0,
        stationsAbort: null
    };

    var searchDebounceTimers = {};

    function safeLogoUrl(raw) {
        if (!raw || typeof raw !== 'string') return '../icons/favicon.png';
        var u = raw.trim();
        if (!u || /[\u0000-\u001F]/.test(u)) return '../icons/favicon.png';
        if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0) {
            try {
                if (typeof URL !== 'undefined') {
                    var parsed = new URL(u);
                    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname || parsed.username || parsed.password) {
                        return '../icons/favicon.png';
                    }
                }
                return u;
            } catch (e) {
                return '../icons/favicon.png';
            }
        }
        if (u.indexOf(':') !== -1 || u.indexOf('//') === 0) return '../icons/favicon.png';
        return u;
    }

    function loadLang() {
        try {
            var s = localStorage.getItem(LANG_KEY);
            if (s === 'ar' || s === 'en') return s;
        } catch (e) { /* ignore */ }
        return 'en';
    }

    function t() {
        return I18N[state.lang] || I18N.en;
    }

    function esc(str) {
        if (typeof window.escapeHTML === 'function') {
            return window.escapeHTML(String(str === undefined || str === null ? '' : str));
        }
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getGlobalRadio() {
        try {
            if (window.parent && window.parent.GlobalRadio) return window.parent.GlobalRadio;
        } catch (e) { /* ignore */ }
        return window.GlobalRadio || null;
    }

    function getGlobalState() {
        var gr = getGlobalRadio();
        return (gr && typeof gr.getState === 'function') ? gr.getState() : null;
    }

    function formatClock(sec) {
        if (!isFinite(sec) || sec < 0) return '0:00';
        var total = Math.floor(sec);
        var h = Math.floor(total / 3600);
        var m = Math.floor((total % 3600) / 60);
        var s = total % 60;
        var p2 = function (x) { return x < 10 ? '0' + x : String(x); };
        if (h > 0) return h + ':' + p2(m) + ':' + p2(s);
        return m + ':' + p2(s);
    }

    function normalizeSearch(str) {
        if (window.Mp3QuranService && typeof window.Mp3QuranService.normalizeSearchText === 'function') {
            return window.Mp3QuranService.normalizeSearchText(str);
        }
        return String(str || '').toLowerCase().trim();
    }

    function refreshFavoritesFromStorage() {
        var svc = window.Mp3QuranService;
        if (!svc) return;
        state.favStations = svc.getFavStations();
        state.favReciters = svc.getFavReciters();
        state.favSurahs = svc.getFavSurahs();
    }

    // ── Static Labels & Direction ──
    function applyLanguageUI() {
        var dict = t();
        document.documentElement.setAttribute('lang', state.lang);
        document.documentElement.setAttribute('data-lang', state.lang);
        document.title = dict.pageTitle;

        var shell = document.getElementById('radio-shell');
        if (shell) shell.setAttribute('dir', dict.dir);

        var setTxt = function (id, txt) {
            var el = document.getElementById(id);
            if (el) el.textContent = txt;
        };
        var setAttr = function (id, attr, val) {
            var el = document.getElementById(id);
            if (el) el.setAttribute(attr, val);
        };

        setTxt('radio-page-title-text', dict.pageTitle);
        setTxt('radio-lang-btn', dict.langSwitchText);
        setAttr('radio-lang-btn', 'title', dict.langSwitchTitle);
        setAttr('radio-lang-btn', 'aria-label', dict.langSwitchTitle);

        setTxt('lbl-tab-live', dict.tabLive);
        setTxt('lbl-tab-mp3', dict.tabMp3);
        setAttr('radio-search', 'placeholder', dict.searchRadio);
        setAttr('mp3-reciter-search', 'placeholder', dict.searchReciters);
        setAttr('mp3-surah-search', 'placeholder', dict.searchSurahs);
        setAttr('mp3-refresh-btn', 'title', dict.refreshCatalog);
        setAttr('mp3-refresh-btn', 'aria-label', dict.refreshCatalog);

        setTxt('rfilt-all', dict.filtAll);
        setTxt('rfilt-fav', dict.filtFav);
        setTxt('rfilt-broadcast', dict.filtBroadcast);
        setTxt('rfilt-reciter', dict.filtReciter);

        setTxt('mfilt-all', dict.filtAll);
        setTxt('mfilt-fav', dict.filtFav);
        setTxt('mfilt-complete', dict.filtComplete);
        setTxt('mfilt-hafs', dict.filtHafs);
        setTxt('mfilt-warsh', dict.filtWarsh);
        setTxt('mfilt-mujawwad', dict.filtMujawwad);
        setTxt('mfilt-muallim', dict.filtMuallim);

        setTxt('sfilt-all', dict.filtAll);
        setTxt('sfilt-fav', dict.filtFav);
        setTxt('sfilt-makkah', dict.filtMakki);
        setTxt('sfilt-madinah', dict.filtMadani);

        setTxt('lbl-favorites', dict.favoritesLabel);
        setTxt('lbl-popular', dict.popularLabel);
        setTxt('lbl-back-reciters', dict.backReciters);
        setTxt('lbl-moshaf', dict.moshafLabel);
        setTxt('lbl-speed', dict.speedLabel);
        setTxt('lbl-repeat', dict.repeatLabel);
        setTxt('opt-rep-off', dict.repOff);
        setTxt('opt-rep-loop', dict.repLoop);
        setTxt('lbl-autonext', dict.autoNext);
        setTxt('lbl-sleep', dict.sleepLabel);
        setTxt('opt-sleep-off', dict.sleepOff);
        setTxt('opt-sleep-end', dict.sleepEnd);
    }

    function setLanguage(nextLang) {
        if (nextLang !== 'ar' && nextLang !== 'en') return;
        if (state.lang === nextLang) return;
        state.lang = nextLang;
        try { localStorage.setItem(LANG_KEY, nextLang); } catch (e) { /* ignore */ }

        var gr = getGlobalRadio();
        if (gr && typeof gr.setLanguage === 'function') {
            gr.setLanguage(nextLang);
        }

        applyLanguageUI();
        renderStations();
        syncPrefsStrip();

        if (state.activeTab === 'mp3' || state.catalogLoadedLang !== null) {
            loadMp3Catalog(false);
        }
    }

    // ── Section Switching ──
    function switchTab(tab) {
        if (tab !== 'live' && tab !== 'mp3') return;
        state.activeTab = tab;
        try { sessionStorage.setItem(TAB_SESSION_KEY, tab); } catch (e) { /* ignore */ }

        var liveBtn = document.getElementById('tab-live-radio');
        var mp3Btn = document.getElementById('tab-mp3quran');
        var livePanel = document.getElementById('panel-live-radio');
        var mp3Panel = document.getElementById('panel-mp3quran');

        if (liveBtn && mp3Btn && livePanel && mp3Panel) {
            if (tab === 'live') {
                liveBtn.classList.add('active');
                liveBtn.setAttribute('aria-selected', 'true');
                mp3Btn.classList.remove('active');
                mp3Btn.setAttribute('aria-selected', 'false');
                livePanel.classList.add('active');
                mp3Panel.classList.remove('active');
            } else {
                mp3Btn.classList.add('active');
                mp3Btn.setAttribute('aria-selected', 'true');
                liveBtn.classList.remove('active');
                liveBtn.setAttribute('aria-selected', 'false');
                mp3Panel.classList.add('active');
                livePanel.classList.remove('active');
            }
        }

        if (tab === 'mp3') {
            renderResumeBanner();
            if (state.catalogLoadedLang !== state.lang || state.reciters.length === 0) {
                loadMp3Catalog(false);
            } else {
                renderMp3CurrentView();
            }
        }
    }

    // ── Section 1: Live Radio Rendering ──
    function getFilteredStations() {
        var q = normalizeSearch(state.radioSearch);
        var out = [];
        for (var i = 0; i < state.stations.length; i++) {
            var st = state.stations[i];
            if (!st) continue;
            var isFav = state.favStations.indexOf(String(st.url || '')) !== -1;
            if (state.radioFilter === 'fav' && !isFav) continue;
            if (state.radioFilter === 'broadcast' && st.category !== 'broadcast') continue;
            if (state.radioFilter === 'reciter' && st.category !== 'reciter') continue;

            if (q) {
                var hay = normalizeSearch((st.name || '') + ' ' + (st.nameAr || '') + ' ' + (st.location || '') + ' ' + (st.locationAr || ''));
                if (hay.indexOf(q) === -1) continue;
            }
            out.push({ station: st, index: i, isFav: isFav });
        }
        return out;
    }

    function renderStations() {
        var listEl = document.getElementById('radio-list');
        if (!listEl) return;
        var dict = t();

        if (!state.stations.length) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-radio-off"></i>' + esc(dict.noStations) + '</div>';
            return;
        }

        var filtered = getFilteredStations();
        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-magnify-close"></i>' + esc(dict.noStations) + '</div>';
            return;
        }

        var gs = getGlobalState();
        var activeIdx = (gs && gs.mode === 'radio') ? gs.stationIndex : -1;
        var isPlaying = Boolean(gs && gs.mode === 'radio' && gs.isPlaying);
        var isLoading = Boolean(gs && gs.mode === 'radio' && gs.status === 'loading');

        var frag = document.createDocumentFragment();
        for (var k = 0; k < filtered.length; k++) {
            var item = filtered[k];
            var st = item.station;
            var idx = item.index;
            var isAct = (idx === activeIdx);
            var dispName = (state.lang === 'ar' && st.nameAr) ? st.nameAr : (st.name || '');
            var dispLoc = (state.lang === 'ar' && st.locationAr) ? st.locationAr : (st.location || '');

            var card = document.createElement('div');
            card.className = 'radio-card' + (isAct ? ' active' : '') + (isAct && isPlaying ? ' is-playing' : '');
            card.setAttribute('data-station-index', String(idx));
            card.setAttribute('tabindex', '0');

            var playIconCls = (isAct && isLoading)
                ? 'mdi-loading mdi-spin'
                : ((isAct && isPlaying) ? 'mdi-pause' : 'mdi-play');

            var safeLogo = safeLogoUrl(st.logo);
            card.innerHTML =
                '<div class="radio-card-info">' +
                '<div class="radio-icon-wrap">' +
                '<img src="' + esc(safeLogo) + '" class="radio-logo" alt="' + esc(dispName) + '" onerror="this.onerror=null;this.src=\'../icons/favicon.png\'">' +
                '</div>' +
                '<div class="radio-details">' +
                '<span class="radio-name">' + esc(dispName) + '</span>' +
                '<div class="radio-sub-row">' +
                '<span class="live-pill">' + esc(dict.liveBadge) + '</span>' +
                '<span class="playing-eq"><span></span><span></span><span></span></span>' +
                '<span class="radio-location">' + esc(dispLoc) + '</span>' +
                '</div>' +
                '</div>' +
                '</div>' +
                '<div class="radio-card-actions">' +
                '<button type="button" class="fav-star-btn' + (item.isFav ? ' is-fav' : '') + '" data-fav-station="' + esc(st.url || '') + '" aria-label="Favorite">' +
                '<i class="mdi ' + (item.isFav ? 'mdi-star' : 'mdi-star-outline') + '"></i>' +
                '</button>' +
                '<button type="button" class="card-play-btn" aria-label="' + esc(dispName) + '">' +
                '<i class="mdi ' + playIconCls + '"></i>' +
                '</button>' +
                '</div>';

            frag.appendChild(card);
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    }

    function playRadioAtIndex(index) {
        var st = state.stations[index];
        if (!st) return;
        var gr = getGlobalRadio();
        if (!gr || typeof gr.playStation !== 'function') return;
        var logoPath = safeLogoUrl(st.logo).replace('../icons/', 'assets/icons/');
        gr.playStation(index, {
            name: st.name || '',
            nameAr: st.nameAr || '',
            location: st.location || '',
            locationAr: st.locationAr || '',
            url: st.url || '',
            logo: logoPath
        });
    }

    // ── Section 2: MP3Quran Catalog & Directory ──
    function loadMp3Catalog(force) {
        var svc = window.Mp3QuranService;
        if (!svc) return;

        var listEl = document.getElementById('mp3-reciters-list');
        var refreshIcon = document.querySelector('#mp3-refresh-btn i');
        state.mp3Loading = true;
        state.mp3Error = false;
        if (refreshIcon) refreshIcon.className = 'mdi mdi-refresh mdi-spin';

        if (listEl && (state.reciters.length === 0 || force)) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-loading mdi-spin"></i>' + esc(t().loadingCatalog) + '</div>';
        }

        var targetLang = state.lang;
        var reqSeq = ++state.catalogReqSeq;
        Promise.all([
            svc.fetchReciters(targetLang, Boolean(force)),
            svc.loadChapters()
        ]).then(function (results) {
            if (state.isUnloaded) return;
            var catRes = results[0];
            if (results[1] && Array.isArray(results[1].list)) {
                state.chapters = results[1];
            }
            if (catRes && Array.isArray(catRes.reciters) && catRes.reciters.length > 0) {
                var mapTarget = (targetLang === 'ar') ? state.recitersArById : state.recitersEnById;
                for (var i = 0; i < catRes.reciters.length; i++) {
                    mapTarget[catRes.reciters[i].id] = catRes.reciters[i].name;
                }
            }
            // Ignore stale response if user switched language or triggered a newer catalog load
            if (reqSeq !== state.catalogReqSeq || targetLang !== state.lang) return;

            state.mp3Loading = false;
            if (refreshIcon) refreshIcon.className = 'mdi mdi-refresh';

            if (catRes && Array.isArray(catRes.reciters) && catRes.reciters.length > 0) {
                state.reciters = catRes.reciters;
                state.catalogLoadedLang = targetLang;
                state.mp3Error = false;

                // Re-bind selectedReciter / selectedMoshaf in new language if open
                if (state.selectedReciter) {
                    var foundR = findReciterById(state.selectedReciter.id);
                    if (foundR) {
                        state.selectedReciter = foundR;
                        var prevMid = state.selectedMoshaf ? state.selectedMoshaf.id : 0;
                        state.selectedMoshaf = findMoshafInReciter(foundR, prevMid) || foundR.moshafs[0];
                    }
                }
                renderMp3CurrentView();
            } else {
                state.mp3Error = true;
                renderMp3Error();
            }
        }).catch(function () {
            if (state.isUnloaded || reqSeq !== state.catalogReqSeq) return;
            state.mp3Loading = false;
            state.mp3Error = true;
            if (refreshIcon) refreshIcon.className = 'mdi mdi-refresh';
            renderMp3Error();
        });
    }

    function renderMp3Error() {
        var listEl = document.getElementById('mp3-reciters-list');
        if (!listEl) return;
        var dict = t();
        listEl.innerHTML =
            '<div class="radio-state-box">' +
            '<i class="mdi mdi-wifi-off"></i>' +
            '<div>' + esc(dict.errCatalog) + '</div>' +
            '<button type="button" class="radio-retry-btn" id="mp3-retry-btn">' + esc(dict.retry) + '</button>' +
            '</div>';
        var btn = document.getElementById('mp3-retry-btn');
        if (btn) btn.addEventListener('click', function () { loadMp3Catalog(true); });
    }

    function findReciterById(id) {
        var target = parseInt(id, 10);
        for (var i = 0; i < state.reciters.length; i++) {
            if (state.reciters[i].id === target) return state.reciters[i];
        }
        return null;
    }

    function findMoshafInReciter(reciter, moshafId) {
        if (!reciter || !Array.isArray(reciter.moshafs)) return null;
        var target = parseInt(moshafId, 10);
        for (var i = 0; i < reciter.moshafs.length; i++) {
            if (reciter.moshafs[i].id === target) return reciter.moshafs[i];
        }
        return null;
    }

    function matchesReciterFilter(reciter, filter) {
        if (filter === 'all') return true;
        if (filter === 'fav') return state.favReciters.indexOf(reciter.id) !== -1;
        if (filter === 'complete') return reciter.maxSurahs >= 114;

        var moshafNames = '';
        for (var i = 0; i < reciter.moshafs.length; i++) {
            moshafNames += ' ' + normalizeSearch(reciter.moshafs[i].name);
        }
        if (filter === 'hafs') return moshafNames.indexOf('hafs') !== -1 || moshafNames.indexOf('حفص') !== -1;
        if (filter === 'warsh') return moshafNames.indexOf('warsh') !== -1 || moshafNames.indexOf('ورش') !== -1;
        if (filter === 'mujawwad') return moshafNames.indexOf('mujawwad') !== -1 || moshafNames.indexOf('مجود') !== -1;
        if (filter === 'muallim') return moshafNames.indexOf('mo\'lim') !== -1 || moshafNames.indexOf('molim') !== -1 || moshafNames.indexOf('muallim') !== -1 || moshafNames.indexOf('معلم') !== -1;
        return true;
    }

    function renderResumeBanner() {
        var slot = document.getElementById('mp3-resume-slot');
        if (!slot || !window.Mp3QuranService) return;
        var resume = window.Mp3QuranService.getResumeData();
        if (!resume) {
            slot.innerHTML = '';
            return;
        }
        var dict = t();
        var sName = (state.lang === 'ar' && resume.surahNameAr)
            ? (dict.surahPrefix + resume.surahNameAr)
            : (dict.surahPrefix + (resume.surahNameEn || resume.surahId));
        var rName = (state.lang === 'ar' && resume.reciterNameAr)
            ? resume.reciterNameAr
            : (resume.reciterName || '');
        var timePart = (resume.positionSec > 0) ? (' · ' + formatClock(resume.positionSec)) : '';

        slot.innerHTML =
            '<div class="mp3-resume-card" id="mp3-resume-card" tabindex="0">' +
            '<div class="mp3-resume-info">' +
            '<div class="mp3-resume-icon"><i class="mdi mdi-play"></i></div>' +
            '<div class="mp3-resume-text">' +
            '<div class="mp3-resume-kicker">' + esc(dict.continueKicker) + '</div>' +
            '<div class="mp3-resume-title">' + esc(sName) + '</div>' +
            '<div class="mp3-resume-sub">' + esc(rName) + '<span class="bidi-time">' + esc(timePart) + '</span></div>' +
            '</div>' +
            '</div>' +
            '<button type="button" class="mp3-resume-dismiss" id="mp3-resume-dismiss" aria-label="Dismiss"><i class="mdi mdi-close"></i></button>' +
            '</div>';

        var card = document.getElementById('mp3-resume-card');
        var dismiss = document.getElementById('mp3-resume-dismiss');
        if (dismiss) {
            dismiss.addEventListener('click', function (e) {
                e.stopPropagation();
                window.Mp3QuranService.clearResumeData();
                renderResumeBanner();
            });
        }
        if (card) {
            card.addEventListener('click', function () {
                var gr = getGlobalRadio();
                if (!gr || typeof gr.playSurah !== 'function') return;
                gr.playSurah({
                    reciterId: resume.reciterId,
                    reciterName: resume.reciterName,
                    reciterNameAr: resume.reciterNameAr,
                    moshafId: resume.moshafId,
                    moshafName: resume.moshafName,
                    server: resume.server,
                    availableSurahs: resume.availableSurahs,
                    surahId: resume.surahId,
                    surahNameEn: resume.surahNameEn,
                    surahNameAr: resume.surahNameAr,
                    startPositionSec: resume.positionSec || 0,
                    forceRestart: true
                });
            });
        }
    }

    function renderFavoritesShelf() {
        var wrap = document.getElementById('mp3-favorites-wrap');
        var strip = document.getElementById('mp3-favorites-strip');
        if (!wrap || !strip || !window.Mp3QuranService) return;

        if (state.reciterSearch.trim() !== '' || state.reciterFilter !== 'all' || state.favReciters.length === 0) {
            wrap.style.display = 'none';
            return;
        }

        var dict = t();
        var frag = document.createDocumentFragment();
        var count = 0;

        for (var i = 0; i < state.favReciters.length; i++) {
            var rec = findReciterById(state.favReciters[i]);
            if (!rec) continue;
            count++;
            var firstMoshafId = (rec.moshafs && rec.moshafs[0]) ? rec.moshafs[0].id : 0;
            var shortName = window.Mp3QuranService.getShortReciterName(rec.name, firstMoshafId, state.lang);

            var pill = document.createElement('div');
            pill.className = 'popular-pill fav-reciter-pill';
            pill.setAttribute('data-fav-pill-reciter', String(rec.id));
            pill.setAttribute('tabindex', '0');
            pill.setAttribute('role', 'button');
            pill.innerHTML =
                '<i class="mdi mdi-star"></i>' +
                '<span>' + esc(shortName) + '</span>' +
                '<button type="button" class="pill-remove-btn" data-remove-fav-reciter="' + rec.id + '" title="' + esc(dict.removeFavorite) + '" aria-label="' + esc(dict.removeFavorite) + '">' +
                '<i class="mdi mdi-close"></i>' +
                '</button>';
            frag.appendChild(pill);
        }

        if (count === 0) {
            wrap.style.display = 'none';
            return;
        }
        strip.innerHTML = '';
        strip.appendChild(frag);
        wrap.style.display = 'block';
    }

    function renderPopularShelf() {
        var wrap = document.getElementById('mp3-popular-wrap');
        var strip = document.getElementById('mp3-popular-strip');
        if (!wrap || !strip || !window.Mp3QuranService) return;

        // Hide popular shelf when user is actively filtering/searching so results stay prominent
        if (state.reciterSearch.trim() !== '' || state.reciterFilter !== 'all') {
            wrap.style.display = 'none';
            return;
        }

        var popular = window.Mp3QuranService.getPopularReciters(state.reciters);
        if (popular.length === 0) {
            wrap.style.display = 'none';
            return;
        }

        var frag = document.createDocumentFragment();
        for (var i = 0; i < popular.length; i++) {
            var entry = popular[i];
            var shortName = window.Mp3QuranService.getShortReciterName(entry.reciter.name, entry.moshaf.id, state.lang);
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'popular-pill';
            btn.setAttribute('data-pop-reciter', String(entry.reciter.id));
            btn.setAttribute('data-pop-moshaf', String(entry.moshaf.id));
            btn.setAttribute('title', entry.reciter.name);
            btn.innerHTML = '<i class="mdi mdi-account-voice"></i> <span>' + esc(shortName) + '</span>';
            frag.appendChild(btn);
        }
        strip.innerHTML = '';
        strip.appendChild(frag);
        wrap.style.display = 'block';
    }

    function renderRecitersDirectory() {
        renderResumeBanner();
        renderFavoritesShelf();
        renderPopularShelf();

        var listEl = document.getElementById('mp3-reciters-list');
        var metaEl = document.getElementById('mp3-reciters-meta');
        if (!listEl) return;

        var dict = t();
        var q = normalizeSearch(state.reciterSearch);
        var filtered = [];
        for (var i = 0; i < state.reciters.length; i++) {
            var r = state.reciters[i];
            if (!matchesReciterFilter(r, state.reciterFilter)) continue;
            if (q && r.searchKey.indexOf(q) === -1) continue;
            filtered.push(r);
        }

        if (metaEl) {
            metaEl.textContent = (filtered.length === 1)
                ? dict.reciterOne
                : dict.recitersCount.replace('{n}', String(filtered.length));
        }

        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-account-search-outline"></i>' + esc(dict.noReciters) + '</div>';
            return;
        }

        var gs = getGlobalState();
        var activeReciterId = (gs && gs.mode === 'surah') ? gs.reciterId : null;
        var activePlaying = Boolean(gs && gs.mode === 'surah' && gs.isPlaying);

        var frag = document.createDocumentFragment();
        for (var j = 0; j < filtered.length; j++) {
            var rec = filtered[j];
            var isFav = state.favReciters.indexOf(rec.id) !== -1;
            var isAct = (rec.id === activeReciterId);
            var firstChar = rec.name ? rec.name.charAt(0).toUpperCase() : '?';
            var subParts = [];
            subParts.push(dict.surahsCount.replace('{n}', String(rec.maxSurahs)));
            if (rec.moshafs.length > 1) {
                subParts.push(dict.moshafsCount.replace('{n}', String(rec.moshafs.length)));
            } else if (rec.moshafs[0] && rec.moshafs[0].name) {
                subParts.push(rec.moshafs[0].name);
            }

            var card = document.createElement('div');
            card.className = 'reciter-card' + (isAct ? ' active' : '') + (isAct && activePlaying ? ' is-playing' : '');
            card.setAttribute('data-reciter-id', String(rec.id));
            card.setAttribute('tabindex', '0');

            card.innerHTML =
                '<div class="reciter-avatar">' + esc(firstChar) + '</div>' +
                '<div class="reciter-meta">' +
                '<div class="reciter-name">' + esc(rec.name) + '</div>' +
                '<div class="reciter-sub">' + esc(subParts.join(' • ')) + '</div>' +
                '</div>' +
                '<span class="playing-eq"><span></span><span></span><span></span></span>' +
                '<button type="button" class="fav-star-btn' + (isFav ? ' is-fav' : '') + '" data-fav-reciter="' + rec.id + '" aria-label="Favorite">' +
                '<i class="mdi ' + (isFav ? 'mdi-star' : 'mdi-star-outline') + '"></i>' +
                '</button>' +
                '<i class="mdi mdi-chevron-right reciter-chevron"></i>';

            frag.appendChild(card);
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    }

    // ── Sub-view B: Reciter Surah Browser ──
    function openReciterDetail(reciterId, preferredMoshafId) {
        var rec = findReciterById(reciterId);
        if (!rec) return;

        state.selectedReciter = rec;
        state.selectedMoshaf = (preferredMoshafId ? findMoshafInReciter(rec, preferredMoshafId) : null) || rec.moshafs[0];
        state.surahSearch = '';
        state.surahFilter = 'all';

        var sSearch = document.getElementById('mp3-surah-search');
        if (sSearch) sSearch.value = '';
        updateChipGroupActive('#mp3-surah-filters', 'data-sfilter', 'all');

        var dirView = document.getElementById('mp3-reciters-view');
        var detView = document.getElementById('mp3-surahs-view');
        if (dirView) dirView.classList.remove('active');
        if (detView) detView.classList.add('active');

        renderReciterDetailHeader();
        syncPrefsStrip();
        renderSurahsList();
    }

    function closeReciterDetail() {
        if (!state.selectedReciter) return false;
        state.selectedReciter = null;
        state.selectedMoshaf = null;
        var dirView = document.getElementById('mp3-reciters-view');
        var detView = document.getElementById('mp3-surahs-view');
        if (detView) detView.classList.remove('active');
        if (dirView) dirView.classList.add('active');
        renderRecitersDirectory();
        return true;
    }

    function renderReciterDetailHeader() {
        var rec = state.selectedReciter;
        var moshaf = state.selectedMoshaf;
        if (!rec || !moshaf) return;

        var dict = t();
        var nameEl = document.getElementById('mp3-detail-name');
        var subEl = document.getElementById('mp3-detail-sub');
        var favBtn = document.getElementById('mp3-detail-fav-btn');
        var moshafRow = document.getElementById('mp3-moshaf-row');
        var moshafSel = document.getElementById('mp3-moshaf-select');

        if (nameEl) nameEl.textContent = rec.name;
        if (subEl) {
            var sCount = dict.surahsCount.replace('{n}', String(moshaf.surahTotal));
            subEl.textContent = moshaf.name ? (moshaf.name + ' • ' + sCount) : sCount;
        }
        if (favBtn) {
            var isFav = state.favReciters.indexOf(rec.id) !== -1;
            favBtn.className = 'fav-star-btn' + (isFav ? ' is-fav' : '');
            var ico = favBtn.querySelector('i');
            if (ico) ico.className = 'mdi ' + (isFav ? 'mdi-star' : 'mdi-star-outline');
        }

        if (moshafRow && moshafSel) {
            if (rec.moshafs.length > 1) {
                var html = '';
                for (var i = 0; i < rec.moshafs.length; i++) {
                    var m = rec.moshafs[i];
                    var sel = (m.id === moshaf.id) ? ' selected' : '';
                    html += '<option value="' + m.id + '"' + sel + '>' + esc(m.name) + ' (' + m.surahTotal + ')</option>';
                }
                moshafSel.innerHTML = html;
                moshafRow.style.display = 'flex';
            } else {
                moshafRow.style.display = 'none';
            }
        }
    }

    function syncPrefsStrip() {
        var gs = getGlobalState();
        var speed = gs ? gs.playbackRate : 1;
        var repTarget = gs ? gs.repeatTarget : 1;
        var repCur = gs ? gs.repeatCurrent : 1;
        var autoAdv = gs ? gs.autoAdvance : true;
        var sleepMode = gs ? gs.sleepMode : 'off';
        var sleepLbl = gs ? gs.sleepRemainingLabel : '';
        var isSurahActive = Boolean(gs && gs.mode === 'surah');

        var speedSel = document.getElementById('mp3-speed-select');
        if (speedSel) speedSel.value = IS_WEBOS ? '1' : String(speed);
        if (IS_WEBOS) {
            var speedGrp = document.getElementById('mp3-speed-group');
            if (speedGrp) speedGrp.style.display = 'none';
        }

        var repSel = document.getElementById('mp3-repeat-select');
        if (repSel) {
            var presetMatch = (repTarget === 0 || repTarget === 1 || repTarget === 2 || repTarget === 3 || repTarget === 5 || repTarget === 10);
            if (presetMatch) repSel.value = String(repTarget);
        }
        var repVal = document.getElementById('mp3-rep-val');
        if (repVal) repVal.textContent = (repTarget === 0) ? '∞' : (repTarget + '×');

        var repLive = document.getElementById('mp3-rep-live');
        if (repLive) {
            var dict = t();
            if (isSurahActive && repTarget === 0) {
                repLive.textContent = dict.repLoopCount.replace('{cur}', String(repCur));
                repLive.style.display = 'inline-block';
            } else if (isSurahActive && repTarget > 1) {
                repLive.textContent = dict.repProgress.replace('{cur}', String(repCur)).replace('{tot}', String(repTarget));
                repLive.style.display = 'inline-block';
            } else {
                repLive.style.display = 'none';
            }
        }

        var autoBtn = document.getElementById('mp3-autonext-btn');
        if (autoBtn) {
            if (autoAdv) autoBtn.classList.add('active');
            else autoBtn.classList.remove('active');
            autoBtn.setAttribute('aria-pressed', autoAdv ? 'true' : 'false');
        }

        var sleepSel = document.getElementById('mp3-sleep-select');
        if (sleepSel && sleepMode === 'off') sleepSel.value = 'off';
        else if (sleepSel && sleepMode === 'end_of_surah') sleepSel.value = 'end_of_surah';

        var sleepLive = document.getElementById('mp3-sleep-live');
        if (sleepLive) {
            sleepLive.textContent = sleepLbl ? ('⏱ ' + sleepLbl) : '';
            sleepLive.style.display = sleepLbl ? 'inline-block' : 'none';
        }
    }

    function renderSurahsList() {
        var listEl = document.getElementById('mp3-surahs-list');
        if (!listEl || !state.selectedMoshaf || !window.Mp3QuranService) return;

        var dict = t();
        var surahIds = window.Mp3QuranService.parseSurahList(state.selectedMoshaf.surahList);
        var byId = (state.chapters && state.chapters.byId) ? state.chapters.byId : {};
        var q = normalizeSearch(state.surahSearch);

        var gs = getGlobalState();
        var activeMoshafId = (gs && gs.mode === 'surah') ? gs.moshafId : null;
        var activeSurahId = (gs && gs.mode === 'surah') ? gs.surahId : null;
        var activePlaying = Boolean(gs && gs.mode === 'surah' && gs.isPlaying);
        var activeLoading = Boolean(gs && gs.mode === 'surah' && gs.status === 'loading');

        var frag = document.createDocumentFragment();
        var renderedCount = 0;

        for (var i = 0; i < surahIds.length; i++) {
            var sid = surahIds[i];
            var ch = byId[sid] || {
                id: sid,
                nameSimple: 'Surah ' + sid,
                nameArabic: '',
                translatedName: '',
                versesCount: 0,
                place: '',
                searchKey: String(sid)
            };

            var isFav = state.favSurahs.indexOf(sid) !== -1;
            if (state.surahFilter === 'fav' && !isFav) continue;
            if (state.surahFilter === 'makkah' && ch.place !== 'makkah') continue;
            if (state.surahFilter === 'madinah' && ch.place !== 'madinah') continue;
            if (q && ch.searchKey.indexOf(q) === -1) continue;

            renderedCount++;
            var isAct = (state.selectedMoshaf.id === activeMoshafId && sid === activeSurahId);
            var primaryName = (state.lang === 'ar' && ch.nameArabic) ? ch.nameArabic : ch.nameSimple;
            var secondaryName = (state.lang === 'ar') ? ch.nameSimple : ch.nameArabic;
            var placeLabel = ch.place === 'makkah' ? dict.makki : (ch.place === 'madinah' ? dict.madani : '');
            var metaParts = [];
            if (placeLabel) metaParts.push(placeLabel);
            if (ch.versesCount > 0) metaParts.push(dict.ayahs.replace('{n}', String(ch.versesCount)));

            var playIcon = (isAct && activeLoading)
                ? 'mdi-loading mdi-spin'
                : ((isAct && activePlaying) ? 'mdi-pause' : 'mdi-play');

            var row = document.createElement('div');
            row.className = 'surah-row' + (isAct ? ' active' : '') + (isAct && activePlaying ? ' is-playing' : '');
            row.setAttribute('data-surah-id', String(sid));
            row.setAttribute('tabindex', '0');

            row.innerHTML =
                '<div class="surah-num">' + (sid < 10 ? '0' + sid : String(sid)) + '</div>' +
                '<div class="surah-info">' +
                '<div class="surah-name-row">' +
                '<span class="surah-primary">' + esc(primaryName) + '</span>' +
                (secondaryName ? '<span class="surah-secondary">' + esc(secondaryName) + '</span>' : '') +
                '</div>' +
                '<div class="surah-meta">' + esc(metaParts.join(' • ')) + '</div>' +
                '</div>' +
                '<div class="surah-actions">' +
                '<span class="playing-eq"><span></span><span></span><span></span></span>' +
                '<button type="button" class="fav-star-btn' + (isFav ? ' is-fav' : '') + '" data-fav-surah="' + sid + '" aria-label="Favorite">' +
                '<i class="mdi ' + (isFav ? 'mdi-star' : 'mdi-star-outline') + '"></i>' +
                '</button>' +
                '<button type="button" class="card-play-btn" aria-label="' + esc(primaryName) + '">' +
                '<i class="mdi ' + playIcon + '"></i>' +
                '</button>' +
                '</div>';

            frag.appendChild(row);
        }

        if (renderedCount === 0) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-book-search-outline"></i>' + esc(dict.noSurahs) + '</div>';
            return;
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    }

    function playSelectedSurah(surahId) {
        if (!state.selectedReciter || !state.selectedMoshaf || !window.Mp3QuranService) return;
        var gr = getGlobalRadio();
        if (!gr || typeof gr.playSurah !== 'function') return;

        var rec = state.selectedReciter;
        var moshaf = state.selectedMoshaf;
        var byId = (state.chapters && state.chapters.byId) ? state.chapters.byId : {};
        var ch = byId[surahId] || null;
        var available = window.Mp3QuranService.parseSurahList(moshaf.surahList);

        var enName = state.recitersEnById[rec.id] || rec.name;
        var arName = state.recitersArById[rec.id] || rec.name;

        gr.playSurah({
            reciterId: rec.id,
            reciterName: enName,
            reciterNameAr: arName,
            moshafId: moshaf.id,
            moshafName: moshaf.name,
            server: moshaf.server,
            availableSurahs: available,
            surahId: surahId,
            surahNameEn: ch ? ch.nameSimple : ('Surah ' + surahId),
            surahNameAr: ch ? ch.nameArabic : '',
            startPositionSec: 0
        });
    }

    function renderMp3CurrentView() {
        if (state.selectedReciter && state.selectedMoshaf) {
            renderReciterDetailHeader();
            syncPrefsStrip();
            renderSurahsList();
        } else {
            renderRecitersDirectory();
        }
    }

    function updateChipGroupActive(containerSelector, attrName, activeValue) {
        var btns = document.querySelectorAll(containerSelector + ' .radio-chip');
        for (var i = 0; i < btns.length; i++) {
            if (btns[i].getAttribute(attrName) === activeValue) btns[i].classList.add('active');
            else btns[i].classList.remove('active');
        }
    }

    function debounce(key, fn, delayMs) {
        if (searchDebounceTimers[key]) clearTimeout(searchDebounceTimers[key]);
        searchDebounceTimers[key] = setTimeout(function () {
            searchDebounceTimers[key] = null;
            fn();
        }, delayMs);
    }

    // ── Event Binding ──
    function bindEvents() {
        var langBtn = document.getElementById('radio-lang-btn');
        if (langBtn) {
            langBtn.addEventListener('click', function () {
                setLanguage(state.lang === 'ar' ? 'en' : 'ar');
            });
        }

        var tabLive = document.getElementById('tab-live-radio');
        var tabMp3 = document.getElementById('tab-mp3quran');
        if (tabLive) tabLive.addEventListener('click', function () { switchTab('live'); });
        if (tabMp3) tabMp3.addEventListener('click', function () { switchTab('mp3'); });

        // Live Radio search, filters & card delegation
        var radioSearch = document.getElementById('radio-search');
        if (radioSearch) {
            radioSearch.addEventListener('input', function () {
                state.radioSearch = radioSearch.value || '';
                debounce('radio', renderStations, 120);
            });
        }
        var radioFilters = document.getElementById('radio-filter-row');
        if (radioFilters) {
            radioFilters.addEventListener('click', function (e) {
                var btn = e.target.closest ? e.target.closest('.radio-chip') : null;
                if (!btn) return;
                state.radioFilter = btn.getAttribute('data-rfilter') || 'all';
                updateChipGroupActive('#radio-filter-row', 'data-rfilter', state.radioFilter);
                renderStations();
            });
        }
        var radioList = document.getElementById('radio-list');
        if (radioList) {
            radioList.addEventListener('click', function (e) {
                var favBtn = e.target.closest ? e.target.closest('[data-fav-station]') : null;
                if (favBtn && window.Mp3QuranService) {
                    e.stopPropagation();
                    window.Mp3QuranService.toggleFavStation(favBtn.getAttribute('data-fav-station'));
                    refreshFavoritesFromStorage();
                    renderStations();
                    return;
                }
                var card = e.target.closest ? e.target.closest('.radio-card') : null;
                if (!card) return;
                var idx = parseInt(card.getAttribute('data-station-index') || '', 10);
                if (!isNaN(idx)) playRadioAtIndex(idx);
            });
            radioList.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    var card = e.target.closest ? e.target.closest('.radio-card') : null;
                    if (card) {
                        e.preventDefault();
                        var idx = parseInt(card.getAttribute('data-station-index') || '', 10);
                        if (!isNaN(idx)) playRadioAtIndex(idx);
                    }
                }
            });
        }

        // MP3Quran Reciters search, refresh, filters & popular strip
        var recSearch = document.getElementById('mp3-reciter-search');
        if (recSearch) {
            recSearch.addEventListener('input', function () {
                state.reciterSearch = recSearch.value || '';
                debounce('reciters', renderRecitersDirectory, 140);
            });
        }
        var refreshBtn = document.getElementById('mp3-refresh-btn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', function () {
                if (!state.mp3Loading) loadMp3Catalog(true);
            });
        }
        var recFilters = document.getElementById('mp3-reciter-filters');
        if (recFilters) {
            recFilters.addEventListener('click', function (e) {
                var btn = e.target.closest ? e.target.closest('.radio-chip') : null;
                if (!btn) return;
                state.reciterFilter = btn.getAttribute('data-mfilter') || 'all';
                updateChipGroupActive('#mp3-reciter-filters', 'data-mfilter', state.reciterFilter);
                renderRecitersDirectory();
            });
        }
        var favStrip = document.getElementById('mp3-favorites-strip');
        if (favStrip) {
            favStrip.addEventListener('click', function (e) {
                var remBtn = e.target.closest ? e.target.closest('[data-remove-fav-reciter]') : null;
                if (remBtn && window.Mp3QuranService) {
                    e.stopPropagation();
                    window.Mp3QuranService.toggleFavReciter(remBtn.getAttribute('data-remove-fav-reciter'));
                    refreshFavoritesFromStorage();
                    renderRecitersDirectory();
                    return;
                }
                var pill = e.target.closest ? e.target.closest('[data-fav-pill-reciter]') : null;
                if (!pill) return;
                var rid = parseInt(pill.getAttribute('data-fav-pill-reciter') || '', 10);
                if (!isNaN(rid)) openReciterDetail(rid, 0);
            });
            favStrip.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    var pill = e.target.closest ? e.target.closest('[data-fav-pill-reciter]') : null;
                    if (pill) {
                        e.preventDefault();
                        var rid = parseInt(pill.getAttribute('data-fav-pill-reciter') || '', 10);
                        if (!isNaN(rid)) openReciterDetail(rid, 0);
                    }
                }
            });
        }

        var popStrip = document.getElementById('mp3-popular-strip');
        if (popStrip) {
            popStrip.addEventListener('click', function (e) {
                var pill = e.target.closest ? e.target.closest('.popular-pill') : null;
                if (!pill) return;
                var rid = parseInt(pill.getAttribute('data-pop-reciter') || '', 10);
                var mid = parseInt(pill.getAttribute('data-pop-moshaf') || '', 10);
                if (!isNaN(rid)) openReciterDetail(rid, isNaN(mid) ? 0 : mid);
            });
        }
        var recList = document.getElementById('mp3-reciters-list');
        if (recList) {
            recList.addEventListener('click', function (e) {
                var favBtn = e.target.closest ? e.target.closest('[data-fav-reciter]') : null;
                if (favBtn && window.Mp3QuranService) {
                    e.stopPropagation();
                    window.Mp3QuranService.toggleFavReciter(favBtn.getAttribute('data-fav-reciter'));
                    refreshFavoritesFromStorage();
                    renderRecitersDirectory();
                    return;
                }
                var card = e.target.closest ? e.target.closest('.reciter-card') : null;
                if (!card) return;
                var rid = parseInt(card.getAttribute('data-reciter-id') || '', 10);
                if (!isNaN(rid)) openReciterDetail(rid, 0);
            });
            recList.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    var card = e.target.closest ? e.target.closest('.reciter-card') : null;
                    if (card) {
                        e.preventDefault();
                        var rid = parseInt(card.getAttribute('data-reciter-id') || '', 10);
                        if (!isNaN(rid)) openReciterDetail(rid, 0);
                    }
                }
            });
        }

        // Reciter Detail controls
        var backBtn = document.getElementById('mp3-back-btn');
        if (backBtn) backBtn.addEventListener('click', closeReciterDetail);

        var detailFav = document.getElementById('mp3-detail-fav-btn');
        if (detailFav) {
            detailFav.addEventListener('click', function () {
                if (!state.selectedReciter || !window.Mp3QuranService) return;
                window.Mp3QuranService.toggleFavReciter(state.selectedReciter.id);
                refreshFavoritesFromStorage();
                renderReciterDetailHeader();
            });
        }

        var moshafSel = document.getElementById('mp3-moshaf-select');
        if (moshafSel) {
            moshafSel.addEventListener('change', function () {
                if (!state.selectedReciter) return;
                var found = findMoshafInReciter(state.selectedReciter, moshafSel.value);
                if (found) {
                    state.selectedMoshaf = found;
                    renderReciterDetailHeader();
                    renderSurahsList();
                }
            });
        }

        // Speed / Repeat / Auto-Advance / Sleep controls
        var speedGrp = document.getElementById('mp3-speed-group');
        if (IS_WEBOS && speedGrp) {
            speedGrp.style.display = 'none';
        }
        var speedSel = document.getElementById('mp3-speed-select');
        if (speedSel && !IS_WEBOS) {
            speedSel.addEventListener('change', function () {
                var gr = getGlobalRadio();
                if (gr && typeof gr.setPlaybackRate === 'function') {
                    gr.setPlaybackRate(parseFloat(speedSel.value));
                }
            });
        }

        var repSel = document.getElementById('mp3-repeat-select');
        if (repSel) {
            repSel.addEventListener('change', function () {
                var gr = getGlobalRadio();
                if (gr && typeof gr.setRepeatTarget === 'function') {
                    gr.setRepeatTarget(parseInt(repSel.value, 10));
                }
            });
        }

        var repDec = document.getElementById('mp3-rep-dec');
        var repInc = document.getElementById('mp3-rep-inc');
        if (repDec) {
            repDec.addEventListener('click', function () {
                var gr = getGlobalRadio();
                if (!gr || typeof gr.setRepeatTarget !== 'function') return;
                var cur = gr.repeatTarget === 0 ? 10 : gr.repeatTarget;
                gr.setRepeatTarget(Math.max(1, cur - 1));
            });
        }
        if (repInc) {
            repInc.addEventListener('click', function () {
                var gr = getGlobalRadio();
                if (!gr || typeof gr.setRepeatTarget !== 'function') return;
                var cur = gr.repeatTarget === 0 ? 1 : gr.repeatTarget;
                gr.setRepeatTarget(Math.min(99, cur + 1));
            });
        }

        var autoBtn = document.getElementById('mp3-autonext-btn');
        if (autoBtn) {
            autoBtn.addEventListener('click', function () {
                var gr = getGlobalRadio();
                if (gr && typeof gr.setAutoAdvance === 'function') {
                    gr.setAutoAdvance(!gr.autoAdvance);
                }
            });
        }

        var sleepSel = document.getElementById('mp3-sleep-select');
        if (sleepSel) {
            sleepSel.addEventListener('change', function () {
                var gr = getGlobalRadio();
                if (!gr || typeof gr.setSleepTimer !== 'function') return;
                var val = sleepSel.value;
                if (val === 'off') gr.setSleepTimer('off', 0);
                else if (val === 'end_of_surah') gr.setSleepTimer('end_of_surah', 0);
                else gr.setSleepTimer('minutes', parseInt(val, 10) || 0);
            });
        }

        // Surah search, filters & row delegation
        var surahSearch = document.getElementById('mp3-surah-search');
        if (surahSearch) {
            surahSearch.addEventListener('input', function () {
                state.surahSearch = surahSearch.value || '';
                debounce('surahs', renderSurahsList, 100);
            });
        }
        var surahFilters = document.getElementById('mp3-surah-filters');
        if (surahFilters) {
            surahFilters.addEventListener('click', function (e) {
                var btn = e.target.closest ? e.target.closest('.radio-chip') : null;
                if (!btn) return;
                state.surahFilter = btn.getAttribute('data-sfilter') || 'all';
                updateChipGroupActive('#mp3-surah-filters', 'data-sfilter', state.surahFilter);
                renderSurahsList();
            });
        }
        var surahList = document.getElementById('mp3-surahs-list');
        if (surahList) {
            surahList.addEventListener('click', function (e) {
                var favBtn = e.target.closest ? e.target.closest('[data-fav-surah]') : null;
                if (favBtn && window.Mp3QuranService) {
                    e.stopPropagation();
                    window.Mp3QuranService.toggleFavSurah(favBtn.getAttribute('data-fav-surah'));
                    refreshFavoritesFromStorage();
                    renderSurahsList();
                    return;
                }
                var row = e.target.closest ? e.target.closest('.surah-row') : null;
                if (!row) return;
                var sid = parseInt(row.getAttribute('data-surah-id') || '', 10);
                if (!isNaN(sid)) playSelectedSurah(sid);
            });
            surahList.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    var row = e.target.closest ? e.target.closest('.surah-row') : null;
                    if (row) {
                        e.preventDefault();
                        var sid = parseInt(row.getAttribute('data-surah-id') || '', 10);
                        if (!isNaN(sid)) playSelectedSurah(sid);
                    }
                }
            });
        }

        // Cross-tab language sync
        window.addEventListener('storage', function (e) {
            if (e.key === LANG_KEY && (e.newValue === 'ar' || e.newValue === 'en')) {
                setLanguage(e.newValue);
            }
        });

        window.addEventListener('pagehide', function () {
            state.isUnloaded = true;
            if (state.stationsAbort) {
                try { state.stationsAbort.abort(); } catch (e) { /* ignore */ }
                state.stationsAbort = null;
            }
            for (var k in searchDebounceTimers) {
                if (Object.prototype.hasOwnProperty.call(searchDebounceTimers, k) && searchDebounceTimers[k]) {
                    clearTimeout(searchDebounceTimers[k]);
                    searchDebounceTimers[k] = null;
                }
            }
        });
    }

    // ── Parent GlobalRadio Event Hook ──
    window.handleGlobalRadioEvent = function (event) {
        if (state.isUnloaded) return;
        renderStations();
        syncPrefsStrip();
        if (state.activeTab === 'mp3') {
            if (state.selectedReciter && state.selectedMoshaf) {
                renderSurahsList();
            } else if (state.reciters.length > 0) {
                renderRecitersDirectory();
            } else {
                renderResumeBanner();
            }
        }
        void event;
    };

    // ── Android Hardware Back Button Hook ──
    window.handleBackButton = function () {
        if (state.activeTab === 'mp3' && state.selectedReciter) {
            return closeReciterDetail();
        }
        return false;
    };

    // ── Init ──
    function initRadioHub() {
        refreshFavoritesFromStorage();
        applyLanguageUI();
        bindEvents();

        // Sync parent GlobalRadio language on open
        var gr = getGlobalRadio();
        if (gr && typeof gr.setLanguage === 'function') {
            gr.setLanguage(state.lang);
        }

        // Load Live Radio channels JSON
        var listEl = document.getElementById('radio-list');
        if (listEl) {
            listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-loading mdi-spin"></i>' + esc(t().loadingStations) + '</div>';
        }
        var stOpts = {};
        if (typeof AbortController !== 'undefined') {
            state.stationsAbort = new AbortController();
            stOpts.signal = state.stationsAbort.signal;
        }
        var stTimer = setTimeout(function () {
            if (state.stationsAbort) {
                try { state.stationsAbort.abort(); } catch (e) { /* ignore */ }
            }
        }, 10000);
        fetch('../data/radio-channels.json', stOpts)
            .then(function (res) {
                clearTimeout(stTimer);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                state.stationsAbort = null;
                if (state.isUnloaded) return;
                state.stations = Array.isArray(data) ? data : [];
                renderStations();
            })
            .catch(function (err) {
                clearTimeout(stTimer);
                state.stationsAbort = null;
                if (state.isUnloaded) return;
                console.error('Radio init error:', err);
                if (listEl) {
                    listEl.innerHTML = '<div class="radio-state-box"><i class="mdi mdi-alert-circle-outline"></i>' + esc(t().errStations) + '</div>';
                }
            });

        // Open MP3Quran tab automatically if a Surah is currently playing or last tab was 'mp3'
        var gs = getGlobalState();
        var savedTab = '';
        try { savedTab = sessionStorage.getItem(TAB_SESSION_KEY) || ''; } catch (e) { savedTab = ''; }

        if (gs && gs.mode === 'surah') {
            switchTab('mp3');
        } else if (gs && gs.mode === 'radio') {
            switchTab('live');
        } else if (savedTab === 'mp3') {
            switchTab('mp3');
        } else {
            switchTab('live');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initRadioHub);
    } else {
        initRadioHub();
    }
})();
