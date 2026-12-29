/**
 * Fallback mechanism to convert a Gregorian Date to a Hijri Date.
 * Uses the built-in Intl.DateTimeFormat API to format the date according to the Islamic calendar.
 * Also provides numeric Hijri parts, month spans, and Ramadan range lookup.
 */
const hijriMonths = [
    "Muharram", "Safar", "Rabi' al-Awwal", "Rabi' al-Thani",
    "Jumada al-Awwal", "Jumada al-Akhirah", "Rajab", "Sha'ban",
    "Ramadan", "Shawwal", "Dhu al-Qi'dah", "Dhu al-Hijjah"
];

const hijriMonthsAr = [
    "محرم", "صفر", "ربيع الأول", "ربيع الثاني",
    "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان",
    "رمضان", "شوال", "ذو القعدة", "ذو الحجة"
];

let cachedHijriFormatter = null;

function _getHijriFormatter() {
    if (cachedHijriFormatter) return cachedHijriFormatter;

    var options = {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric'
    };

    try {
        // Priority 1: Umm al-Qura with numeric parts
        cachedHijriFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', options);
    } catch (e) {
        try {
            // Priority 2: Standard Islamic with numeric parts
            cachedHijriFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-nu-latn', options);
        } catch (e2) {
            try {
                // Priority 3: Modern options object fallback
                cachedHijriFormatter = new Intl.DateTimeFormat('en-GB', {
                    day: 'numeric',
                    month: 'numeric',
                    year: 'numeric',
                    calendar: 'islamic-umalqura'
                });
            } catch (e3) {
                // Last resort
                cachedHijriFormatter = new Intl.DateTimeFormat('en-GB-u-ca-islamic', options);
            }
        }
    }
    return cachedHijriFormatter;
}

/**
 * Convert a Gregorian Date to structured numeric Hijri parts.
 * Returns { hd, hm, hy, monthName, monthNameAr, formatted, formattedAr } or null on failure.
 */
function getHijriParts(date, explicitOffset) {
    if (!date) {
        date = new Date();
    } else if (!(date instanceof Date)) {
        date = new Date(date);
    }

    if (isNaN(date.getTime())) {
        console.warn("Invalid date passed to getHijriParts");
        return null;
    }

    try {
        var offset = typeof explicitOffset === 'number' ? explicitOffset : 0;
        offset = Math.max(-3, Math.min(3, offset));
        var target = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
        if (offset !== 0) {
            target.setDate(target.getDate() + offset);
        }

        var formatter = _getHijriFormatter();
        var parts = formatter.formatToParts(target);
        var d = "";
        var m = "";
        var y = "";

        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (part.type === 'day') d = part.value;
            if (part.type === 'month') m = part.value;
            if (part.type === 'year') y = part.value;
        }

        var hd = parseInt(d, 10);
        var hm = parseInt(m, 10);
        var hy = parseInt(y, 10);

        if (isNaN(hd) || isNaN(hm) || isNaN(hy) || hm < 1 || hm > 12) {
            return null;
        }

        var monthName = hijriMonths[hm - 1];
        var monthNameAr = hijriMonthsAr[hm - 1];

        return {
            hd: hd,
            hm: hm,
            hy: hy,
            monthName: monthName,
            monthNameAr: monthNameAr,
            formatted: hd + " " + monthName + " " + hy,
            formattedAr: hd + " " + monthNameAr + " " + hy
        };
    } catch (e) {
        console.warn("Intl.DateTimeFormat for Islamic calendar not supported", e);
        return null;
    }
}

/**
 * Backward-compatible string formatter returning e.g. "12 Ramadan 1448".
 */
function getHijriDateFallback(date, explicitOffset) {
    var parts = getHijriParts(date, explicitOffset);
    if (parts) return parts.formatted;

    // Last-resort formatted fallback if formatToParts failed
    if (!date) {
        date = new Date();
    } else if (!(date instanceof Date)) {
        date = new Date(date);
    }
    if (isNaN(date.getTime())) return "-";

    try {
        var formatter = _getHijriFormatter();
        var str = formatter.format(date);
        return str.replace(/ AH$/, '').replace(/ BC$/, '').trim();
    } catch (e) {
        return "Offline Data (API Unreachable)";
    }
}

/**
 * Compute the Hijri month/year span across an array of timetable rows that contain { hd, hm, hy }.
 * Returns { m1, y1, m2, y2 } or null.
 */
function getHijriSpan(rows) {
    if (!rows || !rows.length) return null;
    var first = null;
    var last = null;
    for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i].hm && rows[i].hy) {
            if (!first) first = rows[i];
            last = rows[i];
        }
    }
    if (!first || !last) return null;
    return {
        m1: first.hm,
        y1: first.hy,
        m2: last.hm,
        y2: last.hy
    };
}

/**
 * Find the exact Gregorian date range for Ramadan (hm === 9) of a given Hijri year.
 * Handles 29- vs 30-day months, Dec/Jan Gregorian crossings, and two-Ramadan Gregorian years.
 *
 * Returns:
 * {
 *   hijriYear: number,
 *   startDate: Date,
 *   endDate: Date,
 *   length: number,
 *   gregStartYear: number,
 *   gregEndYear: number,
 *   nextDayIsEid: boolean
 * } or null if unavailable.
 */
function findRamadanDateRange(hijriYear, explicitOffset) {
    var targetHY = parseInt(hijriYear, 10);
    if (isNaN(targetHY)) return null;

    var offset = typeof explicitOffset === 'number' ? explicitOffset : 0;

    // Estimate Gregorian start using mean Hijri year length (354.367 days).
    // Reference anchor: 1 Ramadan 1447 ~ Feb 18, 2026 (within a few days).
    var approxDaysFrom1447 = Math.round((targetHY - 1447) * 354.367);
    var probe = new Date(2026, 1, 18, 12, 0, 0);
    probe.setDate(probe.getDate() + approxDaysFrom1447 - 25);

    var startDate = null;
    var endDate = null;
    var maxScanDays = 100;

    for (var i = 0; i < maxScanDays; i++) {
        var parts = getHijriParts(probe, offset);
        if (parts && parts.hy === targetHY && parts.hm === 9) {
            if (!startDate) {
                startDate = new Date(probe.getFullYear(), probe.getMonth(), probe.getDate(), 12, 0, 0);
            }
            endDate = new Date(probe.getFullYear(), probe.getMonth(), probe.getDate(), 12, 0, 0);
        } else if (startDate && parts && (parts.hy > targetHY || (parts.hy === targetHY && parts.hm > 9))) {
            break;
        }
        probe.setDate(probe.getDate() + 1);
    }

    if (!startDate || !endDate) return null;

    var length = Math.round((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1;
    var dayAfter = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() + 1, 12, 0, 0);
    var afterParts = getHijriParts(dayAfter, offset);

    return {
        hijriYear: targetHY,
        startDate: startDate,
        endDate: endDate,
        length: length,
        gregStartYear: startDate.getFullYear(),
        gregEndYear: endDate.getFullYear(),
        nextDayIsEid: Boolean(afterParts && afterParts.hm === 10 && afterParts.hd === 1)
    };
}

// Expose globally for all pages
window.hijriMonths = hijriMonths;
window.hijriMonthsAr = hijriMonthsAr;
window.getHijriParts = getHijriParts;
window.getHijriDateFallback = getHijriDateFallback;
window.getHijriSpan = getHijriSpan;
window.findRamadanDateRange = findRamadanDateRange;
