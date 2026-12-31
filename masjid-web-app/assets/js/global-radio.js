/**
 * Global Audio Manager (Live Quran Radio + MP3Quran Surah Player)
 *
 * Lives in index.html so playback persists seamlessly across all page navigations.
 * Manages:
 *  - Mode 'radio': Live Quran radio channels
 *  - Mode 'surah': MP3Quran surah playback with seek, speed, repeat (1..99 / loop),
 *                  auto-advance, sleep timer, resume persistence, and Media Session API
 *  - Zero-overlap docked footer bar (--global-player-offset on #prayers-tables),
 *    expandable controls drawer, and collapsible floating mini pill
 *  - Bilingual English (LTR) / Arabic (RTL) synced via masjid_tt_lang
 *
 * Strict ES5/WebOS compatible (no ?., ??, or Promise.prototype.finally).
 */
(function () {
    'use strict';

    var LANG_KEY = 'masjid_tt_lang';
    var SPEED_KEY = 'masjid_radio_speed';
    var REPEAT_KEY = 'masjid_radio_repeat';
    var AUTONEXT_KEY = 'masjid_radio_autonext';
    var RESUME_KEY = 'masjid_mp3quran_resume';

    var _ua = (navigator.userAgent || '').toLowerCase();
    var IS_WEBOS = Boolean(
        window.isWebOS ||
        /web0s|webos|netcast|lg[\s_-]?browser|webappmanager|\blge\b|dtv_w/.test(_ua) ||
        typeof window.webOSSystem !== 'undefined' ||
        typeof window.PalmSystem !== 'undefined'
    );
    var IS_SMART_TV = Boolean(
        window.isSmartTVBrowser || IS_WEBOS ||
        /tizen|smart[\s_-]?tv|opera tv|hbbtv|large screen|viera|bravia|hisense|vidaa/.test(_ua)
    );
    // Smart TV browsers (LG WebOS, Tizen, NetCast) expose a single hardware audio decoder;
    // preloading a second <audio> element stalls/blocks playback after the first Ayah.
    var USE_DUAL_AUDIO = !IS_SMART_TV;
    // Smart TV browser media pipelines (LG WebOS, etc.) ignore or break non-1x playbackRate.
    var SUPPORTS_PLAYBACK_RATE = !IS_SMART_TV;
    var WEBOS_NEXT_DELAY_MS = 120;

    var SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

    function safeAudioPlay(audioEl, onError) {
        if (typeof window.safeAudioPlay === 'function') {
            window.safeAudioPlay(audioEl, onError);
            return;
        }
        if (!audioEl || typeof audioEl.play !== 'function') return;
        try {
            var p = audioEl.play();
            if (p && typeof p.catch === 'function') {
                p.catch(function (err) {
                    if (typeof onError === 'function') onError(err);
                });
            }
        } catch (err) {
            if (typeof onError === 'function') onError(err);
        }
    }

    var I18N = {
        en: {
            dir: 'ltr',
            live: 'LIVE',
            playing: 'Playing',
            loading: 'Loading...',
            buffering: 'Buffering...',
            paused: 'Paused',
            error: 'Error — tap to retry',
            completed: 'Completed',
            sleepDone: 'Sleep timer finished',
            surahPrefix: 'Surah ',
            speed: 'Speed',
            repeat: 'Repeat Surah',
            repeatOff: 'Off',
            repeatLoop: 'Loop',
            repProgress: 'Rep {cur}/{tot}',
            repLoopCount: 'Rep {cur} · ∞',
            autoNext: 'Auto-Next Surah',
            sleepTimer: 'Sleep Timer',
            sleepOff: 'Off',
            sleepEndSurah: 'End of Surah',
            volume: 'Volume',
            openAudioPage: 'Open Quran Audio',
            openQuranReader: 'Open Quran Reader',
            reciter: 'Reciter',
            repeatAyah: 'Repeat Ayah',
            rangeRecitation: 'Range Recitation',
            stopRange: 'Stop Range',
            ayahProgress: 'Ayah {cur} / {tot}',
            ayahPrefix: 'Ayah ',
            rangeMeta: 'Range {s}–{e} · Set {c}/{t}',
            rangeMetaInf: 'Range {s}–{e} · Set {c} · ∞',
            bismillah: 'Bismillah',
            expand: 'Expand Controls',
            collapse: 'Collapse',
            minimize: 'Minimize',
            restore: 'Show Player Bar',
            close: 'Stop & Close',
            prevSurah: 'Previous Surah',
            nextSurah: 'Next Surah',
            prevAyah: 'Previous Ayah',
            nextAyah: 'Next Ayah',
            playPause: 'Play / Pause',
            back15: '-15s',
            fwd15: '+15s'
        },
        ar: {
            dir: 'rtl',
            live: 'مباشر',
            playing: 'جارٍ التشغيل',
            loading: 'جارٍ التحميل...',
            buffering: 'جارٍ التخزين...',
            paused: 'متوقف مؤقتاً',
            error: 'خطأ — اضغط للمحاولة',
            completed: 'اكتملت التلاوة',
            sleepDone: 'انتهى مؤقت النوم',
            surahPrefix: 'سورة ',
            speed: 'السرعة',
            repeat: 'تكرار السورة',
            repeatOff: 'إيقاف',
            repeatLoop: 'مستمر',
            repProgress: 'تكرار {cur}/{tot}',
            repLoopCount: 'تكرار {cur} · ∞',
            autoNext: 'السورة التالية تلقائياً',
            sleepTimer: 'مؤقت النوم',
            sleepOff: 'إيقاف',
            sleepEndSurah: 'نهاية السورة',
            volume: 'الصوت',
            openAudioPage: 'فتح الإذاعة والتلاوات',
            openQuranReader: 'فتح المصحف',
            reciter: 'القارئ',
            repeatAyah: 'تكرار الآية',
            rangeRecitation: 'تكرار نطاق آيات',
            stopRange: 'إيقاف النطاق',
            ayahProgress: 'آية {cur} / {tot}',
            ayahPrefix: 'آية ',
            rangeMeta: 'نطاق {s}–{e} · دورة {c}/{t}',
            rangeMetaInf: 'نطاق {s}–{e} · دورة {c} · ∞',
            bismillah: 'البسملة',
            expand: 'توسيع التحكم',
            collapse: 'طي',
            minimize: 'تصغير',
            restore: 'إظهار المشغل',
            close: 'إيقاف وإغلاق',
            prevSurah: 'السورة السابقة',
            nextSurah: 'السورة التالية',
            prevAyah: 'الآية السابقة',
            nextAyah: 'الآية التالية',
            playPause: 'تشغيل / إيقاف',
            back15: '15- ث',
            fwd15: '15+ ث'
        }
    };

    var chaptersMap = null;
    var chaptersPromise = null;

    function loadChaptersIfNeeded() {
        if (chaptersMap) return Promise.resolve(chaptersMap);
        if (chaptersPromise) return chaptersPromise;
        chaptersPromise = fetch('assets/data/quran-chapters.json')
            .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function (json) {
                var arr = (json && Array.isArray(json.chapters)) ? json.chapters : [];
                var map = {};
                for (var i = 0; i < arr.length; i++) {
                    var c = arr[i];
                    if (c && c.id) {
                        map[c.id] = {
                            en: String(c.name_simple || ('Surah ' + c.id)),
                            ar: String(c.name_arabic || '')
                        };
                    }
                }
                chaptersMap = map;
                chaptersPromise = null;
                return map;
            })
            .catch(function () {
                chaptersPromise = null;
                return {};
            });
        return chaptersPromise;
    }

    function loadLang() {
        try {
            var s = localStorage.getItem(LANG_KEY);
            if (s === 'ar' || s === 'en') return s;
        } catch (e) { /* ignore */ }
        return 'en';
    }

    function loadSavedSpeed() {
        if (!SUPPORTS_PLAYBACK_RATE) return 1;
        try {
            var v = parseFloat(localStorage.getItem(SPEED_KEY) || '1');
            if (isFinite(v) && v >= 0.5 && v <= 2.0) return v;
        } catch (e) { /* ignore */ }
        return 1;
    }

    function loadSavedRepeat() {
        try {
            var raw = localStorage.getItem(REPEAT_KEY);
            if (raw === null) return 1;
            var v = parseInt(raw, 10);
            if (!isNaN(v) && v >= 0 && v <= 99) return v;
        } catch (e) { /* ignore */ }
        return 1;
    }

    function loadSavedAutoNext() {
        try {
            var raw = localStorage.getItem(AUTONEXT_KEY);
            if (raw === 'false') return false;
        } catch (e) { /* ignore */ }
        return true;
    }

    function pad2(n) {
        var x = Math.floor(Math.max(0, n));
        return x < 10 ? '0' + x : String(x);
    }

    function pad3(n) {
        var s = String(parseInt(n, 10) || 0);
        if (s.length === 1) return '00' + s;
        if (s.length === 2) return '0' + s;
        return s;
    }

    function formatClock(sec) {
        if (!isFinite(sec) || sec < 0) return '0:00';
        var total = Math.floor(sec);
        var h = Math.floor(total / 3600);
        var m = Math.floor((total % 3600) / 60);
        var s = total % 60;
        if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
        return m + ':' + pad2(s);
    }

    var FETCH_TIMEOUT_MS = 10000;

    function normalizeHttps(raw) {
        if (!raw || typeof raw !== 'string') return '';
        var u = raw.trim();
        if (u.indexOf('http://') === 0) u = 'https://' + u.substring(7);
        if (u.indexOf('https://') !== 0) return '';
        if (/[\u0000-\u001F\s]/.test(u)) return '';
        try {
            if (typeof URL !== 'undefined') {
                var parsed = new URL(u);
                if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
                    return '';
                }
                u = parsed.origin + parsed.pathname;
            }
        } catch (e) {
            return '';
        }
        if (u.charAt(u.length - 1) !== '/') u += '/';
        return u;
    }

    function isSafeAudioUrl(raw) {
        if (!raw || typeof raw !== 'string') return false;
        var u = raw.trim();
        if (!u || /[\u0000-\u001F\s]/.test(u)) return false;
        if (u.indexOf('https://') !== 0 && u.indexOf('http://') !== 0) return false;
        try {
            if (typeof URL !== 'undefined') {
                var parsed = new URL(u);
                if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname || parsed.username || parsed.password) {
                    return false;
                }
            }
        } catch (e) {
            return false;
        }
        return true;
    }

    function isSafeAssetOrHttpUrl(raw) {
        if (!raw || typeof raw !== 'string') return false;
        var u = raw.trim();
        if (!u || /[\u0000-\u001F]/.test(u)) return false;
        if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0) {
            return isSafeAudioUrl(u);
        }
        // Safe relative path (no scheme ':', no protocol-relative '//', no traversal '..' outside assets)
        if (u.indexOf(':') !== -1 || u.indexOf('//') === 0) return false;
        return true;
    }

    function resolveSafeQuranAudioUrl(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') return '';
        var s = rawUrl.trim();
        var candidate = '';
        if (s.indexOf('https://') === 0 || s.indexOf('http://') === 0) {
            candidate = s;
        } else if (s.indexOf('//') === 0) {
            candidate = 'https:' + s;
        } else {
            candidate = 'https://verses.quran.com/' + s.replace(/^\/+/, '');
        }
        return isSafeAudioUrl(candidate) ? candidate : '';
    }

    function fetchJsonWithTimeout(url, timeoutMs) {
        var ms = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : FETCH_TIMEOUT_MS;
        var opts = {};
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
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            }).then(function (json) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(json);
            }, function (err) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(err);
            });
        });
    }

    var GlobalRadio = {
        audio: null,
        bufferAudio: null,
        playerBar: null,
        drawer: null,
        drawerBackdrop: null,
        miniPill: null,

        // Backward-compatible properties read by legacy callers
        currentStationIndex: -1,
        previousVolume: 1,

        // Unified state
        lang: loadLang(),
        mode: 'idle',           // 'idle' | 'radio' | 'surah' | 'quran_verse'
        status: 'idle',         // 'idle' | 'loading' | 'playing' | 'paused' | 'error' | 'completed'
        barState: 'hidden',     // 'hidden' | 'docked' | 'expanded' | 'minimized'
        station: null,

        // MP3Quran Surah state
        reciterId: null,
        reciterName: '',
        reciterNameAr: '',
        moshafId: null,
        moshafName: '',
        server: '',
        availableSurahs: [],
        surahId: null,
        surahNameEn: '',
        surahNameAr: '',
        pendingSeekSec: 0,

        // Quran Reader Verse-by-Verse state (Mode 3: 'quran_verse')
        qChapterId: null,
        qChapterNameEn: '',
        qChapterNameAr: '',
        qReciterId: null,
        qReciterName: '',
        qReciterNameAr: '',
        qRecitersList: [],
        qAudioFiles: [],        // [{ verseKey, url }]
        qBismillahUrl: '',
        qIsBismillah: false,
        qIndex: -1,
        qRange: {
            active: false,
            startIndex: 0,
            endIndex: 0,
            setTarget: 1,       // 0 = unlimited
            currentSet: 1
        },
        pendingOpenRange: false,

        // Controls
        supportsPlaybackRate: SUPPORTS_PLAYBACK_RATE,
        playbackRate: loadSavedSpeed(),
        repeatTarget: loadSavedRepeat(),   // 1 = off, 0 = loop, 2..99 = count
        repeatCurrent: 1,
        autoAdvance: loadSavedAutoNext(),

        // Sleep timer
        sleepMode: 'off',       // 'off' | 'minutes' | 'end_of_surah'
        sleepEndTimeMs: 0,
        _sleepInterval: null,

        // Internal bookkeeping
        _isSeeking: false,
        _lastResumeSaveMs: 0,
        _resizeObs: null,
        _opSeq: 0,
        _webosNextTimer: null,

        t: function () {
            return I18N[this.lang] || I18N.en;
        },

        init: function () {
            this.audio = document.getElementById('global-radio-player');
            var rawBufferEl = document.getElementById('global-radio-buffer');
            if (USE_DUAL_AUDIO) {
                this.bufferAudio = rawBufferEl;
            } else {
                this.bufferAudio = null;
                if (rawBufferEl && rawBufferEl.parentNode) {
                    rawBufferEl.parentNode.removeChild(rawBufferEl);
                }
            }
            this.playerBar = document.getElementById('global-player-bar');
            this.drawer = document.getElementById('gp-drawer');
            this.drawerBackdrop = document.getElementById('gp-drawer-backdrop');
            this.miniPill = document.getElementById('gp-mini-pill');

            if (!this.audio || !this.playerBar) return;

            if (!SUPPORTS_PLAYBACK_RATE) {
                var speedSec = document.getElementById('gp-speed-section');
                if (speedSec) speedSec.style.display = 'none';
            }

            this.setupListeners();
            this.applyLanguageUI();
            this.syncVolumeUI(this.audio.volume);
            this.renderControlsState();
            this.updateDockOffset();
        },

        bindAudioElEvents: function (el) {
            if (!el) return;
            var self = this;

            el.addEventListener('loadstart', function () {
                if (this !== self.audio || self.mode === 'idle') return;
                self.status = 'loading';
                self.updateStatusUI();
                self.notifyIframe('loading');
            });

            el.addEventListener('loadedmetadata', function () {
                if (this !== self.audio) return;
                self.applyAudioRate();
                if (self.mode === 'surah' && self.pendingSeekSec > 0 && isFinite(self.audio.duration)) {
                    var target = Math.min(self.pendingSeekSec, Math.max(0, self.audio.duration - 2));
                    if (target > 0) {
                        try { self.audio.currentTime = target; } catch (e) { /* ignore */ }
                    }
                    self.pendingSeekSec = 0;
                }
                self.updateProgressUI();
                self.updateMediaSessionPosition();
            });

            el.addEventListener('playing', function () {
                if (this !== self.audio) return;
                self.applyAudioRate();
                self.status = 'playing';
                self.updateStatusUI();
                self.updateMediaSession();
                self.updateMediaSessionPosition();
                self.notifyIframe('playing');
                if (self.mode !== 'quran_verse') {
                    self.notifyExternalAudioStarted();
                }
            });

            el.addEventListener('waiting', function () {
                if (this !== self.audio || self.mode === 'idle') return;
                self.status = 'loading';
                self.updateStatusUI(self.t().buffering);
            });

            el.addEventListener('pause', function () {
                if (this !== self.audio || self.mode === 'idle') return;
                if (self.status !== 'error' && self.status !== 'completed') {
                    self.status = 'paused';
                }
                self.saveResume(true);
                self.updateStatusUI();
                self.notifyIframe('pause');
            });

            el.addEventListener('error', function () {
                if (this !== self.audio || self.mode === 'idle' || !self.audio.getAttribute('src')) return;
                self.status = 'error';
                self.updateStatusUI();
                self.notifyIframe('error');
            });

            el.addEventListener('timeupdate', function () {
                if (this !== self.audio) return;
                if (self.mode === 'surah') {
                    if (!self._isSeeking) {
                        self.updateProgressUI();
                    }
                    self.saveResume(false);
                }
            });

            el.addEventListener('ended', function () {
                if (this !== self.audio) return;
                if (self.mode === 'surah') {
                    self.handleSurahEnded();
                } else if (self.mode === 'quran_verse') {
                    self.handleQuranVerseEnded();
                }
            });
        },

        setupListeners: function () {
            var self = this;

            this.bindAudioElEvents(this.audio);
            this.bindAudioElEvents(this.bufferAudio);

            // Quran Reader reciter switcher inside drawer
            var qRecSel = document.getElementById('gp-quran-reciter-select');
            if (qRecSel) {
                qRecSel.addEventListener('change', function () {
                    self.switchQuranReciter(qRecSel.value);
                });
            }

            // Seek slider
            var seekSlider = document.getElementById('gp-seek-slider');
            if (seekSlider) {
                seekSlider.addEventListener('input', function () {
                    self._isSeeking = true;
                    var pctVal = Math.max(0, Math.min(100, parseFloat(seekSlider.value) / 10));
                    seekSlider.style.setProperty('--gp-fill', pctVal.toFixed(2) + '%');
                    var dur = self.audio.duration;
                    if (isFinite(dur) && dur > 0) {
                        var previewSec = (parseFloat(seekSlider.value) / 1000) * dur;
                        var curEl = document.getElementById('gp-time-cur');
                        if (curEl) curEl.textContent = formatClock(previewSec);
                    }
                });
                seekSlider.addEventListener('change', function () {
                    self._isSeeking = false;
                    self.seekToRatio(parseFloat(seekSlider.value) / 1000);
                });
            }

            // Volume sliders (docked + drawer)
            var volSliders = document.querySelectorAll('.gp-vol-slider');
            for (var i = 0; i < volSliders.length; i++) {
                (function (sl) {
                    sl.addEventListener('input', function (e) {
                        var vol = parseFloat(e.target.value);
                        if (!isFinite(vol)) return;
                        self.audio.volume = Math.max(0, Math.min(1, vol));
                        self.syncVolumeUI(self.audio.volume);
                    });
                })(volSliders[i]);
            }

            // Custom repeat stepper buttons
            var repDec = document.getElementById('gp-rep-dec');
            var repInc = document.getElementById('gp-rep-inc');
            if (repDec) {
                repDec.addEventListener('click', function () {
                    var cur = self.repeatTarget === 0 ? 10 : self.repeatTarget;
                    self.setRepeatTarget(Math.max(1, cur - 1));
                });
            }
            if (repInc) {
                repInc.addEventListener('click', function () {
                    var cur = self.repeatTarget === 0 ? 1 : self.repeatTarget;
                    self.setRepeatTarget(Math.min(99, cur + 1));
                });
            }

            // Keyboard Escape collapses expanded drawer or quick reciter menu
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') {
                    self.closeQuickReciterMenu();
                    if (self.barState === 'expanded') {
                        self.collapseDrawer();
                    }
                }
            });

            // Click outside closes quick reciter menu
            document.addEventListener('click', function (e) {
                var menu = document.getElementById('gp-quick-reciter-menu');
                if (menu && menu.classList.contains('open')) {
                    var target = e.target;
                    var insideMenu = menu.contains(target);
                    var btn = document.getElementById('gp-bar-reciter-btn');
                    var insideBtn = btn && btn.contains(target);
                    if (!insideMenu && !insideBtn) {
                        self.closeQuickReciterMenu();
                    }
                }
            });

            // Language cross-window sync
            window.addEventListener('storage', function (e) {
                if (e.key === LANG_KEY && (e.newValue === 'ar' || e.newValue === 'en')) {
                    self.setLanguage(e.newValue);
                }
            });

            // Keep dock offset accurate on orientation / resize
            window.addEventListener('resize', function () {
                self.updateDockOffset();
            });
            if (typeof ResizeObserver !== 'undefined') {
                try {
                    self._resizeObs = new ResizeObserver(function () {
                        self.updateDockOffset();
                    });
                    self._resizeObs.observe(this.playerBar);
                } catch (e) { /* ignore */ }
            }

            // Save exact position before unload
            window.addEventListener('pagehide', function () {
                self.saveResume(true);
                self.clearPendingPlaybackOps();
                if (self._sleepInterval) {
                    clearInterval(self._sleepInterval);
                    self._sleepInterval = null;
                }
            });

            this.setupMediaSessionHandlers();
        },

        setupMediaSessionHandlers: function () {
            if (!('mediaSession' in navigator)) return;
            var self = this;
            var safeHandler = function (action, fn) {
                try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) { /* unsupported */ }
            };
            safeHandler('play', function () {
                if (self.audio && self.audio.paused) self.togglePlayback();
            });
            safeHandler('pause', function () {
                if (self.audio && !self.audio.paused) self.togglePlayback();
            });
            safeHandler('stop', function () { self.closeRadio(); });
            safeHandler('previoustrack', function () {
                self.prevTrack();
            });
            safeHandler('nexttrack', function () {
                self.nextTrack();
            });
            safeHandler('seekbackward', function (details) {
                if (self.mode === 'surah') self.seekBy(-(details && details.seekOffset ? details.seekOffset : 15));
            });
            safeHandler('seekforward', function (details) {
                if (self.mode === 'surah') self.seekBy(details && details.seekOffset ? details.seekOffset : 15);
            });
            safeHandler('seekto', function (details) {
                if (self.mode === 'surah' && details && isFinite(details.seekTime) && self.audio) {
                    try { self.audio.currentTime = details.seekTime; } catch (e) { /* ignore */ }
                    self.updateProgressUI();
                    self.updateMediaSessionPosition();
                }
            });
        },

        updateMediaSession: function () {
            if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
            try {
                var cfg = (typeof APP_CONFIG !== 'undefined') ? APP_CONFIG : null;
                var album = (cfg && cfg.masjidName) ? cfg.masjidName : 'Masjid Quran Audio';
                var title = this.getDisplayTitle();
                var artist = this.getDisplaySubtitle();
                var artworkSrc = (this.mode === 'radio' && this.station && this.station.logo)
                    ? this.station.logo
                    : 'assets/icons/icon_x192.png';
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: title,
                    artist: artist,
                    album: album,
                    artwork: [{ src: artworkSrc, sizes: '192x192', type: 'image/png' }]
                });
                navigator.mediaSession.playbackState = (this.audio && !this.audio.paused) ? 'playing' : 'paused';
            } catch (e) { /* ignore */ }
        },

        updateMediaSessionPosition: function () {
            if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
            if (this.mode !== 'surah' || !this.audio) return;
            var dur = this.audio.duration;
            var cur = this.audio.currentTime;
            if (!isFinite(dur) || dur <= 0 || !isFinite(cur) || cur < 0) return;
            try {
                navigator.mediaSession.setPositionState({
                    duration: dur,
                    playbackRate: this.audio.playbackRate || 1,
                    position: Math.min(cur, dur)
                });
            } catch (e) { /* ignore */ }
        },

        applyAudioRate: function () {
            if (!this.audio || !SUPPORTS_PLAYBACK_RATE) return;
            var rate = (this.mode === 'surah' || this.mode === 'quran_verse') ? this.playbackRate : 1;
            try {
                if (this.audio.playbackRate !== rate) {
                    this.audio.playbackRate = rate;
                }
            } catch (e) { /* ignore */ }
        },

        clearPendingPlaybackOps: function () {
            if (this._webosNextTimer) {
                clearTimeout(this._webosNextTimer);
                this._webosNextTimer = null;
            }
        },

        // ── Mode 1: Live Radio Playback (backward-compatible) ──
        playStation: function (index, station) {
            if (!station || !station.url) return;

            if (this.mode === 'radio' && this.currentStationIndex === index) {
                this.togglePlayback();
                return;
            }

            // Validate URL scheme (allow https://, and http:// only for radiojar native workaround)
            var rawUrl = String(station.url).trim();
            if (!isSafeAudioUrl(rawUrl)) {
                console.warn('GlobalRadio: rejected unsafe station URL');
                return;
            }

            this._opSeq++;
            this.saveResume(true);
            this.resetAudioElement(!USE_DUAL_AUDIO);

            var rawLogo = String(station.logo || '').trim();
            var safeLogo = isSafeAssetOrHttpUrl(rawLogo) ? rawLogo : 'assets/icons/favicon.png';

            this.mode = 'radio';
            this.currentStationIndex = index;
            this.station = {
                name: String(station.name || ''),
                nameAr: String(station.nameAr || ''),
                location: String(station.location || ''),
                locationAr: String(station.locationAr || ''),
                url: rawUrl,
                logo: safeLogo
            };
            this.status = 'loading';
            this.pendingSeekSec = 0;

            if (this.sleepMode === 'end_of_surah') {
                this.setSleepTimer('off', 0);
            }

            // Workaround for Android MediaPlayer: HTTP redirects from HTTPS are blocked for radiojar.com
            var streamUrl = rawUrl;
            if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && streamUrl.indexOf('radiojar.com') !== -1) {
                streamUrl = streamUrl.replace('https://', 'http://');
            }

            this.showDocked();
            this.renderTrackInfo();
            this.renderControlsState();
            this.updateStatusUI();

            var self = this;
            var reqSeq = this._opSeq;
            if (SUPPORTS_PLAYBACK_RATE) {
                try { this.audio.playbackRate = 1; } catch (e) { /* ignore */ }
            }
            this.audio.src = streamUrl;
            safeAudioPlay(this.audio, function (err) {
                if (self._opSeq !== reqSeq || self.mode === 'idle') return;
                console.error('Radio playback failed:', err);
                self.status = 'error';
                self.updateStatusUI();
                self.notifyIframe('error');
            });

            this.notifyIframe('state');
        },

        // ── Mode 2: MP3Quran Surah Playback ──
        playSurah: function (opts) {
            if (!opts || !opts.server || !opts.surahId) return;
            var srv = normalizeHttps(opts.server);
            var surahNum = parseInt(opts.surahId, 10);
            if (!srv || isNaN(surahNum) || surahNum < 1 || surahNum > 114) {
                console.warn('GlobalRadio: invalid surah playback payload');
                return;
            }

            // If tapping the exact same active surah of the same moshaf without explicit seek, toggle play/pause
            if (
                this.mode === 'surah' &&
                this.moshafId === opts.moshafId &&
                this.surahId === surahNum &&
                !(opts.startPositionSec > 0) &&
                !opts.forceRestart
            ) {
                this.togglePlayback();
                return;
            }

            this._opSeq++;
            this.resetAudioElement(!USE_DUAL_AUDIO);

            this.mode = 'surah';
            this.currentStationIndex = -1;
            this.station = null;

            this.reciterId = parseInt(opts.reciterId, 10) || 0;
            this.reciterName = String(opts.reciterName || '');
            this.reciterNameAr = String(opts.reciterNameAr || opts.reciterName || '');
            this.moshafId = parseInt(opts.moshafId, 10) || 0;
            this.moshafName = String(opts.moshafName || '');
            this.server = srv;
            this.availableSurahs = Array.isArray(opts.availableSurahs) && opts.availableSurahs.length > 0
                ? opts.availableSurahs.slice()
                : [surahNum];
            this.surahId = surahNum;
            this.surahNameEn = String(opts.surahNameEn || ('Surah ' + surahNum));
            this.surahNameAr = String(opts.surahNameAr || '');
            this.repeatCurrent = 1;
            this.pendingSeekSec = (typeof opts.startPositionSec === 'number' && opts.startPositionSec > 0)
                ? opts.startPositionSec
                : 0;
            this.status = 'loading';

            var mp3Url = srv + pad3(surahNum) + '.mp3';

            if (this.barState === 'hidden') {
                this.showDocked();
            } else {
                this.updateDockOffset();
            }

            this.renderTrackInfo();
            this.renderControlsState();
            this.updateProgressUI();
            this.updateStatusUI();

            var self = this;
            var reqSeq = this._opSeq;
            this.audio.src = mp3Url;
            this.applyAudioRate();
            safeAudioPlay(this.audio, function (err) {
                if (self._opSeq !== reqSeq || self.mode === 'idle') return;
                console.error('Surah playback failed:', err);
                self.status = 'error';
                self.updateStatusUI();
                self.notifyIframe('error');
            });

            this.saveResume(true);
            this.notifyIframe('state');
        },

        replayCurrentSurah: function () {
            var self = this;
            var expectedSeq = this._opSeq;
            var doReplay = function () {
                if (self._opSeq !== expectedSeq || self.mode !== 'surah' || !self.audio) return;
                try { self.audio.currentTime = 0; } catch (e) { /* ignore */ }
                self.applyAudioRate();
                safeAudioPlay(self.audio, function () {
                    if (self._opSeq !== expectedSeq || self.mode !== 'surah') return;
                    self.status = 'error';
                    self.updateStatusUI();
                });
            };
            if (!USE_DUAL_AUDIO) {
                this.clearPendingPlaybackOps();
                this._webosNextTimer = setTimeout(function () {
                    self._webosNextTimer = null;
                    doReplay();
                }, WEBOS_NEXT_DELAY_MS);
            } else {
                doReplay();
            }
        },

        handleSurahEnded: function () {
            // Sleep timer: stop cleanly at end of current surah
            if (this.sleepMode === 'end_of_surah') {
                this.setSleepTimer('off', 0);
                this.status = 'paused';
                this.updateStatusUI(this.t().sleepDone);
                this.saveResume(true);
                this.notifyIframe('pause');
                return;
            }

            // Infinite repeat
            if (this.repeatTarget === 0) {
                this.repeatCurrent++;
                this.renderTrackInfo();
                this.renderControlsState();
                this.replayCurrentSurah();
                this.notifyIframe('state');
                return;
            }

            // Finite repeat count (2..99)
            if (this.repeatCurrent < this.repeatTarget) {
                this.repeatCurrent++;
                this.renderTrackInfo();
                this.renderControlsState();
                this.replayCurrentSurah();
                this.notifyIframe('state');
                return;
            }

            // Auto-advance to next available surah
            if (this.autoAdvance) {
                var moved = this.stepSurah(1, true);
                if (moved) return;
            }

            // Finished cleanly
            this.repeatCurrent = 1;
            this.status = 'completed';
            this.updateStatusUI();
            this.renderControlsState();
            this.notifyIframe('pause');
        },

        stepSurah: function (delta, fromAutoAdvance) {
            if (this.mode !== 'surah' || !this.availableSurahs || this.availableSurahs.length === 0) return false;
            var idx = this.availableSurahs.indexOf(this.surahId);
            if (idx === -1) return false;
            var nextIdx = idx + delta;
            if (nextIdx < 0 || nextIdx >= this.availableSurahs.length) return false;

            var nextSurahId = this.availableSurahs[nextIdx];
            var self = this;
            var expectedSeq = this._opSeq;
            loadChaptersIfNeeded().then(function (map) {
                if (self._opSeq !== expectedSeq || self.mode !== 'surah') return;
                var ch = (map && Object.prototype.hasOwnProperty.call(map, nextSurahId)) ? map[nextSurahId] : null;
                self.playSurah({
                    reciterId: self.reciterId,
                    reciterName: self.reciterName,
                    reciterNameAr: self.reciterNameAr,
                    moshafId: self.moshafId,
                    moshafName: self.moshafName,
                    server: self.server,
                    availableSurahs: self.availableSurahs,
                    surahId: nextSurahId,
                    surahNameEn: ch ? ch.en : ('Surah ' + nextSurahId),
                    surahNameAr: ch ? ch.ar : '',
                    startPositionSec: 0,
                    forceRestart: true
                });
            });
            return true;
        },

        nextSurah: function () {
            this.stepSurah(1, false);
        },

        prevSurah: function () {
            // If >4 seconds into surah, restart current surah; otherwise go to previous
            if (this.mode === 'surah' && this.audio && this.audio.currentTime > 4) {
                try { this.audio.currentTime = 0; } catch (e) { /* ignore */ }
                this.updateProgressUI();
                this.updateMediaSessionPosition();
                return;
            }
            this.stepSurah(-1, false);
        },

        // ── Mode 3: Quran Reader Verse-by-Verse Playback ──
        playQuranVerses: function (opts) {
            if (!opts || !Array.isArray(opts.audioFiles) || opts.audioFiles.length === 0) return;

            var sanitizedFiles = [];
            for (var fi = 0; fi < opts.audioFiles.length; fi++) {
                var af = opts.audioFiles[fi];
                if (!af || !af.url) continue;
                var cleanUrl = isSafeAudioUrl(String(af.url)) ? String(af.url).trim() : resolveSafeQuranAudioUrl(String(af.url));
                if (!cleanUrl) continue;
                sanitizedFiles.push({
                    verseKey: String(af.verseKey || ''),
                    url: cleanUrl
                });
            }
            if (sanitizedFiles.length === 0) return;

            this._opSeq++;
            this.saveResume(true);
            this.resetAudioElement(!USE_DUAL_AUDIO);

            this.mode = 'quran_verse';
            this.currentStationIndex = -1;
            this.station = null;

            var chapNum = parseInt(opts.chapterId, 10);
            this.qChapterId = (!isNaN(chapNum) && chapNum >= 1 && chapNum <= 114) ? chapNum : 1;
            this.qChapterNameEn = String(opts.chapterNameEn || ('Surah ' + this.qChapterId));
            this.qChapterNameAr = String(opts.chapterNameAr || '');
            var rawRecId = String(opts.reciterId || '7').trim();
            this.qReciterId = /^\d+$/.test(rawRecId) ? rawRecId : '7';
            this.qReciterName = String(opts.reciterName || '');
            this.qReciterNameAr = String(opts.reciterNameAr || '');
            if (Array.isArray(opts.recitersList) && opts.recitersList.length > 0) {
                this.qRecitersList = opts.recitersList.slice();
                this.populateQuranReciterSelect();
            }
            this.qAudioFiles = sanitizedFiles;
            var rawBismUrl = String(opts.bismillahUrl || '').trim();
            this.qBismillahUrl = rawBismUrl ? (isSafeAudioUrl(rawBismUrl) ? rawBismUrl : resolveSafeQuranAudioUrl(rawBismUrl)) : '';
            this.qIsBismillah = Boolean(opts.playBismillahFirst && this.qBismillahUrl);

            if (SUPPORTS_PLAYBACK_RATE && typeof opts.playbackRate === 'number' && isFinite(opts.playbackRate)) {
                this.playbackRate = opts.playbackRate;
            } else if (!SUPPORTS_PLAYBACK_RATE) {
                this.playbackRate = 1;
            }
            if (typeof opts.ayahRepeatTarget === 'number' && !isNaN(opts.ayahRepeatTarget)) {
                this.repeatTarget = opts.ayahRepeatTarget;
            }
            if (typeof opts.continueNextSurah === 'boolean') {
                this.autoAdvance = opts.continueNextSurah;
            }

            if (opts.range && opts.range.active) {
                this.qRange = {
                    active: true,
                    startIndex: Math.max(0, parseInt(opts.range.startIndex, 10) || 0),
                    endIndex: Math.min(this.qAudioFiles.length - 1, parseInt(opts.range.endIndex, 10) || 0),
                    setTarget: parseInt(opts.range.setTarget, 10) || 0,
                    currentSet: 1
                };
            } else {
                this.qRange = { active: false, startIndex: 0, endIndex: 0, setTarget: 1, currentSet: 1 };
            }

            var startIdx = (typeof opts.startIndex === 'number' && opts.startIndex >= 0 && opts.startIndex < this.qAudioFiles.length)
                ? opts.startIndex
                : (this.qRange.active ? this.qRange.startIndex : 0);

            this.qIndex = startIdx;
            this.repeatCurrent = 1;

            if (this.barState === 'hidden') {
                this.showDocked();
            } else {
                this.updateDockOffset();
            }

            if (this.qIsBismillah) {
                this.playQuranUrl(this.qBismillahUrl, false);
            } else {
                this.playQuranVerseAt(startIdx, false);
            }
        },

        clearBufferAudio: function () {
            if (!this.bufferAudio) return;
            this.bufferAudio.pause();
            if (this.bufferAudio.getAttribute('src') || this.bufferAudio.getAttribute('data-preloaded-url')) {
                this.bufferAudio.removeAttribute('src');
                this.bufferAudio.removeAttribute('data-preloaded-url');
                this.bufferAudio.preload = 'none';
                try { this.bufferAudio.load(); } catch (e) { /* ignore */ }
            } else {
                this.bufferAudio.preload = 'none';
            }
        },

        playQuranUrl: function (url, allowSwap) {
            if (!url || !this.audio || !isSafeAudioUrl(url)) return;
            var self = this;
            var vol = this.audio.volume;
            var wasMuted = Boolean(this.audio.muted);

            this.clearPendingPlaybackOps();

            if (USE_DUAL_AUDIO && allowSwap && this.bufferAudio && this.bufferAudio.getAttribute('data-preloaded-url') === url) {
                var oldActive = this.audio;
                this.audio = this.bufferAudio;
                this.bufferAudio = oldActive;
                this.audio.volume = vol;
                this.audio.muted = wasMuted;
                this.audio.removeAttribute('data-preloaded-url');
                // Release decoded audio buffer on the retired element immediately
                this.clearBufferAudio();
            } else {
                // Single-decoder Smart TVs (LG WebOS / Tizen): avoid calling removeAttribute('src') + load()
                // synchronously right before assigning the next src — on webOS GStreamer, async teardown from
                // the empty load() can fire mid-playback and stop the newly started Ayah after < 1 second.
                if (!this.audio.paused && !this.audio.ended) {
                    this.audio.pause();
                }
                this.audio.removeAttribute('data-preloaded-url');
                this.audio.src = url;
                if (USE_DUAL_AUDIO) {
                    this.clearBufferAudio();
                }
            }

            this.status = 'loading';
            this.applyAudioRate();
            this.renderTrackInfo();
            this.renderControlsState();
            this.updateProgressUI();
            this.updateStatusUI();

            var reqSeq = this._opSeq;
            safeAudioPlay(this.audio, function (err) {
                if (self._opSeq !== reqSeq || self.mode === 'idle') return;
                console.error('Quran verse playback failed:', err);
                self.status = 'error';
                self.updateStatusUI();
                self.notifyIframe('error');
            });

            this.notifyQuranEvent('verseChange');
        },

        preloadNextQuranVerse: function (currentIndex) {
            // Smart TVs (LG WebOS / Tizen): never preload a 2nd <audio> or issue concurrent media fetches
            if (!USE_DUAL_AUDIO || !this.bufferAudio) return;
            if (!this.qAudioFiles || this.qAudioFiles.length === 0) return;
            var nextIdx = currentIndex + 1;
            if (this.qRange.active) {
                if (currentIndex < this.qRange.endIndex) {
                    nextIdx = currentIndex + 1;
                } else if (this.qRange.setTarget === 0 || this.qRange.currentSet < this.qRange.setTarget) {
                    nextIdx = this.qRange.startIndex;
                } else {
                    this.clearBufferAudio();
                    return;
                }
            }

            if (nextIdx >= 0 && nextIdx < this.qAudioFiles.length) {
                var nextUrl = this.qAudioFiles[nextIdx] && this.qAudioFiles[nextIdx].url;
                if (!nextUrl || !isSafeAudioUrl(nextUrl)) return;

                if (this.bufferAudio.getAttribute('data-preloaded-url') !== nextUrl) {
                    this.bufferAudio.setAttribute('data-preloaded-url', nextUrl);
                    this.bufferAudio.src = nextUrl;
                    this.bufferAudio.preload = 'auto';
                    try { this.bufferAudio.load(); } catch (e) { /* ignore */ }
                }
            } else {
                this.clearBufferAudio();
            }
        },

        playQuranVerseAt: function (index, isRepeat) {
            if (this.mode !== 'quran_verse' || !this.qAudioFiles || index < 0 || index >= this.qAudioFiles.length) return;
            this.qIsBismillah = false;
            this.qIndex = index;
            if (!isRepeat) {
                this.repeatCurrent = 1;
            }
            var item = this.qAudioFiles[index];
            if (!item || !item.url) return;
            this.playQuranUrl(item.url, !isRepeat);
            this.preloadNextQuranVerse(index);
        },

        handleQuranVerseEnded: function () {
            if (this.mode !== 'quran_verse') return;
            if (!USE_DUAL_AUDIO) {
                // Give WebOS / Smart TV hardware decoder a brief tick to finish tearing down the ended stream
                var self = this;
                var expectedSeq = this._opSeq;
                if (this._webosNextTimer) {
                    clearTimeout(this._webosNextTimer);
                }
                this._webosNextTimer = setTimeout(function () {
                    self._webosNextTimer = null;
                    if (self._opSeq !== expectedSeq || self.mode !== 'quran_verse') return;
                    self._advanceAfterQuranVerseEnded();
                }, WEBOS_NEXT_DELAY_MS);
                return;
            }
            this._advanceAfterQuranVerseEnded();
        },

        _advanceAfterQuranVerseEnded: function () {
            if (this.mode !== 'quran_verse') return;

            if (this.qIsBismillah) {
                this.qIsBismillah = false;
                var firstIdx = this.qRange.active ? this.qRange.startIndex : this.qIndex;
                this.playQuranVerseAt(firstIdx, false);
                return;
            }

            // Per-ayah repeat
            if (this.repeatTarget === 0) {
                this.repeatCurrent++;
                this.playQuranVerseAt(this.qIndex, true);
                return;
            }
            if (this.repeatCurrent < this.repeatTarget) {
                this.repeatCurrent++;
                this.playQuranVerseAt(this.qIndex, true);
                return;
            }

            // Range Recitation loop
            if (this.qRange.active) {
                if (this.qIndex < this.qRange.endIndex) {
                    this.playQuranVerseAt(this.qIndex + 1, false);
                    return;
                }
                if (this.qRange.setTarget === 0 || this.qRange.currentSet < this.qRange.setTarget) {
                    this.qRange.currentSet++;
                    this.playQuranVerseAt(this.qRange.startIndex, false);
                    return;
                }
                // Range complete
                this.qRange.active = false;
                this.status = 'completed';
                this.updateStatusUI();
                this.renderTrackInfo();
                this.renderControlsState();
                this.notifyQuranEvent('rangeComplete');
                return;
            }

            // Next verse in chapter
            if (this.qIndex < this.qAudioFiles.length - 1) {
                this.playQuranVerseAt(this.qIndex + 1, false);
                return;
            }

            // End of Surah: check Sleep Timer
            if (this.sleepMode === 'end_of_surah') {
                this.setSleepTimer('off', 0);
                this.status = 'paused';
                this.updateStatusUI(this.t().sleepDone);
                this.notifyQuranEvent('pause');
                return;
            }

            // Continuous Recitation: advance to next chapter (1..114)
            if (this.autoAdvance && this.qChapterId < 114) {
                var nextChap = this.qChapterId + 1;
                var handledByIframe = this.notifyQuranEvent('chapterEnd', { nextChapterId: nextChap });
                if (!handledByIframe) {
                    this.loadNextQuranChapterInBackground(nextChap);
                }
                return;
            }

            this.status = 'completed';
            this.updateStatusUI();
            this.renderControlsState();
            this.notifyQuranEvent('chapterComplete');
        },

        loadNextQuranChapterInBackground: function (nextChapterId) {
            var chapNum = parseInt(nextChapterId, 10);
            var recId = /^\d+$/.test(String(this.qReciterId || '')) ? String(this.qReciterId) : '7';
            if (isNaN(chapNum) || chapNum < 1 || chapNum > 114) return;

            var self = this;
            var expectedSeq = this._opSeq;
            var apiUrl = 'https://api.quran.com/api/v4/recitations/' + recId + '/by_chapter/' + chapNum + '?per_page=300';
            Promise.all([
                fetchJsonWithTimeout(apiUrl, FETCH_TIMEOUT_MS),
                loadChaptersIfNeeded()
            ]).then(function (results) {
                if (self._opSeq !== expectedSeq || self.mode !== 'quran_verse') return;
                var data = results[0];
                var chMap = results[1] || {};
                var files = (data && Array.isArray(data.audio_files)) ? data.audio_files : [];
                if (files.length === 0) {
                    self.status = 'completed';
                    self.updateStatusUI();
                    return;
                }
                var normalized = [];
                for (var i = 0; i < files.length; i++) {
                    var f = files[i];
                    if (!f || !f.url) continue;
                    var u = resolveSafeQuranAudioUrl(String(f.url));
                    if (!u) continue;
                    normalized.push({ verseKey: f.verse_key || (chapNum + ':' + (i + 1)), url: u });
                }
                var chInfo = Object.prototype.hasOwnProperty.call(chMap, chapNum)
                    ? chMap[chapNum]
                    : { en: 'Surah ' + chapNum, ar: '' };
                self.playQuranVerses({
                    chapterId: chapNum,
                    chapterNameEn: chInfo.en,
                    chapterNameAr: chInfo.ar,
                    reciterId: recId,
                    reciterName: self.qReciterName,
                    reciterNameAr: self.qReciterNameAr,
                    audioFiles: normalized,
                    bismillahUrl: (chapNum !== 1 && chapNum !== 9) ? self.qBismillahUrl : '',
                    playBismillahFirst: Boolean(self.qBismillahUrl && chapNum !== 1 && chapNum !== 9),
                    startIndex: 0,
                    playbackRate: self.playbackRate,
                    ayahRepeatTarget: self.repeatTarget,
                    continueNextSurah: self.autoAdvance
                });
            }).catch(function (err) {
                if (self._opSeq !== expectedSeq || self.mode !== 'quran_verse') return;
                console.warn('GlobalRadio: background next chapter load failed:', err);
                self.status = 'error';
                self.updateStatusUI();
            });
        },

        populateQuranReciterSelect: function () {
            var sel = document.getElementById('gp-quran-reciter-select');
            if (sel && Array.isArray(this.qRecitersList) && this.qRecitersList.length > 0) {
                sel.textContent = '';
                for (var i = 0; i < this.qRecitersList.length; i++) {
                    var r = this.qRecitersList[i];
                    if (!r) continue;
                    var opt = document.createElement('option');
                    opt.value = String(r.id);
                    var enLabel = r.style ? (r.name + ' (' + r.style + ')') : String(r.name);
                    var arLabel = r.nameAr ? String(r.nameAr) : enLabel;
                    opt.textContent = (this.lang === 'ar') ? arLabel : enLabel;
                    if (String(r.id) === String(this.qReciterId)) opt.selected = true;
                    sel.appendChild(opt);
                }
            }
            this.renderQuickReciterMenu();
        },

        renderQuickReciterMenu: function () {
            var menu = document.getElementById('gp-quick-reciter-menu');
            if (!menu) return;
            menu.textContent = '';
            if (!Array.isArray(this.qRecitersList) || this.qRecitersList.length === 0) return;

            var dict = this.t();
            menu.setAttribute('dir', dict.dir);

            var hdr = document.createElement('div');
            hdr.className = 'gp-qrec-header';
            hdr.innerHTML = '<i class="mdi mdi-microphone-outline"></i><span></span>';
            hdr.querySelector('span').textContent = dict.reciter;
            menu.appendChild(hdr);

            var self = this;
            for (var i = 0; i < this.qRecitersList.length; i++) {
                (function (r) {
                    if (!r) return;
                    var enLabel = r.style ? (r.name + ' (' + r.style + ')') : String(r.name);
                    var label = (self.lang === 'ar' && r.nameAr) ? String(r.nameAr) : enLabel;
                    var isActive = String(r.id) === String(self.qReciterId);

                    var item = document.createElement('button');
                    item.type = 'button';
                    item.className = 'gp-qrec-opt' + (isActive ? ' active' : '');
                    item.setAttribute('role', 'option');
                    item.setAttribute('aria-selected', isActive ? 'true' : 'false');

                    var span = document.createElement('span');
                    span.textContent = label;
                    item.appendChild(span);

                    if (isActive) {
                        var chk = document.createElement('i');
                        chk.className = 'mdi mdi-check';
                        item.appendChild(chk);
                    }

                    item.addEventListener('click', function (ev) {
                        ev.stopPropagation();
                        self.closeQuickReciterMenu();
                        self.switchQuranReciter(r.id);
                    });
                    menu.appendChild(item);
                })(this.qRecitersList[i]);
            }
        },

        toggleQuickReciterMenu: function (e) {
            if (e) e.stopPropagation();
            if (this.mode !== 'quran_verse') return;
            var menu = document.getElementById('gp-quick-reciter-menu');
            var btn = document.getElementById('gp-bar-reciter-btn');
            if (!menu) return;
            if (menu.classList.contains('open')) {
                this.closeQuickReciterMenu();
            } else {
                if (this.barState === 'expanded') this.collapseDrawer();
                this.renderQuickReciterMenu();
                menu.classList.add('open');
                if (btn) {
                    btn.classList.add('open');
                    btn.setAttribute('aria-expanded', 'true');
                }
            }
        },

        isQuickReciterOpen: function () {
            var menu = document.getElementById('gp-quick-reciter-menu');
            return Boolean(menu && menu.classList.contains('open'));
        },

        closeQuickReciterMenu: function () {
            var menu = document.getElementById('gp-quick-reciter-menu');
            var btn = document.getElementById('gp-bar-reciter-btn');
            if (menu) menu.classList.remove('open');
            if (btn) {
                btn.classList.remove('open');
                btn.setAttribute('aria-expanded', 'false');
            }
        },

        switchQuranReciter: function (newReciterId) {
            if (this.mode !== 'quran_verse' || !newReciterId) return;
            var rid = String(newReciterId).trim();
            if (!/^\d+$/.test(rid)) return;
            if (rid === String(this.qReciterId)) return;
            this._opSeq++;
            var expectedSeq = this._opSeq;
            this.qReciterId = rid;
            for (var i = 0; i < this.qRecitersList.length; i++) {
                if (String(this.qRecitersList[i].id) === rid) {
                    this.qReciterName = this.qRecitersList[i].name;
                    this.qReciterNameAr = this.qRecitersList[i].nameAr || '';
                    break;
                }
            }
            this.populateQuranReciterSelect();
            // Persist to quranSettings so quran.html stays synced
            try {
                var raw = localStorage.getItem('quranSettings');
                var parsed = raw ? JSON.parse(raw) : {};
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = {};
                parsed.reciter = rid;
                localStorage.setItem('quranSettings', JSON.stringify(parsed));
            } catch (e) { /* ignore */ }

            var handled = this.notifyQuranEvent('reciterChanged', { reciterId: rid });
            if (!handled) {
                // Reload current chapter for new reciter in background
                var self = this;
                var curChap = parseInt(this.qChapterId, 10);
                if (isNaN(curChap) || curChap < 1 || curChap > 114) return;
                var curIdx = Math.max(0, this.qIndex);
                var apiUrl = 'https://api.quran.com/api/v4/recitations/' + rid + '/by_chapter/' + curChap + '?per_page=300';
                fetchJsonWithTimeout(apiUrl, FETCH_TIMEOUT_MS)
                    .then(function (data) {
                        if (self._opSeq !== expectedSeq || self.mode !== 'quran_verse' || String(self.qReciterId) !== rid) return;
                        var files = (data && Array.isArray(data.audio_files)) ? data.audio_files : [];
                        if (files.length === 0) return;
                        var normalized = [];
                        for (var k = 0; k < files.length; k++) {
                            var f = files[k];
                            if (!f || !f.url) continue;
                            var u = resolveSafeQuranAudioUrl(String(f.url));
                            if (!u) continue;
                            normalized.push({ verseKey: f.verse_key || (curChap + ':' + (k + 1)), url: u });
                        }
                        if (normalized.length === 0) return;
                        self.qAudioFiles = normalized;
                        self.playQuranVerseAt(Math.min(curIdx, normalized.length - 1), false);
                    })
                    .catch(function (err) {
                        if (self._opSeq !== expectedSeq || self.mode !== 'quran_verse' || String(self.qReciterId) !== rid) return;
                        console.warn('GlobalRadio: reciter switch failed:', err);
                        self.status = 'error';
                        self.updateStatusUI();
                    });
            }
        },

        stopQuranRange: function () {
            if (this.mode !== 'quran_verse') return;
            this.qRange.active = false;
            this.renderTrackInfo();
            this.renderControlsState();
            this.updateProgressUI();
            this.notifyQuranEvent('rangeStopped');
        },

        openRangeModal: function () {
            if (this.barState === 'expanded') this.collapseDrawer();
            try {
                var iframe = document.getElementById('main-iframe');
                if (iframe && iframe.contentWindow && typeof iframe.contentWindow.openQuranRangeModal === 'function') {
                    iframe.contentWindow.openQuranRangeModal();
                    return;
                }
            } catch (e) { /* ignore */ }
            this.pendingOpenRange = true;
            var link = document.querySelector('#menu-quran a');
            if (typeof window.loadContent === 'function') {
                window.loadContent('assets/files/quran.html', link);
            }
        },

        nextTrack: function () {
            if (this.mode === 'surah') {
                this.nextSurah();
            } else if (this.mode === 'quran_verse') {
                if (this.qIndex < this.qAudioFiles.length - 1) {
                    this.playQuranVerseAt(this.qIndex + 1, false);
                }
            }
        },

        prevTrack: function () {
            if (this.mode === 'surah') {
                this.prevSurah();
            } else if (this.mode === 'quran_verse') {
                if (this.qIndex > 0) {
                    this.playQuranVerseAt(this.qIndex - 1, false);
                }
            }
        },

        notifyQuranEvent: function (event, extra) {
            try {
                var iframe = document.getElementById('main-iframe');
                if (iframe && iframe.contentWindow && typeof iframe.contentWindow.handleGlobalQuranEvent === 'function') {
                    iframe.contentWindow.handleGlobalQuranEvent(event, this.getState(), extra);
                    return true;
                }
            } catch (e) { /* cross-origin */ }
            return false;
        },

        seekBy: function (deltaSec) {
            if (this.mode !== 'surah' || !this.audio || !isFinite(this.audio.duration)) return;
            var next = Math.max(0, Math.min(this.audio.duration, (this.audio.currentTime || 0) + deltaSec));
            try { this.audio.currentTime = next; } catch (e) { /* ignore */ }
            this.updateProgressUI();
            this.updateMediaSessionPosition();
        },

        seekToRatio: function (ratio) {
            if (this.mode !== 'surah' || !this.audio || !isFinite(this.audio.duration)) return;
            var r = Math.max(0, Math.min(1, ratio));
            try { this.audio.currentTime = r * this.audio.duration; } catch (e) { /* ignore */ }
            this.updateProgressUI();
            this.updateMediaSessionPosition();
        },

        setPlaybackRate: function (rate) {
            var r = SUPPORTS_PLAYBACK_RATE ? parseFloat(rate) : 1;
            if (!isFinite(r) || r < 0.5 || r > 2.0) r = 1;
            this.playbackRate = r;
            if (SUPPORTS_PLAYBACK_RATE) {
                try { localStorage.setItem(SPEED_KEY, String(r)); } catch (e) { /* ignore */ }
            }
            this.applyAudioRate();
            this.updateMediaSessionPosition();
            this.renderTrackInfo();
            this.renderControlsState();
            this.notifyIframe('prefs');
        },

        setRepeatTarget: function (count) {
            var n = parseInt(count, 10);
            if (isNaN(n) || n < 0 || n > 99) n = 1;
            this.repeatTarget = n;
            if (n === 1) {
                this.repeatCurrent = 1;
            } else if (n > 1 && this.repeatCurrent > n) {
                this.repeatCurrent = 1;
            }
            try { localStorage.setItem(REPEAT_KEY, String(n)); } catch (e) { /* ignore */ }
            this.renderTrackInfo();
            this.renderControlsState();
            this.notifyIframe('prefs');
        },

        setAutoAdvance: function (enabled) {
            this.autoAdvance = Boolean(enabled);
            try { localStorage.setItem(AUTONEXT_KEY, this.autoAdvance ? 'true' : 'false'); } catch (e) { /* ignore */ }
            this.renderControlsState();
            this.notifyIframe('prefs');
        },

        setSleepTimer: function (mode, minutes) {
            if (this._sleepInterval) {
                clearInterval(this._sleepInterval);
                this._sleepInterval = null;
            }
            if (mode === 'minutes' && minutes > 0) {
                this.sleepMode = 'minutes';
                this.sleepEndTimeMs = Date.now() + (minutes * 60 * 1000);
                var self = this;
                this._sleepInterval = setInterval(function () {
                    var rem = self.sleepEndTimeMs - Date.now();
                    if (rem <= 0) {
                        clearInterval(self._sleepInterval);
                        self._sleepInterval = null;
                        self.sleepMode = 'off';
                        self.sleepEndTimeMs = 0;
                        self.clearPendingPlaybackOps();
                        if (self.audio && !self.audio.paused) {
                            self.audio.pause();
                        }
                        self.status = 'paused';
                        self.updateStatusUI(self.t().sleepDone);
                        self.renderTrackInfo();
                        self.renderControlsState();
                        self.notifyIframe('prefs');
                    } else {
                        self.renderTrackInfo();
                        self.renderControlsState();
                    }
                }, 1000);
            } else if (mode === 'end_of_surah' && (this.mode === 'surah' || this.mode === 'quran_verse')) {
                this.sleepMode = 'end_of_surah';
                this.sleepEndTimeMs = 0;
            } else {
                this.sleepMode = 'off';
                this.sleepEndTimeMs = 0;
            }
            this.renderTrackInfo();
            this.renderControlsState();
            this.notifyIframe('prefs');
        },

        getSleepRemainingLabel: function () {
            if (this.sleepMode === 'end_of_surah') {
                return this.lang === 'ar' ? 'نهاية السورة' : 'End';
            }
            if (this.sleepMode === 'minutes' && this.sleepEndTimeMs > Date.now()) {
                var mins = Math.ceil((this.sleepEndTimeMs - Date.now()) / 60000);
                return this.lang === 'ar' ? (mins + ' د') : (mins + 'm');
            }
            return '';
        },

        togglePlayback: function (e) {
            if (e) e.stopPropagation();
            if (this.mode === 'idle' || !this.audio) return;

            var self = this;
            if (this._webosNextTimer) {
                this.clearPendingPlaybackOps();
                this.status = 'paused';
                this.saveResume(true);
                this.updateStatusUI();
                this.notifyIframe('pause');
                return;
            }
            if (this.audio.paused) {
                if (this.status === 'error' && this.audio.getAttribute('src')) {
                    this.audio.load();
                }
                this.applyAudioRate();
                this.status = 'loading';
                this.updateStatusUI();
                var reqSeq = this._opSeq;
                safeAudioPlay(this.audio, function (err) {
                    if (self._opSeq !== reqSeq || self.mode === 'idle') return;
                    console.error('Resume failed:', err);
                    self.status = 'error';
                    self.updateStatusUI();
                });
            } else {
                this.clearPendingPlaybackOps();
                this.audio.pause();
            }
        },

        pauseForExternalAudio: function () {
            var hadPendingNext = Boolean(this._webosNextTimer);
            this.clearPendingPlaybackOps();
            if (this.mode === 'idle') return;
            if (this.audio && !this.audio.paused) {
                this.audio.pause();
            } else if (hadPendingNext && this.status === 'playing') {
                this.status = 'paused';
                this.saveResume(true);
                this.updateStatusUI();
                this.notifyIframe('pause');
            }
        },

        toggleMute: function () {
            if (!this.audio) return;
            if (this.audio.volume > 0) {
                this.previousVolume = this.audio.volume;
                this.audio.volume = 0;
                this.syncVolumeUI(0);
            } else {
                var restoreVol = this.previousVolume > 0 ? this.previousVolume : 1;
                this.audio.volume = restoreVol;
                this.syncVolumeUI(restoreVol);
            }
        },

        syncVolumeUI: function (vol) {
            var pct = Math.max(0, Math.min(100, Math.round(vol * 100))) + '%';
            var sliders = document.querySelectorAll('.gp-vol-slider');
            for (var i = 0; i < sliders.length; i++) {
                sliders[i].value = vol;
                sliders[i].style.setProperty('--gp-fill', pct);
            }
            var icons = document.querySelectorAll('.gp-vol-icon');
            var cls = (vol === 0)
                ? 'mdi mdi-volume-off gp-vol-icon'
                : (vol < 0.5 ? 'mdi mdi-volume-medium gp-vol-icon' : 'mdi mdi-volume-high gp-vol-icon');
            for (var j = 0; j < icons.length; j++) {
                icons[j].className = cls;
            }
        },

        resetAudioElement: function (willImmediatelyReload) {
            this.clearPendingPlaybackOps();
            if (this.audio) {
                if (!this.audio.paused && !this.audio.ended) {
                    this.audio.pause();
                }
                this.audio.removeAttribute('data-preloaded-url');
                if (!willImmediatelyReload) {
                    this.audio.removeAttribute('src');
                    this.audio.preload = 'none';
                    try { this.audio.load(); } catch (e) { /* ignore */ }
                }
            }
            this.clearBufferAudio();
        },

        closeRadio: function () {
            var prevMode = this.mode;
            this._opSeq++;
            this.closeQuickReciterMenu();
            this.saveResume(true);
            if (this._sleepInterval) {
                clearInterval(this._sleepInterval);
                this._sleepInterval = null;
            }
            this.sleepMode = 'off';
            this.sleepEndTimeMs = 0;
            this.resetAudioElement();
            this.mode = 'idle';
            this.status = 'idle';
            this.currentStationIndex = -1;
            this.station = null;
            this.surahId = null;
            this.qChapterId = null;
            this.qAudioFiles = [];
            this.qIndex = -1;
            this.qRange.active = false;
            this.repeatCurrent = 1;
            this.hideAllBars();
            this.notifyIframe('close');
            if (prevMode === 'quran_verse') {
                this.notifyQuranEvent('close');
            }
        },

        // ── Bar Presentation (Docked / Expanded / Minimized / Hidden) ──
        showDocked: function () {
            this.barState = 'docked';
            if (this.playerBar) this.playerBar.classList.add('visible');
            if (this.drawer) this.drawer.classList.remove('open');
            if (this.drawerBackdrop) this.drawerBackdrop.classList.remove('open');
            if (this.miniPill) this.miniPill.classList.remove('visible');
            document.documentElement.classList.add('radio-bar-active');
            this.updateDockOffset();
        },

        toggleExpand: function (e) {
            if (e) e.stopPropagation();
            if (this.mode === 'idle') return;
            this.closeQuickReciterMenu();
            if (this.barState === 'expanded') {
                this.collapseDrawer();
            } else {
                this.barState = 'expanded';
                if (this.playerBar) this.playerBar.classList.add('visible');
                if (this.drawer) this.drawer.classList.add('open');
                if (this.drawerBackdrop) this.drawerBackdrop.classList.add('open');
                if (this.miniPill) this.miniPill.classList.remove('visible');
                document.documentElement.classList.add('radio-bar-active');
                this.updateDockOffset();
                this.renderControlsState();
                this.updateProgressUI();
            }
        },

        collapseDrawer: function () {
            if (this.barState !== 'expanded') return;
            this.showDocked();
            this.renderControlsState();
        },

        minimize: function (e) {
            if (e) e.stopPropagation();
            if (this.mode === 'idle') return;
            this.closeQuickReciterMenu();
            this.barState = 'minimized';
            if (this.playerBar) this.playerBar.classList.remove('visible');
            if (this.drawer) this.drawer.classList.remove('open');
            if (this.drawerBackdrop) this.drawerBackdrop.classList.remove('open');
            if (this.miniPill) this.miniPill.classList.add('visible');
            document.documentElement.classList.remove('radio-bar-active');
            document.documentElement.style.setProperty('--global-player-offset', '0px');
        },

        restore: function (e) {
            if (e) e.stopPropagation();
            if (this.mode === 'idle') return;
            this.showDocked();
            this.renderControlsState();
        },

        hideAllBars: function () {
            this.barState = 'hidden';
            if (this.playerBar) this.playerBar.classList.remove('visible');
            if (this.drawer) this.drawer.classList.remove('open');
            if (this.drawerBackdrop) this.drawerBackdrop.classList.remove('open');
            if (this.miniPill) this.miniPill.classList.remove('visible');
            document.documentElement.classList.remove('radio-bar-active');
            document.documentElement.style.setProperty('--global-player-offset', '0px');
        },

        isExpanded: function () {
            return this.barState === 'expanded';
        },

        updateDockOffset: function () {
            if (!this.playerBar) return;
            if (this.barState === 'docked' || this.barState === 'expanded') {
                var h = this.playerBar.offsetHeight;
                if (!h || h < 48) h = 62;
                document.documentElement.style.setProperty('--global-player-offset', h + 'px');
            } else {
                document.documentElement.style.setProperty('--global-player-offset', '0px');
            }
        },

        openRadioPage: function (e) {
            if (e) e.stopPropagation();
            if (this.barState === 'expanded') this.collapseDrawer();
            if (this.mode === 'quran_verse') {
                var qLink = document.querySelector('#menu-quran a');
                if (typeof window.loadContent === 'function') {
                    window.loadContent('assets/files/quran.html', qLink);
                }
                return;
            }
            var link = document.querySelector('#menu-radio a');
            if (typeof window.loadContent === 'function') {
                window.loadContent('assets/files/radio.html', link);
            }
        },

        // ── Language & Rendering Helpers ──
        setLanguage: function (nextLang) {
            if (nextLang !== 'ar' && nextLang !== 'en') return;
            if (this.lang === nextLang) return;
            this.lang = nextLang;
            this.applyLanguageUI();
            if (this.mode === 'quran_verse') {
                this.populateQuranReciterSelect();
            }
            this.renderTrackInfo();
            this.renderControlsState();
            this.updateProgressUI();
            this.updateStatusUI();
        },

        applyLanguageUI: function () {
            var dict = this.t();
            if (this.playerBar) this.playerBar.setAttribute('dir', dict.dir);
            if (this.drawer) this.drawer.setAttribute('dir', dict.dir);
            var qRecMenu = document.getElementById('gp-quick-reciter-menu');
            if (qRecMenu) qRecMenu.setAttribute('dir', dict.dir);
            var barRecBtn = document.getElementById('gp-bar-reciter-btn');
            if (barRecBtn) {
                barRecBtn.setAttribute('title', dict.reciter);
                barRecBtn.setAttribute('aria-label', dict.reciter);
            }

            var setTxt = function (id, txt) {
                var el = document.getElementById(id);
                if (el) el.textContent = txt;
            };
            var setTitle = function (id, txt) {
                var el = document.getElementById(id);
                if (el) {
                    el.setAttribute('title', txt);
                    el.setAttribute('aria-label', txt);
                }
            };

            setTxt('gp-lbl-speed', dict.speed);
            setTxt('gp-lbl-reciter', dict.reciter);
            setTxt('gp-lbl-repeat', this.mode === 'quran_verse' ? dict.repeatAyah : dict.repeat);
            setTxt('gp-lbl-autonext', dict.autoNext);
            setTxt('gp-lbl-range', dict.rangeRecitation);
            setTxt('gp-lbl-stop-range', dict.stopRange);
            setTxt('gp-lbl-sleep', dict.sleepTimer);
            setTxt('gp-lbl-open-page', this.mode === 'quran_verse' ? dict.openQuranReader : dict.openAudioPage);
            setTxt('gp-btn-rep-off', dict.repeatOff);
            setTxt('gp-btn-rep-loop', dict.repeatLoop);
            setTxt('gp-btn-sleep-off', dict.sleepOff);
            setTxt('gp-btn-sleep-end', dict.sleepEndSurah);
            setTxt('gp-back15-lbl', dict.back15);
            setTxt('gp-fwd15-lbl', dict.fwd15);

            var isQuranMode = (this.mode === 'quran_verse');
            setTitle('gp-prev-btn', isQuranMode ? dict.prevAyah : dict.prevSurah);
            setTitle('gp-next-btn', isQuranMode ? dict.nextAyah : dict.nextSurah);
            setTitle('gp-drawer-prev', isQuranMode ? dict.prevAyah : dict.prevSurah);
            setTitle('gp-drawer-next', isQuranMode ? dict.nextAyah : dict.nextSurah);
            setTitle('gp-play-btn', dict.playPause);
            setTitle('gp-drawer-play', dict.playPause);
            setTitle('gp-expand-btn', dict.expand);
            setTitle('gp-min-btn', dict.minimize);
            setTitle('gp-close-btn', dict.close);
            setTitle('gp-mini-pill', dict.restore);
        },

        getDisplayTitle: function () {
            var dict = this.t();
            if (this.mode === 'radio' && this.station) {
                return (this.lang === 'ar' && this.station.nameAr) ? this.station.nameAr : this.station.name;
            }
            if (this.mode === 'surah') {
                if (this.lang === 'ar' && this.surahNameAr) {
                    return dict.surahPrefix + this.surahNameAr;
                }
                return dict.surahPrefix + this.surahNameEn;
            }
            if (this.mode === 'quran_verse') {
                var cName = (this.lang === 'ar' && this.qChapterNameAr)
                    ? (dict.surahPrefix + this.qChapterNameAr)
                    : this.qChapterNameEn;
                if (this.qIsBismillah) return cName + ' • ' + dict.bismillah;
                var curFile = (this.qIndex >= 0 && this.qIndex < this.qAudioFiles.length) ? this.qAudioFiles[this.qIndex] : null;
                var vKey = curFile ? curFile.verseKey : '';
                if (vKey) {
                    var parts = String(vKey).split(':');
                    var ayahNum = parts.length > 1 ? parts[1] : vKey;
                    return cName + ' • ' + dict.ayahPrefix + ayahNum;
                }
                return cName;
            }
            return '';
        },

        getDisplaySubtitle: function () {
            if (this.mode === 'radio' && this.station) {
                return (this.lang === 'ar' && this.station.locationAr) ? this.station.locationAr : this.station.location;
            }
            if (this.mode === 'surah') {
                var rName = (this.lang === 'ar' && this.reciterNameAr) ? this.reciterNameAr : this.reciterName;
                return this.moshafName ? (rName + ' • ' + this.moshafName) : rName;
            }
            if (this.mode === 'quran_verse') {
                return (this.lang === 'ar' && this.qReciterNameAr) ? this.qReciterNameAr : (this.qReciterName || '');
            }
            return '';
        },

        renderTrackInfo: function () {
            var title = this.getDisplayTitle();
            var subtitle = this.getDisplaySubtitle();
            var barTitle = document.getElementById('global-player-title');
            var drawerTitle = document.getElementById('gp-drawer-title');
            var drawerSub = document.getElementById('gp-drawer-sub');
            var thumbImg = document.getElementById('global-player-img');
            var thumbIcon = document.getElementById('gp-thumb-icon');

            if (barTitle) barTitle.textContent = title;
            if (drawerTitle) drawerTitle.textContent = title;
            if (drawerSub) drawerSub.textContent = subtitle;
            var barRecName = document.getElementById('gp-bar-reciter-name');
            if (barRecName && this.mode === 'quran_verse') {
                barRecName.textContent = subtitle;
            }

            if (this.mode === 'radio' && this.station && this.station.logo) {
                if (thumbImg) {
                    thumbImg.src = this.station.logo;
                    thumbImg.style.display = 'block';
                }
                if (thumbIcon) thumbIcon.style.display = 'none';
            } else {
                if (thumbImg) thumbImg.style.display = 'none';
                if (thumbIcon) {
                    thumbIcon.style.display = 'inline-block';
                    thumbIcon.className = 'mdi ' + (this.mode === 'surah' || this.mode === 'quran_verse' ? 'mdi-book-open-variant' : 'mdi-radio');
                }
            }

            // Compact meta badges inside docked bar (speed, repeat, range, sleep)
            var badgesEl = document.getElementById('gp-meta-badges');
            if (badgesEl) {
                var parts = [];
                if (this.mode === 'radio') {
                    parts.push(this.t().live);
                } else if (this.mode === 'surah' || this.mode === 'quran_verse') {
                    if (SUPPORTS_PLAYBACK_RATE && this.playbackRate !== 1) {
                        parts.push(this.playbackRate + '×');
                    }
                    if (this.repeatTarget === 0) {
                        parts.push('∞ ' + this.repeatCurrent);
                    } else if (this.repeatTarget > 1) {
                        parts.push(this.repeatCurrent + '/' + this.repeatTarget);
                    }
                    if (this.mode === 'quran_verse' && this.qRange.active) {
                        parts.push((this.qRange.startIndex + 1) + '–' + (this.qRange.endIndex + 1));
                    }
                }
                var sleepLbl = this.getSleepRemainingLabel();
                if (sleepLbl) {
                    parts.push('⏱ ' + sleepLbl);
                }
                badgesEl.textContent = parts.join(' · ');
                badgesEl.style.display = parts.length > 0 ? 'inline-block' : 'none';
            }
        },

        updateStatusUI: function (overrideText) {
            var dict = this.t();
            var statusEl = document.getElementById('global-player-status');
            var text = overrideText;
            if (!text) {
                if (this.status === 'playing') {
                    if (this.mode === 'surah') {
                        text = (this.lang === 'ar' && this.reciterNameAr) ? this.reciterNameAr : this.reciterName;
                    } else if (this.mode === 'quran_verse') {
                        // Reciter is displayed directly inside the interactive #gp-bar-reciter-btn pill
                        text = '';
                    } else {
                        text = dict.playing;
                    }
                } else if (this.status === 'loading') {
                    text = dict.loading;
                } else if (this.status === 'paused') {
                    text = dict.paused;
                } else if (this.status === 'error') {
                    text = dict.error;
                } else if (this.status === 'completed') {
                    text = dict.completed;
                } else {
                    text = '';
                }
            }
            if (statusEl) {
                statusEl.textContent = text;
                statusEl.style.display = text ? '' : 'none';
            }

            var isPlaying = Boolean(this.audio && !this.audio.paused && this.status === 'playing');
            var playCls = 'mdi ' + (isPlaying ? 'mdi-pause' : (this.status === 'loading' ? 'mdi-loading mdi-spin' : 'mdi-play'));
            var mainIcon = document.getElementById('global-main-play-icon');
            var drawerIcon = document.getElementById('gp-drawer-play-icon');
            if (mainIcon) mainIcon.className = playCls;
            if (drawerIcon) drawerIcon.className = playCls;

            if (this.miniPill) {
                if (isPlaying) this.miniPill.classList.add('is-playing');
                else this.miniPill.classList.remove('is-playing');
            }
            if (this.playerBar) {
                if (this.mode === 'radio') this.playerBar.classList.add('mode-radio');
                else this.playerBar.classList.remove('mode-radio');
                if (isPlaying) this.playerBar.classList.add('is-playing');
                else this.playerBar.classList.remove('is-playing');
            }
        },

        updateProgressUI: function () {
            var lineEl = document.getElementById('gp-progress-line');
            var slider = document.getElementById('gp-seek-slider');
            var curEl = document.getElementById('gp-time-cur');
            var durEl = document.getElementById('gp-time-dur');

            if (this.mode === 'quran_verse') {
                var total = this.qAudioFiles.length;
                var pctQ = 0;
                if (total > 0 && this.qIndex >= 0) {
                    if (this.qRange.active) {
                        var span = Math.max(1, (this.qRange.endIndex - this.qRange.startIndex) + 1);
                        pctQ = Math.max(0, Math.min(100, (((this.qIndex - this.qRange.startIndex) + 1) / span) * 100));
                    } else {
                        pctQ = Math.max(0, Math.min(100, ((this.qIndex + 1) / total) * 100));
                    }
                }
                if (lineEl) lineEl.style.width = pctQ.toFixed(2) + '%';
                var qFill = document.getElementById('gp-quran-prog-fill');
                if (qFill) qFill.style.width = pctQ.toFixed(2) + '%';
                var qLbl = document.getElementById('gp-quran-prog-lbl');
                if (qLbl) {
                    var dict = this.t();
                    qLbl.textContent = this.qIsBismillah
                        ? dict.bismillah
                        : dict.ayahProgress.replace('{cur}', String(Math.max(1, this.qIndex + 1))).replace('{tot}', String(total));
                }
                var qRangeLbl = document.getElementById('gp-quran-range-lbl');
                if (qRangeLbl) {
                    if (this.qRange.active) {
                        var d = this.t();
                        var tmpl = (this.qRange.setTarget === 0) ? d.rangeMetaInf : d.rangeMeta;
                        qRangeLbl.textContent = tmpl
                            .replace('{s}', String(this.qRange.startIndex + 1))
                            .replace('{e}', String(this.qRange.endIndex + 1))
                            .replace('{c}', String(this.qRange.currentSet))
                            .replace('{t}', String(this.qRange.setTarget));
                    } else {
                        qRangeLbl.textContent = '';
                    }
                }
                return;
            }

            if (this.mode !== 'surah' || !this.audio) {
                if (lineEl) lineEl.style.width = '0%';
                if (slider) {
                    slider.value = 0;
                    slider.style.setProperty('--gp-fill', '0%');
                }
                if (curEl) curEl.textContent = '0:00';
                if (durEl) durEl.textContent = '0:00';
                return;
            }

            var dur = this.audio.duration;
            var cur = this.audio.currentTime || 0;
            var pct = (isFinite(dur) && dur > 0) ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

            if (lineEl) lineEl.style.width = pct.toFixed(2) + '%';
            if (slider && !this._isSeeking) {
                slider.value = Math.round(pct * 10);
                slider.style.setProperty('--gp-fill', pct.toFixed(2) + '%');
            }
            if (curEl) curEl.textContent = formatClock(cur);
            if (durEl) durEl.textContent = (isFinite(dur) && dur > 0) ? formatClock(dur) : '--:--';
        },

        renderControlsState: function () {
            var isSurah = (this.mode === 'surah');
            var isQuran = (this.mode === 'quran_verse');
            var isTrack = isSurah || isQuran;

            var surahOnlyEls = document.querySelectorAll('.gp-surah-only');
            for (var i = 0; i < surahOnlyEls.length; i++) {
                surahOnlyEls[i].style.display = isSurah ? '' : 'none';
            }
            var quranOnlyEls = document.querySelectorAll('.gp-quran-only');
            for (var q = 0; q < quranOnlyEls.length; q++) {
                quranOnlyEls[q].style.display = isQuran ? '' : 'none';
            }
            var trackOnlyEls = document.querySelectorAll('.gp-track-only');
            for (var tk = 0; tk < trackOnlyEls.length; tk++) {
                trackOnlyEls[tk].style.display = isTrack ? '' : 'none';
            }

            var speedSec = document.getElementById('gp-speed-section');
            if (speedSec && !SUPPORTS_PLAYBACK_RATE) {
                speedSec.style.display = 'none';
            }

            var stopRangeBtn = document.getElementById('gp-stop-range-btn');
            if (stopRangeBtn) {
                stopRangeBtn.style.display = (isQuran && this.qRange.active) ? '' : 'none';
            }

            // Update mode-dependent labels
            var dict = this.t();
            var repLbl = document.getElementById('gp-lbl-repeat');
            if (repLbl) repLbl.textContent = isQuran ? dict.repeatAyah : dict.repeat;
            var openLbl = document.getElementById('gp-lbl-open-page');
            if (openLbl) openLbl.textContent = isQuran ? dict.openQuranReader : dict.openAudioPage;
            var prevTitle = isQuran ? dict.prevAyah : dict.prevSurah;
            var nextTitle = isQuran ? dict.nextAyah : dict.nextSurah;
            ['gp-prev-btn', 'gp-drawer-prev'].forEach(function (id) {
                var el = document.getElementById(id);
                if (el) { el.setAttribute('title', prevTitle); el.setAttribute('aria-label', prevTitle); }
            });
            ['gp-next-btn', 'gp-drawer-next'].forEach(function (id) {
                var el = document.getElementById(id);
                if (el) { el.setAttribute('title', nextTitle); el.setAttribute('aria-label', nextTitle); }
            });

            // Expand button icon direction
            var expIcon = document.getElementById('gp-expand-icon');
            if (expIcon) {
                expIcon.className = (this.barState === 'expanded') ? 'mdi mdi-chevron-down' : 'mdi mdi-chevron-up';
            }

            // Prev/Next disabled state
            var hasNext = false;
            var hasPrev = false;
            if (isSurah) {
                var idx = this.availableSurahs.indexOf(this.surahId);
                hasPrev = idx > 0 || Boolean(this.audio && this.audio.currentTime > 4);
                hasNext = idx !== -1 && (idx < this.availableSurahs.length - 1);
            } else if (isQuran) {
                hasPrev = this.qIndex > 0;
                hasNext = this.qIndex >= 0 && (this.qIndex < this.qAudioFiles.length - 1);
            }
            var nextBtns = [document.getElementById('gp-next-btn'), document.getElementById('gp-drawer-next')];
            for (var n = 0; n < nextBtns.length; n++) {
                if (nextBtns[n]) nextBtns[n].disabled = !hasNext;
            }
            var prevBtns = [document.getElementById('gp-prev-btn'), document.getElementById('gp-drawer-prev')];
            for (var p = 0; p < prevBtns.length; p++) {
                if (prevBtns[p]) prevBtns[p].disabled = !hasPrev;
            }

            // Speed chips
            var speedBtns = document.querySelectorAll('.gp-speed-chip');
            for (var s = 0; s < speedBtns.length; s++) {
                var val = parseFloat(speedBtns[s].getAttribute('data-speed') || '1');
                if (Math.abs(val - this.playbackRate) < 0.01) speedBtns[s].classList.add('active');
                else speedBtns[s].classList.remove('active');
            }

            // Repeat chips + custom value + live progress badge
            var repBtns = document.querySelectorAll('.gp-rep-chip');
            for (var r = 0; r < repBtns.length; r++) {
                var rv = parseInt(repBtns[r].getAttribute('data-repeat') || '1', 10);
                if (rv === this.repeatTarget) repBtns[r].classList.add('active');
                else repBtns[r].classList.remove('active');
            }
            var repCustomVal = document.getElementById('gp-rep-custom-val');
            if (repCustomVal) {
                repCustomVal.textContent = (this.repeatTarget === 0) ? '∞' : (this.repeatTarget + '×');
            }
            var repBadge = document.getElementById('gp-rep-live-badge');
            if (repBadge) {
                if (isTrack && this.repeatTarget === 0) {
                    repBadge.textContent = dict.repLoopCount.replace('{cur}', String(this.repeatCurrent));
                    repBadge.style.display = 'inline-block';
                } else if (isTrack && this.repeatTarget > 1) {
                    repBadge.textContent = dict.repProgress
                        .replace('{cur}', String(this.repeatCurrent))
                        .replace('{tot}', String(this.repeatTarget));
                    repBadge.style.display = 'inline-block';
                } else {
                    repBadge.style.display = 'none';
                }
            }

            // Auto-advance toggle
            var autoBtn = document.getElementById('gp-autonext-btn');
            if (autoBtn) {
                if (this.autoAdvance) autoBtn.classList.add('active');
                else autoBtn.classList.remove('active');
                autoBtn.setAttribute('aria-pressed', this.autoAdvance ? 'true' : 'false');
            }

            // Sleep timer chips + remaining countdown
            var sleepBtns = document.querySelectorAll('.gp-sleep-chip');
            for (var sl = 0; sl < sleepBtns.length; sl++) {
                var sm = sleepBtns[sl].getAttribute('data-sleep-mode');
                var sv = parseInt(sleepBtns[sl].getAttribute('data-sleep-min') || '0', 10);
                var active = false;
                if (sm === 'off' && this.sleepMode === 'off') active = true;
                else if (sm === 'end_of_surah' && this.sleepMode === 'end_of_surah') active = true;
                else if (sm === 'minutes' && this.sleepMode === 'minutes') {
                    var remM = Math.ceil((this.sleepEndTimeMs - Date.now()) / 60000);
                    if (remM > 0 && remM <= sv && remM > sv - 15) active = true;
                }
                if (active) sleepBtns[sl].classList.add('active');
                else sleepBtns[sl].classList.remove('active');
            }
            var sleepLive = document.getElementById('gp-sleep-live-badge');
            if (sleepLive) {
                var lbl = this.getSleepRemainingLabel();
                sleepLive.textContent = lbl ? ('⏱ ' + lbl) : '';
                sleepLive.style.display = lbl ? 'inline-block' : 'none';
            }
        },

        saveResume: function (force) {
            if (this.mode !== 'surah' || !this.reciterId || !this.surahId || !this.server) return;
            var nowMs = Date.now();
            if (!force && (nowMs - this._lastResumeSaveMs < 5000)) return;
            this._lastResumeSaveMs = nowMs;

            var pos = (this.audio && isFinite(this.audio.currentTime)) ? Math.floor(this.audio.currentTime) : 0;
            var dur = (this.audio && isFinite(this.audio.duration)) ? Math.floor(this.audio.duration) : 0;
            var payload = {
                reciterId: this.reciterId,
                reciterName: this.reciterName,
                reciterNameAr: this.reciterNameAr,
                moshafId: this.moshafId,
                moshafName: this.moshafName,
                server: this.server,
                availableSurahs: this.availableSurahs,
                surahId: this.surahId,
                surahNameEn: this.surahNameEn,
                surahNameAr: this.surahNameAr,
                positionSec: pos,
                durationSec: dur,
                updatedAtMs: nowMs
            };
            try { localStorage.setItem(RESUME_KEY, JSON.stringify(payload)); } catch (e) { /* ignore */ }
        },

        getState: function () {
            var isPlaying = Boolean(this.audio && !this.audio.paused && this.audio.getAttribute('src'));
            var cur = (this.audio && isFinite(this.audio.currentTime)) ? this.audio.currentTime : 0;
            var dur = (this.audio && isFinite(this.audio.duration)) ? this.audio.duration : 0;
            return {
                mode: this.mode,
                status: this.status,
                isPlaying: isPlaying,
                stationIndex: this.currentStationIndex,
                station: this.station,
                reciterId: this.reciterId,
                reciterName: this.reciterName,
                reciterNameAr: this.reciterNameAr,
                moshafId: this.moshafId,
                moshafName: this.moshafName,
                surahId: this.surahId,
                surahNameEn: this.surahNameEn,
                surahNameAr: this.surahNameAr,
                currentTime: cur,
                duration: dur,
                supportsPlaybackRate: SUPPORTS_PLAYBACK_RATE,
                playbackRate: SUPPORTS_PLAYBACK_RATE ? this.playbackRate : 1,
                repeatTarget: this.repeatTarget,
                repeatCurrent: this.repeatCurrent,
                autoAdvance: this.autoAdvance,
                sleepMode: this.sleepMode,
                sleepRemainingLabel: this.getSleepRemainingLabel(),
                barState: this.barState,
                qChapterId: this.qChapterId,
                qChapterNameEn: this.qChapterNameEn,
                qChapterNameAr: this.qChapterNameAr,
                qReciterId: this.qReciterId,
                qReciterName: this.qReciterName,
                qReciterNameAr: this.qReciterNameAr,
                qIndex: this.qIndex,
                qVerseKey: (this.qIndex >= 0 && this.qIndex < this.qAudioFiles.length && this.qAudioFiles[this.qIndex])
                    ? this.qAudioFiles[this.qIndex].verseKey
                    : '',
                qIsBismillah: this.qIsBismillah,
                qRange: {
                    active: Boolean(this.qRange.active),
                    startIndex: this.qRange.startIndex,
                    endIndex: this.qRange.endIndex,
                    setTarget: this.qRange.setTarget,
                    currentSet: this.qRange.currentSet
                }
            };
        },

        notifyIframe: function (event) {
            try {
                var iframe = document.getElementById('main-iframe');
                if (iframe && iframe.contentWindow && typeof iframe.contentWindow.handleGlobalRadioEvent === 'function') {
                    iframe.contentWindow.handleGlobalRadioEvent(event, this.getState());
                }
            } catch (e) { /* cross-origin */ }
        },

        notifyExternalAudioStarted: function () {
            try {
                var iframe = document.getElementById('main-iframe');
                if (iframe && iframe.contentWindow && typeof iframe.contentWindow.handleExternalAudioStart === 'function') {
                    iframe.contentWindow.handleExternalAudioStart('global-radio');
                }
            } catch (e) { /* cross-origin */ }
        }
    };

    window.GlobalRadio = GlobalRadio;
    window.addEventListener('DOMContentLoaded', function () {
        window.GlobalRadio.init();
    });
})();
