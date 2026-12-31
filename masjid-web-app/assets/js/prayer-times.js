/**
 * Unified Timetable Engine (Monthly Prayer Schedule & 30-Day Ramadan Imsakia)
 *
 * Powers BOTH prayer-times.html (default mode: 'monthly') and ramadan.html
 * (default mode: 'ramadan') with zero duplicated rendering or calendar logic.
 *
 * Features:
 *   - Bilingual EN (LTR) / AR (RTL) instant toggle persisted in localStorage
 *   - Western digits (0–9) isolated on all time cells
 *   - Cross-year Prev/Next navigation, Month/Year selects, Today quick-return
 *   - Upcoming-Ramadan default when current Hijri Ramadan has passed
 *   - Hijri span, bold 1st-of-Hijri-month, Islamic milestones, DST transition pills
 *   - Ramadan Last 10 Days ★ tint, Fast duration column, 29-day Eid note
 *   - Mandatory non-current-year / projected iqamah warning banner
 *   - Android hardware back button handler (window.handleBackButton)
 *   - LG WebOS / older WebView compatible (no ?. or ??)
 */
(function () {
    'use strict';

    var LANG_STORAGE_KEY = 'masjid_tt_lang';

    var I18N = {
        en: {
            dir: 'ltr',
            monthlyTitle: 'Yearly Prayers',
            ramadanTitle: 'Ramadan',
            monthlyTab: 'Monthly',
            ramadanTab: 'Ramadan',
            todayBtn: 'Today',
            langSwitch: 'ع',
            langSwitchTitle: 'Switch to Arabic',
            prev: 'Prev',
            next: 'Next',
            todayTag: 'Today',
            loading: 'Loading prayer times...',
            errorLoad: 'Error loading prayer times. Please try again later.',
            noRamadan: 'No Ramadan schedule available for the selected year.',
            iqPrefix: 'Iq: ',
            dhuhrLabel: 'Dhuhr: ',
            jumuahLabel: 'Jumuah',
            notOffered: 'Not offered',
            startFast: 'Start Fast',
            iftar: 'Iftar',
            colsMonthly: ['Day', 'Hijri', 'Fajr', 'Sunrise', 'Dhuhr/Jumuah', 'Asr', 'Maghrib', 'Isha'],
            colsRamadan: ['Day', 'Date', 'Fajr', 'Sunrise', 'Dhuhr/Jumuah', 'Asr', 'Maghrib', 'Isha', 'Fast'],
            months: ['January', 'February', 'March', 'April', 'May', 'June',
                'July', 'August', 'September', 'October', 'November', 'December'],
            monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
            days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
            milestones: {
                newYear: 'New Year',
                ashura: 'Ashura',
                ramadanStart: '1 Ramadan',
                eidFitr: 'Eid al-Fitr',
                arafah: 'Arafah',
                eidAdha: 'Eid al-Adha'
            },
            dstSpring: 'DST +1h',
            dstAutumn: 'Std -1h',
            dstNoteSpring: 'Clocks spring forward (+1h) on ',
            dstNoteAutumn: 'Clocks fall back (-1h) on ',
            expectedEid: 'Expected 1 Shawwal (Eid al-Fitr) on Day 30 per Umm al-Qura. Times shown in case Ramadan completes 30 days.',
            expectedEidShort: 'Exp. 1 Shawwal',
            warnFutureProjected: 'Note: Iqamah times for {year} may not yet be updated or accurate (projected from schedule effective {date}).',
            warnFuture: 'Note: Iqamah times for {year} may not yet be updated or accurate.',
            warnPast: 'Note: Iqamah times for {year} are from stored rules and may not reflect historical changes.',
            warnPartialProjected: 'Note: Dates after {date} are projected from the latest published iqamah schedule and may change.',
            disclaimer: 'Iqamah times are subject to change. Hijri dates are estimated (offset: {offset}d) and may vary by ±1–2 days.',
            ramadanNote29: 'Umm al-Qura indicates a 29-day Ramadan this year (subject to moon sighting).',
            arPdfHint: 'Direct PDF downloads are in English. For Arabic RTL PDF/print, use the Print button.',
            fastHour: 'h',
            fastMin: 'm',
            exportPrint: 'Print / PDF',
            exportMonthPdf: 'Month PDF',
            exportMonthCsv: 'Month CSV',
            exportRamadanPdf: 'Imsakia PDF',
            exportRamadanCsv: 'Imsakia CSV',
            exportYearLabel: 'Full Year:',
            exportYearPdf: 'Year PDF',
            exportYearCsv: 'Year CSV',
            drawerTitle: 'Export, Print & Info',
            drawerExportHeading: 'Export Current View',
            drawerYearHeading: 'Export Full Year',
            drawerInfoHeading: 'Ramadan Info & Guidelines',
            ahSuffix: 'AH',
            ramadanWord: 'Ramadan',
            refreshTitle: 'Refresh Schedule & Announcements',
            lastUpdatedLabel: 'Last updated:',
            lastUpdatedBundled: 'Bundled schedule'
        },
        ar: {
            dir: 'rtl',
            monthlyTitle: 'المواقيت السنوية',
            ramadanTitle: 'رمضان',
            monthlyTab: 'شهري',
            ramadanTab: 'رمضان',
            todayBtn: 'اليوم',
            langSwitch: 'EN',
            langSwitchTitle: 'Switch to English',
            prev: 'السابق',
            next: 'التالي',
            todayTag: 'اليوم',
            loading: 'جارٍ تحميل مواقيت الصلاة...',
            errorLoad: 'حدث خطأ أثناء تحميل مواقيت الصلاة. يرجى المحاولة لاحقاً.',
            noRamadan: 'لا يوجد جدول لرمضان للسنة المحددة.',
            iqPrefix: 'إقامة: ',
            dhuhrLabel: 'الظهر: ',
            jumuahLabel: 'الجمعة',
            notOffered: 'لا تقام',
            startFast: 'الإمساك',
            iftar: 'الإفطار',
            colsMonthly: ['اليوم', 'الهجري', 'الفجر', 'الشروق', 'الظهر/الجمعة', 'العصر', 'المغرب', 'العشاء'],
            colsRamadan: ['اليوم', 'التاريخ', 'الفجر', 'الشروق', 'الظهر/الجمعة', 'العصر', 'المغرب', 'العشاء', 'الصيام'],
            months: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
            monthsShort: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
            days: ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
            milestones: {
                newYear: 'رأس السنة',
                ashura: 'عاشوراء',
                ramadanStart: '1 رمضان',
                eidFitr: 'عيد الفطر',
                arafah: 'يوم عرفة',
                eidAdha: 'عيد الأضحى'
            },
            dstSpring: 'صيفي +1 س',
            dstAutumn: 'شتوي -1 س',
            dstNoteSpring: 'التوقيت الصيفي (+1 ساعة) يبدأ في ',
            dstNoteAutumn: 'العودة للتوقيت الشتوي (-1 ساعة) في ',
            expectedEid: 'يُتوقع أن يكون اليوم 30 هو 1 شوال (عيد الفطر) وفق تقويم أم القرى. الأوقات معروضة في حال إكمال رمضان 30 يوماً.',
            expectedEidShort: 'متوقع 1 شوال',
            warnFutureProjected: 'تنبيه: قد لا تكون أوقات الإقامة لسنة {year} محدثة أو دقيقة بعد (مقدرة من الجدول الساري بتاريخ {date}).',
            warnFuture: 'تنبيه: قد لا تكون أوقات الإقامة لسنة {year} محدثة أو دقيقة بعد.',
            warnPast: 'تنبيه: أوقات الإقامة لسنة {year} تعتمد على القواعد المحفوظة وقد لا تعكس التغييرات السابقة.',
            warnPartialProjected: 'تنبيه: التواريخ بعد {date} مقدرة من آخر جدول إقامة منشور وقد تتغير.',
            disclaimer: 'أوقات الإقامة قابلة للتغيير. التاريخ الهجري تقديري (تعديل: {offset} يوم) وقد يختلف ±1–2 يوم.',
            ramadanNote29: 'تشير حسابات أم القرى إلى أن رمضان 29 يوماً هذا العام (حسب رؤية الهلال).',
            arPdfHint: 'تنزيل PDF المباشر باللغة الإنجليزية فقط. للحصول على PDF/طباعة عربية (RTL)، استخدم زر الطباعة.',
            fastHour: 'س',
            fastMin: 'د',
            exportPrint: 'طباعة / PDF',
            exportMonthPdf: 'PDF الشهر',
            exportMonthCsv: 'CSV الشهر',
            exportRamadanPdf: 'PDF الإمساكية',
            exportRamadanCsv: 'CSV الإمساكية',
            exportYearLabel: 'السنة كاملة:',
            exportYearPdf: 'PDF السنة',
            exportYearCsv: 'CSV السنة',
            drawerTitle: 'التصدير والطباعة والمعلومات',
            drawerExportHeading: 'تصدير العرض الحالي',
            drawerYearHeading: 'تصدير السنة كاملة',
            drawerInfoHeading: 'معلومات وإرشادات رمضان',
            ahSuffix: 'هـ',
            ramadanWord: 'رمضان',
            refreshTitle: 'تحديث الجدول والإعلانات',
            lastUpdatedLabel: 'آخر تحديث:',
            lastUpdatedBundled: 'الجدول المدمج'
        }
    };

    var now = new Date();
    var todayYear = now.getFullYear();
    var todayMonth0 = now.getMonth(); // 0-indexed
    var todayDay = now.getDate();

    var state = {
        initialized: false,
        mode: 'monthly', // 'monthly' | 'ramadan'
        allowModeToggle: true,
        showRamadanCards: false,
        year: todayYear,
        month0: todayMonth0,
        hijriYear: 1448,
        lang: loadInitialLang(),
        lastPayload: null,
        exportYear: todayYear
    };

    function loadInitialLang() {
        try {
            var saved = localStorage.getItem(LANG_STORAGE_KEY);
            if (saved === 'ar' || saved === 'en') return saved;
        } catch (e) { /* ignore */ }
        return 'en';
    }

    function saveLang(lang) {
        try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch (e) { /* ignore */ }
    }

    function t() {
        return I18N[state.lang] || I18N.en;
    }

    function esc(val) {
        if (typeof window.escapeHTML === 'function') return window.escapeHTML(String(val === undefined || val === null ? '' : val));
        return String(val === undefined || val === null ? '' : val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatFastDuration(mins) {
        if (typeof mins !== 'number' || isNaN(mins)) return '-';
        var h = Math.floor(mins / 60);
        var m = mins % 60;
        var dict = t();
        var mStr = m < 10 ? '0' + m : String(m);
        if (state.lang === 'ar') {
            return h + ' ' + dict.fastHour + ' ' + mStr + ' ' + dict.fastMin;
        }
        return h + dict.fastHour + ' ' + mStr + dict.fastMin;
    }

    function getMilestoneLabel(row) {
        if (!row || !row.hm || !row.hd) return null;
        var ms = t().milestones;
        if (row.hm === 1 && row.hd === 1) return ms.newYear;
        if (row.hm === 1 && row.hd === 10) return ms.ashura;
        if (row.hm === 9 && row.hd === 1 && state.mode === 'monthly') return ms.ramadanStart;
        if (row.hm === 10 && row.hd === 1) return ms.eidFitr;
        if (row.hm === 12 && row.hd === 9) return ms.arafah;
        if (row.hm === 12 && row.hd === 10) return ms.eidAdha;
        return null;
    }

    function formatHijriSpanText(span) {
        if (!span) return '';
        var names = state.lang === 'ar'
            ? (window.hijriMonthsAr || [])
            : (window.hijriMonths || []);
        var m1 = names[span.m1 - 1] || '';
        var m2 = names[span.m2 - 1] || '';
        var suffix = ' ' + t().ahSuffix;
        if (span.m1 === span.m2 && span.y1 === span.y2) {
            return m1 + ' ' + span.y1 + suffix;
        }
        if (span.y1 === span.y2) {
            return m1 + ' – ' + m2 + ' ' + span.y1 + suffix;
        }
        return m1 + ' ' + span.y1 + ' – ' + m2 + ' ' + span.y2 + suffix;
    }

    function formatHijriShort(row) {
        if (!row.hd || !row.hm || !row.hy) return row.hijri || '-';
        var names = state.lang === 'ar'
            ? (window.hijriMonthsAr || [])
            : (window.hijriMonths || []);
        var mName = names[row.hm - 1] || '';
        return row.hd + ' ' + mName + ' ' + row.hy;
    }

    function formatRamadanYearLabel(payload) {
        if (!payload) return String(state.hijriYear);
        var gregLabel = (payload.gregStartYear === payload.gregEndYear)
            ? String(payload.gregStartYear)
            : (String(payload.gregStartYear) + '–' + String(payload.gregEndYear));
        return payload.hijriYear + ' ' + t().ahSuffix + ' (' + gregLabel + ')';
    }

    function getOverlay() { return document.getElementById('pt-info-overlay'); }

    function closeOverlay() {
        var overlay = getOverlay();
        if (!overlay) return false;
        if (!overlay.classList.contains('active')) return false;
        overlay.classList.remove('active');
        setTimeout(function () {
            if (!overlay.classList.contains('active')) {
                overlay.style.display = 'none';
            }
        }, 250);
        return true;
    }

    function openOverlay() {
        var overlay = getOverlay();
        if (!overlay) return;
        overlay.style.display = 'flex';
        setTimeout(function () {
            overlay.classList.add('active');
        }, 10);
    }

    function renderRamadanCards() {
        var footerContainer = document.getElementById('ramadan-footer-info');
        var overlaySection = document.getElementById('pt-overlay-ramadan-section');
        var overlayCards = document.getElementById('ramadan-overlay-info');
        var show = state.showRamadanCards && state.mode === 'ramadan';
        var cards = (typeof APP_CONFIG !== 'undefined' && Array.isArray(APP_CONFIG.ramadanFeaturesCards))
            ? APP_CONFIG.ramadanFeaturesCards
            : [];

        if (!show || cards.length === 0) {
            if (footerContainer) footerContainer.classList.add('hidden');
            if (overlaySection) overlaySection.style.display = 'none';
            return;
        }

        var san = (typeof window.sanitizeHTML === 'function') ? window.sanitizeHTML : esc;
        var html = '';
        for (var i = 0; i < cards.length; i++) {
            var c = cards[i] || {};
            html += '<div class="feature-card">'
                + '<i class="mdi ' + esc(c.icon || '') + ' feature-icon"></i>'
                + '<div class="feature-text">'
                + '<h3>' + esc(c.title || '') + '</h3>'
                + san(c.description || '')
                + '</div></div>';
        }
        if (footerContainer) {
            footerContainer.innerHTML = html;
            footerContainer.classList.remove('hidden');
        }
        if (overlayCards) {
            overlayCards.innerHTML = html;
        }
        if (overlaySection) {
            overlaySection.style.display = 'block';
        }
    }

    function renderLastUpdated() {
        var el = document.getElementById('pt-last-updated');
        var refreshBtn = document.getElementById('pt-refresh-btn');
        var dict = t();

        if (refreshBtn) {
            refreshBtn.setAttribute('title', dict.refreshTitle);
            refreshBtn.setAttribute('aria-label', dict.refreshTitle);
        }
        if (!el) return;

        var ms = (window.PrayerScheduleService && typeof window.PrayerScheduleService.getLastRefreshedMs === 'function')
            ? window.PrayerScheduleService.getLastRefreshedMs()
            : 0;

        if (!ms) {
            el.textContent = dict.lastUpdatedLabel + ' ' + dict.lastUpdatedBundled;
            return;
        }

        var dt = new Date(ms);
        if (isNaN(dt.getTime())) {
            el.textContent = dict.lastUpdatedLabel + ' ' + dict.lastUpdatedBundled;
            return;
        }

        var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
        var formatted = pad2(dt.getDate()) + ' ' + dict.monthsShort[dt.getMonth()] + ' ' + dt.getFullYear()
            + ', ' + pad2(dt.getHours()) + ':' + pad2(dt.getMinutes());
        if (state.lang === 'ar') {
            el.textContent = '';
            el.appendChild(document.createTextNode(dict.lastUpdatedLabel + ' '));
            var timeSpan = document.createElement('span');
            timeSpan.setAttribute('dir', 'ltr');
            timeSpan.className = 'pt-time';
            timeSpan.textContent = formatted;
            el.appendChild(timeSpan);
        } else {
            el.textContent = dict.lastUpdatedLabel + ' ' + formatted;
        }
    }

    function updateWarningBanner(payload) {
        var banner = document.getElementById('pt-warning-banner');
        var dict = t();
        var msg = '';

        if (payload) {
            var isFuture = state.mode === 'monthly'
                ? payload.year > todayYear
                : payload.gregStartYear > todayYear;

            // Only show warning for future years when iqamah-settings.json does NOT
            // have a rule covering through the last displayed date in the current view.
            var lastShownDate = '';
            if (Array.isArray(payload.rows) && payload.rows.length > 0) {
                var lastRow = payload.rows[payload.rows.length - 1];
                if (lastRow && lastRow.dateStr) {
                    lastShownDate = String(lastRow.dateStr);
                }
            }
            var lacksCoverage = !payload.latestRuleDate || (lastShownDate !== '' && lastShownDate > payload.latestRuleDate);

            if (isFuture && lacksCoverage) {
                var displayYear = state.mode === 'monthly'
                    ? String(payload.year)
                    : (payload.gregStartYear === payload.gregEndYear
                        ? String(payload.gregStartYear)
                        : (payload.gregStartYear + '–' + payload.gregEndYear));

                msg = payload.latestRuleDate
                    ? dict.warnFutureProjected.replace('{year}', displayYear).replace('{date}', payload.latestRuleDate)
                    : dict.warnFuture.replace('{year}', displayYear);
            }
        }

        if (banner) {
            if (msg) {
                banner.innerHTML = '<i class="mdi mdi-alert-circle-outline"></i> <span>' + esc(msg) + '</span>';
                banner.classList.add('visible');
            } else {
                banner.innerHTML = '';
                banner.classList.remove('visible');
            }
        }
    }

    function buildFootnoteText(payload) {
        var dict = t();
        var parts = [];
        if (payload && Array.isArray(payload.dstChanges) && payload.dstChanges.length > 0) {
            for (var i = 0; i < payload.dstChanges.length; i++) {
                var ch = payload.dstChanges[i];
                var dLabel = ch.day + ' ' + dict.months[ch.month - 1] + ' ' + ch.year;
                parts.push((ch.delta > 0 ? dict.dstNoteSpring : dict.dstNoteAutumn) + dLabel + '.');
            }
        }
        if (state.mode === 'ramadan' && payload && payload.is29DayMonth) {
            parts.push(dict.ramadanNote29);
        }
        var offsetVal = (payload && typeof payload.hijriOffset === 'number') ? payload.hijriOffset : 0;
        var offsetStr = offsetVal > 0 ? '+' + offsetVal : String(offsetVal);
        parts.push(dict.disclaimer.replace('{offset}', offsetStr));
        return parts.join(' ');
    }

    function populateSelects() {
        var svc = window.PrayerScheduleService;
        if (!svc) return;
        var dict = t();

        var monthSel = document.getElementById('pt-month-select');
        var yearSel = document.getElementById('pt-year-select');
        var gregYears = svc.getAvailableGregorianYears();

        if (monthSel) {
            var mHtml = '';
            for (var m = 0; m < 12; m++) {
                mHtml += '<option value="' + m + '"' + (m === state.month0 ? ' selected' : '') + '>' + esc(dict.months[m]) + '</option>';
            }
            monthSel.innerHTML = mHtml;
        }
        if (yearSel) {
            var yHtml = '';
            for (var i = 0; i < gregYears.length; i++) {
                var y = gregYears[i];
                yHtml += '<option value="' + y + '"' + (y === state.year ? ' selected' : '') + '>' + y + '</option>';
            }
            yearSel.innerHTML = yHtml;
        }

        // Sync full-year export selectors (desktop + mobile drawer)
        var exportYearIds = ['export-year-select', 'export-year-select-overlay'];
        for (var eIdx = 0; eIdx < exportYearIds.length; eIdx++) {
            var sel = document.getElementById(exportYearIds[eIdx]);
            if (sel) {
                var eyHtml = '';
                for (var g = 0; g < gregYears.length; g++) {
                    var gy = gregYears[g];
                    eyHtml += '<option value="' + gy + '"' + (gy === state.exportYear ? ' selected' : '') + '>' + gy + '</option>';
                }
                sel.innerHTML = eyHtml;
            }
        }

        // Sync quick year chips (current / next)
        var chips = document.querySelectorAll('.pt-year-chip');
        for (var c = 0; c < chips.length; c++) {
            var chipYear = parseInt(chips[c].getAttribute('data-year-offset') || '0', 10) + todayYear;
            chips[c].textContent = String(chipYear);
            chips[c].setAttribute('data-year', String(chipYear));
            if (chipYear === state.exportYear) {
                chips[c].classList.add('active');
            } else {
                chips[c].classList.remove('active');
            }
        }
    }

    function updateStaticLabels() {
        var dict = t();
        document.documentElement.setAttribute('data-lang', state.lang);
        var sheet = document.getElementById('pt-sheet');
        if (sheet) sheet.setAttribute('dir', dict.dir);

        var setText = function (id, text) {
            var el = document.getElementById(id);
            if (el) el.textContent = text;
        };

        setText('pt-seg-monthly-label', dict.monthlyTab);
        setText('pt-seg-ramadan-label', dict.ramadanTab);
        setText('pt-today-label', dict.todayBtn);
        setText('pt-lang-label', dict.langSwitch);
        var langBtnEl = document.getElementById('pt-lang-btn');
        if (langBtnEl && dict.langSwitchTitle) {
            langBtnEl.setAttribute('title', dict.langSwitchTitle);
            langBtnEl.setAttribute('aria-label', dict.langSwitchTitle);
        }
        setText('pt-prev-label', dict.prev);
        setText('pt-next-label', dict.next);
        setText('pt-drawer-title', dict.drawerTitle);
        setText('pt-drawer-export-heading', dict.drawerExportHeading);
        setText('pt-drawer-year-heading', dict.drawerYearHeading);
        setText('pt-drawer-info-heading', dict.drawerInfoHeading);

        // Export button labels (desktop + overlay)
        var mapText = [
            ['.lbl-print', dict.exportPrint],
            ['.lbl-year-title', dict.exportYearLabel],
            ['.lbl-year-pdf', dict.exportYearPdf],
            ['.lbl-year-csv', dict.exportYearCsv]
        ];
        for (var i = 0; i < mapText.length; i++) {
            var els = document.querySelectorAll(mapText[i][0]);
            for (var j = 0; j < els.length; j++) {
                els[j].textContent = mapText[i][1];
            }
        }

        var scopePdfLbl = state.mode === 'ramadan' ? dict.exportRamadanPdf : dict.exportMonthPdf;
        var scopeCsvLbl = state.mode === 'ramadan' ? dict.exportRamadanCsv : dict.exportMonthCsv;
        var spEls = document.querySelectorAll('.lbl-scope-pdf');
        var scEls = document.querySelectorAll('.lbl-scope-csv');
        for (var p = 0; p < spEls.length; p++) spEls[p].textContent = scopePdfLbl;
        for (var q = 0; q < scEls.length; q++) scEls[q].textContent = scopeCsvLbl;

        // AR PDF hint
        var hints = document.querySelectorAll('.pt-ar-pdf-hint');
        for (var h = 0; h < hints.length; h++) {
            hints[h].textContent = dict.arPdfHint;
            if (state.lang === 'ar') {
                hints[h].classList.add('visible');
            } else {
                hints[h].classList.remove('visible');
            }
        }

        // Segmented toggle active states
        var mBtn = document.getElementById('pt-seg-monthly');
        var rBtn = document.getElementById('pt-seg-ramadan');
        if (mBtn && rBtn) {
            if (state.mode === 'monthly') {
                mBtn.classList.add('active');
                rBtn.classList.remove('active');
            } else {
                rBtn.classList.add('active');
                mBtn.classList.remove('active');
            }
        }

        // Hide segmented toggle if disallowed
        var segWrap = document.getElementById('pt-segmented-wrap');
        if (segWrap) {
            segWrap.style.display = state.allowModeToggle ? 'inline-flex' : 'none';
        }
    }

    function renderDhuhrCell(row, dict) {
        if (row.weekdayIdx === 5) {
            var jumuahArr = Array.isArray(row.jumuah) ? row.jumuah : [];
            if (jumuahArr.length === 0) {
                return '<div><span style="color:#d32f2f;font-weight:600;">' + esc(dict.notOffered) + '</span></div>'
                    + '<div class="pt-sub">(' + esc(dict.dhuhrLabel) + '<span class="pt-time">' + esc(row.dhuhr) + '</span>)</div>';
            } else if (jumuahArr.length === 1) {
                var t0 = typeof jumuahArr[0] === 'object' && jumuahArr[0] !== null ? jumuahArr[0].time : jumuahArr[0];
                return '<div>' + esc(dict.jumuahLabel) + ' / <span class="pt-time">' + esc(t0) + '</span></div>'
                    + '<div class="pt-sub">(' + esc(dict.dhuhrLabel) + '<span class="pt-time">' + esc(row.dhuhr) + '</span>)</div>';
            } else {
                var parts = [];
                for (var j = 0; j < jumuahArr.length; j++) {
                    var jt = typeof jumuahArr[j] === 'object' && jumuahArr[j] !== null ? jumuahArr[j].time : jumuahArr[j];
                    parts.push(esc(jt));
                }
                var styleAttr = jumuahArr.length >= 3 ? ' style="font-size:0.86em;"' : '';
                return '<div' + styleAttr + '><span class="pt-time">' + parts.join(' / ') + '</span></div>'
                    + '<div class="pt-iq">' + esc(dict.jumuahLabel) + '</div>'
                    + '<div class="pt-sub">(' + esc(dict.dhuhrLabel) + '<span class="pt-time">' + esc(row.dhuhr) + '</span>)</div>';
            }
        }
        return '<div><span class="pt-time">' + esc(row.dhuhr) + '</span></div>'
            + '<div class="pt-iq">' + esc(dict.iqPrefix) + '<span class="pt-time">' + esc(row.dhuhr_iqamah) + '</span></div>';
    }

    function renderTimeIqCell(baseTime, iqTime, dict) {
        return '<div><span class="pt-time">' + esc(baseTime) + '</span></div>'
            + '<div class="pt-iq">' + esc(dict.iqPrefix) + '<span class="pt-time">' + esc(iqTime) + '</span></div>';
    }

    function renderHeaderAndNav(payload) {
        var dict = t();
        var svc = window.PrayerScheduleService;
        var titleEl = document.getElementById('pt-page-title');
        var subtitleEl = document.getElementById('pt-subtitle');
        var todayBtn = document.getElementById('pt-today-btn');
        var navSelects = document.getElementById('pt-nav-selects');
        var ramadanLabel = document.getElementById('pt-ramadan-label');
        var prevBtn = document.getElementById('pt-prev');
        var nextBtn = document.getElementById('pt-next');

        var printLogo = document.getElementById('pt-print-logo');
        var printMasjid = document.getElementById('pt-print-masjid');
        var printSite = document.getElementById('pt-print-site');
        var printTitle = document.getElementById('pt-print-title');
        var printSub = document.getElementById('pt-print-sub');
        var printMeta = document.getElementById('pt-print-meta');
        var cfg = (typeof APP_CONFIG !== 'undefined' ? APP_CONFIG : null) ||
            (function () { try { return window.parent.APP_CONFIG; } catch (e) { return null; } })();
        var masjidName = (cfg && cfg.masjidFullTitle)
            ? cfg.masjidFullTitle
            : ((cfg && cfg.masjidName) ? cfg.masjidName : 'Masjid');
        var masjidSite = (cfg && cfg.masjidSite) ? cfg.masjidSite : '';

        if (printLogo && cfg && cfg.masjidLogoPath) {
            var isSubDir = window.location.pathname.indexOf('/assets/files/') !== -1;
            var logoSrc = isSubDir ? cfg.masjidLogoPath.replace('assets/', '../') : cfg.masjidLogoPath;
            if (printLogo.getAttribute('src') !== logoSrc) {
                printLogo.setAttribute('src', logoSrc);
            }
            printLogo.setAttribute('alt', masjidName);
            printLogo.style.display = 'block';
        }
        if (printMasjid) printMasjid.textContent = masjidName;
        if (printSite) printSite.textContent = masjidSite;

        var isAtCurrentMonth = (state.mode === 'monthly' && state.year === todayYear && state.month0 === todayMonth0);
        if (todayBtn) {
            todayBtn.style.display = isAtCurrentMonth ? 'none' : 'inline-flex';
        }

        if (state.mode === 'monthly') {
            var mTitle = dict.monthlyTitle;
            var hijriSpanStr = formatHijriSpanText(payload.hijriSpan);
            if (titleEl) {
                titleEl.innerHTML = '<i class="mdi mdi-calendar-clock"></i> ' + esc(mTitle);
            }
            if (subtitleEl) {
                subtitleEl.textContent = dict.months[payload.month - 1] + ' ' + payload.year + (hijriSpanStr ? '  •  ' + hijriSpanStr : '');
            }
            if (navSelects) navSelects.style.display = 'inline-flex';
            if (ramadanLabel) ramadanLabel.style.display = 'none';

            var gYears = svc.getAvailableGregorianYears();
            var minY = gYears[0];
            var maxY = gYears[gYears.length - 1];
            if (prevBtn) prevBtn.disabled = (state.year <= minY && state.month0 === 0);
            if (nextBtn) nextBtn.disabled = (state.year >= maxY && state.month0 === 11);

            if (printTitle) printTitle.textContent = dict.months[payload.month - 1] + ' ' + payload.year;
            if (printSub) printSub.textContent = hijriSpanStr;
            if (printMeta) printMeta.textContent = dict.monthlyTitle + ' • ' + payload.daysInMonth + 'd';
        } else {
            var rLabel = formatRamadanYearLabel(payload);
            var gregSpan = (payload.gregStartYear === payload.gregEndYear)
                ? String(payload.gregStartYear)
                : (payload.gregStartYear + '–' + payload.gregEndYear);
            if (titleEl) {
                titleEl.innerHTML = '<i class="mdi mdi-moon-waning-crescent"></i> ' + esc(dict.ramadanTitle + ' ' + payload.hijriYear + ' / ' + gregSpan);
            }
            if (subtitleEl) {
                var daySummary = payload.is29DayMonth
                    ? (payload.expectedLength + '–' + payload.length + 'd')
                    : (payload.length + 'd');
                subtitleEl.textContent = dict.ramadanWord + ' ' + rLabel + (payload.length > 0 ? '  •  ' + daySummary : '');
            }
            if (navSelects) navSelects.style.display = 'none';
            if (ramadanLabel) {
                ramadanLabel.style.display = 'inline-block';
                ramadanLabel.textContent = dict.ramadanWord + ' ' + rLabel;
            }

            var hYears = svc.getAvailableHijriYears();
            var minHY = hYears[0];
            var maxHY = hYears[hYears.length - 1];
            if (prevBtn) prevBtn.disabled = (state.hijriYear <= minHY);
            if (nextBtn) nextBtn.disabled = (state.hijriYear >= maxHY);

            if (printTitle) printTitle.textContent = dict.ramadanTitle + ' ' + rLabel;
            if (printSub) printSub.textContent = dict.startFast + ' / ' + dict.iftar;
            if (printMeta) printMeta.textContent = (payload.is29DayMonth ? (payload.expectedLength + '–' + payload.length) : payload.length) + 'd';
        }
    }

    function renderTable(payload) {
        var table = document.getElementById('pt-table');
        var thead = document.getElementById('pt-head');
        var tbody = document.getElementById('pt-body');
        if (!table || !thead || !tbody) return;

        var dict = t();
        var isRamadan = (state.mode === 'ramadan');
        if (isRamadan) {
            table.classList.add('ramadan-mode');
        } else {
            table.classList.remove('ramadan-mode');
        }

        // Header row
        var cols = isRamadan ? dict.colsRamadan : dict.colsMonthly;
        var headHtml = '<tr>';
        for (var c = 0; c < cols.length; c++) {
            var label = esc(cols[c]);
            if (isRamadan && c === 2) label += '<small>' + esc(dict.startFast) + '</small>';
            if (isRamadan && c === 6) label += '<small>' + esc(dict.iftar) + '</small>';
            headHtml += '<th>' + label + '</th>';
        }
        headHtml += '</tr>';
        thead.innerHTML = headHtml;

        var rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
        if (rows.length === 0) {
            tbody.innerHTML = '<tr><td colspan="' + cols.length + '" style="padding:30px;color:var(--text-secondary);">'
                + esc(dict.noRamadan) + '</td></tr>';
            return;
        }

        var fragment = document.createDocumentFragment();
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];

            if (row.description) {
                var trDesc = document.createElement('tr');
                trDesc.className = 'schedule-change-row';
                var tdDesc = document.createElement('td');
                tdDesc.colSpan = cols.length;
                var descIcon = document.createElement('i');
                descIcon.className = 'mdi mdi-information-outline';
                tdDesc.appendChild(descIcon);
                tdDesc.appendChild(document.createTextNode(' ' + String(row.description)));
                trDesc.appendChild(tdDesc);
                fragment.appendChild(trDesc);
            }

            var tr = document.createElement('tr');
            var isToday = (row.year === todayYear && row.month === (todayMonth0 + 1) && row.day === todayDay);
            var isFriday = (row.weekdayIdx === 5);
            var isHijriFirst = (!isRamadan && row.hd === 1);

            if (isFriday) tr.classList.add('friday-row');
            if (isHijriFirst) tr.classList.add('hijri-first-row');
            if (isRamadan && row.isLast10) tr.classList.add('last10-row');
            if (isRamadan && row.isOptionalDay30) tr.classList.add('optional-day30-row');
            if (isToday) tr.classList.add('today-row');

            var dayName = dict.days[row.weekdayIdx] || row.weekday;

            // Col 0: Day
            var tdDay = document.createElement('td');
            var mainNum = isRamadan ? String(row.ramadanDay) : (row.day < 10 ? '0' + row.day : String(row.day));
            var dayContent = isFriday && !isToday
                ? '<span class="pt-fri-pill">' + esc(mainNum) + ' ' + esc(dayName) + '</span>'
                : '<div><strong>' + esc(mainNum) + '</strong>'
                    + (isRamadan && row.isLast10 ? '<span class="pt-last10-star" title="Last 10 Nights">★</span>' : '')
                    + '</div><small style="opacity:0.75;">' + esc(dayName) + '</small>';
            if (isToday) {
                dayContent += '<div><span class="pt-today-tag">' + esc(dict.todayTag) + '</span></div>';
            }
            tdDay.innerHTML = dayContent;
            tr.appendChild(tdDay);

            // Col 1: Hijri (monthly) or Gregorian+Hijri (Ramadan)
            var tdDate = document.createElement('td');
            tdDate.style.fontSize = '0.84em';
            var badgesHtml = '';
            var milestone = getMilestoneLabel(row);
            if (isRamadan && row.isOptionalDay30) {
                badgesHtml += '<span class="pt-badge pt-badge-eid">' + esc(dict.expectedEidShort) + '</span>';
            } else if (milestone) {
                badgesHtml += '<span class="pt-badge pt-badge-milestone">' + esc(milestone) + '</span>';
            }
            if (row.dstDelta && row.dstDelta !== 0) {
                badgesHtml += '<span class="pt-badge pt-badge-dst">' + esc(row.dstDelta > 0 ? dict.dstSpring : dict.dstAutumn) + '</span>';
            }

            if (isRamadan) {
                var dd = row.day < 10 ? '0' + row.day : String(row.day);
                var gText = dd + ' ' + dict.monthsShort[row.month - 1];
                tdDate.innerHTML = '<div><strong>' + esc(gText) + '</strong></div>'
                    + '<div style="font-size:0.86em;opacity:0.8;">' + esc(formatHijriShort(row)) + '</div>'
                    + (badgesHtml ? '<div class="pt-badges">' + badgesHtml + '</div>' : '');
            } else {
                var hStr = formatHijriShort(row);
                tdDate.innerHTML = '<div' + (isHijriFirst ? ' class="pt-hijri-first"' : '') + '>' + esc(hStr) + '</div>'
                    + (badgesHtml ? '<div class="pt-badges">' + badgesHtml + '</div>' : '');
            }
            tr.appendChild(tdDate);

            // Col 2..7: Prayers
            var tdFajr = document.createElement('td');
            tdFajr.innerHTML = renderTimeIqCell(row.fajr, row.fajr_iqamah, dict);
            tr.appendChild(tdFajr);

            var tdSunrise = document.createElement('td');
            tdSunrise.innerHTML = '<span class="pt-time">' + esc(row.sunrise) + '</span>';
            tr.appendChild(tdSunrise);

            var tdDhuhr = document.createElement('td');
            tdDhuhr.innerHTML = renderDhuhrCell(row, dict);
            tr.appendChild(tdDhuhr);

            var tdAsr = document.createElement('td');
            tdAsr.innerHTML = renderTimeIqCell(row.asr, row.asr_iqamah, dict);
            tr.appendChild(tdAsr);

            var tdMaghrib = document.createElement('td');
            tdMaghrib.innerHTML = renderTimeIqCell(row.maghrib, row.maghrib_iqamah, dict);
            tr.appendChild(tdMaghrib);

            var tdIsha = document.createElement('td');
            tdIsha.innerHTML = renderTimeIqCell(row.isha, row.isha_iqamah, dict);
            tr.appendChild(tdIsha);

            // Col 8: Ramadan Fast Duration
            if (isRamadan) {
                var tdFast = document.createElement('td');
                var fastCls = (state.lang === 'ar') ? 'pt-fast-ar' : 'pt-time';
                var fastDir = (state.lang === 'ar') ? ' dir="rtl"' : ' dir="ltr"';
                tdFast.innerHTML = '<span class="' + fastCls + '"' + fastDir + ' style="font-size:0.86em;font-weight:600;">'
                    + esc(formatFastDuration(row.fastMinutes)) + '</span>';
                tr.appendChild(tdFast);
            }

            fragment.appendChild(tr);
        }

        // Expected 1 Shawwal note row after Day 29
        if (isRamadan && payload.is29DayMonth) {
            var trEid = document.createElement('tr');
            trEid.className = 'pt-eid-note-row';
            var tdEid = document.createElement('td');
            tdEid.colSpan = cols.length;
            tdEid.innerHTML = '<i class="mdi mdi-moon-new"></i> ' + esc(dict.expectedEid);
            trEid.appendChild(tdEid);
            fragment.appendChild(trEid);
        }

        tbody.innerHTML = '';
        tbody.appendChild(fragment);

        var todayEl = tbody.querySelector('.today-row');
        if (todayEl) {
            setTimeout(function () {
                try { todayEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ }
            }, 120);
        }
    }

    function render() {
        var svc = window.PrayerScheduleService;
        if (!svc) return;

        var payload;
        if (state.mode === 'monthly') {
            payload = svc.getMonthSchedule(state.year, state.month0 + 1);
            state.exportYear = state.year;
        } else {
            payload = svc.getRamadanSchedule(state.hijriYear);
            state.exportYear = payload.gregStartYear || todayYear;
        }
        state.lastPayload = payload;

        updateStaticLabels();
        populateSelects();
        renderHeaderAndNav(payload);
        renderLastUpdated();
        updateWarningBanner(payload);
        renderTable(payload);
        renderRamadanCards();

        var footText = buildFootnoteText(payload);
        var footEls = document.querySelectorAll('.pt-footnote-text');
        for (var i = 0; i < footEls.length; i++) {
            footEls[i].textContent = footText;
        }
        var printFoot = document.getElementById('pt-print-footnote');
        if (printFoot) printFoot.textContent = footText;
    }

    function stepPeriod(delta) {
        var svc = window.PrayerScheduleService;
        if (!svc) return;

        if (state.mode === 'monthly') {
            var gYears = svc.getAvailableGregorianYears();
            var minY = gYears[0];
            var maxY = gYears[gYears.length - 1];
            var newM = state.month0 + delta;
            var newY = state.year;
            if (newM < 0) {
                if (newY <= minY) return;
                newM = 11;
                newY--;
            } else if (newM > 11) {
                if (newY >= maxY) return;
                newM = 0;
                newY++;
            }
            state.year = newY;
            state.month0 = newM;
        } else {
            var hYears = svc.getAvailableHijriYears();
            var minHY = hYears[0];
            var maxHY = hYears[hYears.length - 1];
            var nextHY = state.hijriYear + delta;
            if (nextHY < minHY || nextHY > maxHY) return;
            state.hijriYear = nextHY;
        }
        render();
    }

    function goToday() {
        state.mode = 'monthly';
        state.year = todayYear;
        state.month0 = todayMonth0;
        render();
    }

    function switchMode(newMode) {
        if (newMode !== 'monthly' && newMode !== 'ramadan') return;
        if (state.mode === newMode) return;
        state.mode = newMode;
        if (newMode === 'ramadan' && window.PrayerScheduleService) {
            state.hijriYear = window.PrayerScheduleService.getDefaultRamadanHijriYear();
        }
        render();
    }

    function toggleLang() {
        state.lang = (state.lang === 'ar') ? 'en' : 'ar';
        saveLang(state.lang);
        render();
    }

    function bindEvents() {
        var prevBtn = document.getElementById('pt-prev');
        var nextBtn = document.getElementById('pt-next');
        var todayBtn = document.getElementById('pt-today-btn');
        var langBtn = document.getElementById('pt-lang-btn');
        var refreshBtn = document.getElementById('pt-refresh-btn');
        var segMonthly = document.getElementById('pt-seg-monthly');
        var segRamadan = document.getElementById('pt-seg-ramadan');
        var monthSel = document.getElementById('pt-month-select');
        var yearSel = document.getElementById('pt-year-select');
        var tbody = document.getElementById('pt-body');

        if (prevBtn) prevBtn.addEventListener('click', function () { stepPeriod(-1); });
        if (nextBtn) nextBtn.addEventListener('click', function () { stepPeriod(1); });
        if (todayBtn) todayBtn.addEventListener('click', goToday);
        if (langBtn) langBtn.addEventListener('click', toggleLang);
        if (refreshBtn) {
            var isRefreshing = false;
            var isUnloaded = false;
            var resetRefreshTimer = null;
            var setRefreshState = function (iconCls, cls) {
                var ico = refreshBtn.querySelector('i');
                if (ico) ico.className = 'mdi ' + iconCls;
                refreshBtn.classList.remove('is-success', 'is-warning');
                if (cls) refreshBtn.classList.add(cls);
            };
            window.addEventListener('pagehide', function () {
                isUnloaded = true;
                if (resetRefreshTimer) {
                    clearTimeout(resetRefreshTimer);
                    resetRefreshTimer = null;
                }
            });
            refreshBtn.addEventListener('click', function () {
                if (isRefreshing || isUnloaded) return;
                var svc = window.PrayerScheduleService;
                if (!svc || typeof svc.forceRefreshAll !== 'function') return;
                isRefreshing = true;
                if (resetRefreshTimer) {
                    clearTimeout(resetRefreshTimer);
                    resetRefreshTimer = null;
                }
                setRefreshState('mdi-refresh mdi-spin', '');
                svc.forceRefreshAll().then(function (res) {
                    isRefreshing = false;
                    if (isUnloaded) return;
                    var iqOk = Boolean(res && res.iqamahOk);
                    var notifyOk = Boolean(res && res.notifyOk);
                    if (iqOk) {
                        render();
                    } else {
                        renderLastUpdated();
                    }
                    if (iqOk && notifyOk) {
                        setRefreshState('mdi-check', 'is-success');
                        resetRefreshTimer = setTimeout(function () { setRefreshState('mdi-refresh', ''); }, 1500);
                    } else {
                        setRefreshState('mdi-alert-circle-outline', 'is-warning');
                        resetRefreshTimer = setTimeout(function () { setRefreshState('mdi-refresh', ''); }, 2000);
                    }
                }).catch(function () {
                    isRefreshing = false;
                    if (isUnloaded) return;
                    setRefreshState('mdi-alert-circle-outline', 'is-warning');
                    resetRefreshTimer = setTimeout(function () { setRefreshState('mdi-refresh', ''); }, 2000);
                });
            });
        }
        if (segMonthly) segMonthly.addEventListener('click', function () { switchMode('monthly'); });
        if (segRamadan) segRamadan.addEventListener('click', function () { switchMode('ramadan'); });

        if (monthSel) {
            monthSel.addEventListener('change', function () {
                var val = parseInt(monthSel.value, 10);
                if (!isNaN(val) && val >= 0 && val <= 11) {
                    state.month0 = val;
                    render();
                }
            });
        }
        if (yearSel) {
            yearSel.addEventListener('change', function () {
                var val = parseInt(yearSel.value, 10);
                if (!isNaN(val)) {
                    state.year = val;
                    render();
                }
            });
        }

        // Export year selector + quick chips sync
        var exportYearIds = ['export-year-select', 'export-year-select-overlay'];
        for (var i = 0; i < exportYearIds.length; i++) {
            (function (el) {
                if (!el) return;
                el.addEventListener('change', function () {
                    var y = parseInt(el.value, 10);
                    if (!isNaN(y)) {
                        state.exportYear = y;
                        populateSelects();
                    }
                });
            })(document.getElementById(exportYearIds[i]));
        }

        var chips = document.querySelectorAll('.pt-year-chip');
        for (var c = 0; c < chips.length; c++) {
            (function (chip) {
                chip.addEventListener('click', function () {
                    var y = parseInt(chip.getAttribute('data-year') || '', 10);
                    if (!isNaN(y)) {
                        state.exportYear = y;
                        populateSelects();
                    }
                });
            })(chips[c]);
        }

        // Row click highlight
        if (tbody) {
            tbody.addEventListener('click', function (e) {
                var tr = e.target.closest ? e.target.closest('tr') : null;
                if (!tr || tr.classList.contains('today-row') || tr.classList.contains('schedule-change-row') || tr.classList.contains('pt-eid-note-row')) return;
                var already = tr.classList.contains('highlighted-row');
                var prevRows = tbody.querySelectorAll('.highlighted-row');
                for (var k = 0; k < prevRows.length; k++) {
                    prevRows[k].classList.remove('highlighted-row');
                }
                if (!already) tr.classList.add('highlighted-row');
            });
        }

        // Keyboard shortcuts (Escape closes overlay; ArrowLeft/Right step periods, inverted in RTL)
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                closeOverlay();
                return;
            }
            var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
            var isRtl = (state.lang === 'ar');
            if (e.key === 'ArrowLeft') {
                stepPeriod(isRtl ? 1 : -1);
            } else if (e.key === 'ArrowRight') {
                stepPeriod(isRtl ? -1 : 1);
            }
        });

        // Mobile drawer bindings
        var infoBtn = document.getElementById('pt-info-btn');
        var overlay = getOverlay();
        var closeBtn = document.getElementById('pt-overlay-close-btn');
        if (infoBtn) {
            infoBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                openOverlay();
            });
        }
        if (closeBtn) {
            closeBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                closeOverlay();
            });
        }
        if (overlay) {
            overlay.addEventListener('click', function (e) {
                if (e.target === overlay) closeOverlay();
            });
        }
    }

    function init(options) {
        if (state.initialized) return;
        state.initialized = true;
        var opts = options || {};
        state.mode = (opts.mode === 'ramadan') ? 'ramadan' : 'monthly';
        state.allowModeToggle = (opts.allowModeToggle !== undefined) ? Boolean(opts.allowModeToggle) : true;
        state.showRamadanCards = Boolean(opts.showRamadanCards);
        state.year = todayYear;
        state.month0 = todayMonth0;
        state.exportYear = todayYear;

        bindEvents();
        updateStaticLabels();

        if (!window.PrayerScheduleService) {
            console.error('TimetableEngine: PrayerScheduleService is missing.');
            return;
        }

        window.PrayerScheduleService.ensureLoaded()
            .then(function () {
                if (state.mode === 'ramadan') {
                    state.hijriYear = window.PrayerScheduleService.getDefaultRamadanHijriYear();
                }
                render();
                window.dispatchEvent(new Event('prayerDataLoaded'));
            })
            .catch(function (err) {
                console.error('Failed to load prayer schedule:', err);
                var tbody = document.getElementById('pt-body');
                if (tbody) {
                    tbody.innerHTML = '<tr><td colspan="9" style="padding:24px;color:#d32f2f;">'
                        + esc(t().errorLoad) + '</td></tr>';
                }
                window.dispatchEvent(new Event('prayerDataLoaded'));
            });
    }

    // Android hardware back button support
    window.handleBackButton = function () {
        if (closeOverlay()) {
            return true;
        }
        return false;
    };

    // Export / integration hooks
    window.TimetableEngine = {
        init: init,
        render: render,
        switchMode: switchMode,
        goToday: goToday,
        toggleLang: toggleLang,
        getState: function () {
            return {
                mode: state.mode,
                year: state.year,
                month: state.month0 + 1,
                hijriYear: state.hijriYear,
                lang: state.lang,
                exportYear: state.exportYear,
                payload: state.lastPayload
            };
        }
    };

    // Backward-compatible global used by any legacy callers
    window.getYearlyPrayerData = function () {
        if (!window.PrayerScheduleService) return [];
        return window.PrayerScheduleService.getYearSchedule(state.year);
    };

    window.getActivePrayerViewState = window.TimetableEngine.getState;
})();
