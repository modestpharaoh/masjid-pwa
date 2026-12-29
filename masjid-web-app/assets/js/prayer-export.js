/**
 * Scoped Prayer Timetable Export & Print Module
 *
 * Supports:
 *   - Print / Save as PDF: browser @media print (full EN LTR & AR RTL on 1 page)
 *     or optional native Android PrintManager hook if present.
 *   - Direct EN-only jsPDF exports via parent postMessage bridge (export-handler.js):
 *       • Single Month PDF (1 page A4)
 *       • Full Year PDF (12 pages A4, selectable year e.g. 2026 / 2027)
 *       • Ramadan Imsakia PDF (1 page styled A4 with Fajr/Maghrib highlights & Fast col)
 *   - Excel-ready UTF-8 BOM CSV exports (localized EN/AR headers):
 *       • Month CSV, Full Year CSV (selectable year), Ramadan Imsakia CSV
 *
 * Kept free of optional chaining (?.) and nullish coalescing (??) for legacy
 * LG WebOS Smart TV and Android WebView compatibility.
 */
(function () {
    'use strict';

    var parentConfig = (typeof APP_CONFIG !== 'undefined' ? APP_CONFIG : null) ||
        (function () { try { return window.parent.APP_CONFIG; } catch (e) { return null; } })() ||
        { masjidName: 'Masjid', masjidFullTitle: 'Masjid' };

    var MONTH_NAMES_EN = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    var MONTH_NAMES_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

    var cachedLogoDataUrl = null;

    function getSafeMasjidSlug() {
        var name = String(parentConfig.masjidName || 'Masjid').replace(/[^a-zA-Z0-9_-]/g, '_');
        return name || 'Masjid';
    }

    function getViewState() {
        if (typeof window.getActivePrayerViewState === 'function') {
            return window.getActivePrayerViewState();
        }
        return null;
    }

    function pad2(n) {
        var s = String(n);
        return s.length < 2 ? '0' + s : s;
    }

    function formatFastEN(mins) {
        if (typeof mins !== 'number' || isNaN(mins)) return '-';
        var h = Math.floor(mins / 60);
        var m = mins % 60;
        return h + 'h ' + pad2(m) + 'm';
    }

    function formatFastAR(mins) {
        if (typeof mins !== 'number' || isNaN(mins)) return '-';
        var h = Math.floor(mins / 60);
        var m = mins % 60;
        return h + ' س ' + pad2(m) + ' د';
    }

    function getMilestoneEN(row, mode) {
        if (!row || !row.hm || !row.hd) return '';
        if (row.hm === 1 && row.hd === 1) return 'New Year';
        if (row.hm === 1 && row.hd === 10) return 'Ashura';
        if (row.hm === 9 && row.hd === 1 && mode === 'monthly') return '1 Ramadan';
        if (row.hm === 10 && row.hd === 1) return 'Eid al-Fitr';
        if (row.hm === 12 && row.hd === 9) return 'Arafah';
        if (row.hm === 12 && row.hd === 10) return 'Eid al-Adha';
        return '';
    }

    function requestExport(filename, data, mimeType) {
        var safeName = filename.length > 120 ? filename.substring(0, 120) : filename;
        var isInIframe = false;
        try {
            isInIframe = window.self !== window.top;
        } catch (e) {
            isInIframe = true;
        }

        if (isInIframe) {
            window.parent.postMessage({
                type: 'masjid-export-file',
                filename: safeName,
                data: data,
                mimeType: mimeType
            }, window.location.origin);
        } else {
            directBrowserDownload(safeName, data, mimeType);
        }
    }

    function directBrowserDownload(filename, data, mimeType) {
        var blob;
        var objectUrl = null;
        try {
            if (mimeType === 'application/pdf') {
                var commaIdx = data.indexOf(',');
                var b64 = commaIdx !== -1 ? data.substring(commaIdx + 1) : data;
                var binaryString = atob(b64);
                var bytes = new Uint8Array(binaryString.length);
                for (var i = 0; i < binaryString.length; i++) {
                    bytes[i] = binaryString.charCodeAt(i);
                }
                blob = new Blob([bytes], { type: mimeType });
            } else {
                blob = new Blob([data], { type: mimeType });
            }
            objectUrl = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = objectUrl;
            link.download = filename;
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } finally {
            if (objectUrl) {
                setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 500);
            }
        }
    }

    function escapeCSV(val) {
        var str = String(val === undefined || val === null ? '' : val);
        if (/^[=\-+\@]/.test(str)) str = "'" + str;
        if (/[,"\n\r]/.test(str)) str = '"' + str.replace(/"/g, '""') + '"';
        return str;
    }

    function jumuahEntryStr(entry) {
        if (!entry) return '';
        if (typeof entry === 'object' && entry !== null) {
            var t = String(entry.time || '').substring(0, 5);
            var l = entry.label ? ' (' + entry.label + ')' : '';
            return t + l;
        }
        return String(entry).substring(0, 5);
    }

    function jumuahCsvStr(row) {
        if (row.weekdayIdx !== 5) return row.dhuhr;
        var jArr = Array.isArray(row.jumuah) ? row.jumuah : [];
        if (jArr.length === 0) return row.dhuhr;
        var parts = [];
        for (var i = 0; i < jArr.length; i++) {
            parts.push(jumuahEntryStr(jArr[i]));
        }
        return row.dhuhr + ' | Jumuah: ' + parts.join(' / ');
    }

    function buildWarningLineEN(meta, labelYear) {
        var todayYear = new Date().getFullYear();
        if (!meta) return '';
        var isFuture = false;
        if (meta.year !== undefined) {
            isFuture = meta.year > todayYear;
        } else if (meta.gregStartYear !== undefined) {
            isFuture = meta.gregStartYear > todayYear;
        }

        // Only warn for future years (skip current & previous year)
        if (isFuture) {
            return meta.latestRuleDate
                ? 'WARNING: Iqamah times for ' + labelYear + ' may not yet be updated or accurate (projected from schedule effective ' + meta.latestRuleDate + ').'
                : 'WARNING: Iqamah times for ' + labelYear + ' may not yet be updated or accurate.';
        }
        return '';
    }

    function buildDstNoteEN(dstChanges) {
        if (!Array.isArray(dstChanges) || dstChanges.length === 0) return '';
        var parts = [];
        for (var i = 0; i < dstChanges.length; i++) {
            var ch = dstChanges[i];
            var dateStr = ch.day + ' ' + MONTH_NAMES_EN[ch.month - 1] + ' ' + ch.year;
            parts.push((ch.delta > 0 ? 'Clocks spring forward (+1h) on ' : 'Clocks fall back (-1h) on ') + dateStr + '.');
        }
        return parts.join(' ');
    }

    // ── CSV Exports (UTF-8 BOM, bilingual EN/AR) ──
    function exportCurrentScopeCSV() {
        var vs = getViewState();
        if (!vs || !vs.payload || !Array.isArray(vs.payload.rows) || vs.payload.rows.length === 0) {
            alert('Prayer data not loaded yet. Please wait.');
            return;
        }
        if (vs.mode === 'ramadan') {
            exportRamadanCSV(vs);
        } else {
            exportMonthCSV(vs);
        }
    }

    function exportMonthCSV(vs) {
        var isAr = (vs.lang === 'ar');
        var payload = vs.payload;
        var mName = isAr ? MONTH_NAMES_AR[payload.month - 1] : MONTH_NAMES_EN[payload.month - 1];
        var csv = '\uFEFF';
        csv += '"' + String(parentConfig.masjidName || 'Masjid') + ' - ' + mName + ' ' + payload.year + '"\n';
        csv += (isAr
            ? 'السنة,الشهر,اليوم,الأسبوع,الهجري,الفجر,إقامة الفجر,الشروق,الظهر,إقامة الظهر,العصر,إقامة العصر,المغرب,إقامة المغرب,العشاء,إقامة العشاء,ملاحظة التوقيت\n'
            : 'Year,Month,Day,Weekday,Hijri,Fajr,Fajr Iqamah,Sunrise,Dhuhr/Jumuah,Dhuhr Iqamah,Asr,Asr Iqamah,Maghrib,Maghrib Iqamah,Isha,Isha Iqamah,DST Note\n');

        for (var i = 0; i < payload.rows.length; i++) {
            var r = payload.rows[i];
            var dstTxt = r.dstDelta > 0 ? 'DST +1h' : (r.dstDelta < 0 ? 'Std -1h' : '');
            csv += [
                r.year,
                pad2(r.month),
                pad2(r.day),
                r.weekday,
                r.hijri,
                r.fajr, r.fajr_iqamah,
                r.sunrise,
                jumuahCsvStr(r), r.weekdayIdx === 5 ? '' : r.dhuhr_iqamah,
                r.asr, r.asr_iqamah,
                r.maghrib, r.maghrib_iqamah,
                r.isha, r.isha_iqamah,
                dstTxt
            ].map(escapeCSV).join(',') + '\n';
        }

        requestExport('prayer-schedule-' + payload.year + '-' + pad2(payload.month) + '.csv', csv, 'text/csv;charset=utf-8;');
    }

    function exportRamadanCSV(vs) {
        var isAr = (vs.lang === 'ar');
        var payload = vs.payload;
        var csv = '\uFEFF';
        csv += '"' + String(parentConfig.masjidName || 'Masjid') + ' - Ramadan ' + payload.hijriYear + ' AH"\n';
        csv += (isAr
            ? 'يوم رمضان,التاريخ,الأسبوع,الهجري,الفجر (الإمساك),إقامة الفجر,الشروق,الظهر/الجمعة,العصر,المغرب (الإفطار),إقامة المغرب,العشاء,إقامة العشاء,مدة الصيام,ملاحظة\n'
            : 'Ramadan Day,Date,Weekday,Hijri,Fajr (Start Fast),Fajr Iqamah,Sunrise,Dhuhr/Jumuah,Asr,Maghrib (Iftar),Maghrib Iqamah,Isha,Isha Iqamah,Fast Duration,Note\n');

        for (var i = 0; i < payload.rows.length; i++) {
            var r = payload.rows[i];
            var noteTxt = r.isOptionalDay30
                ? (isAr ? 'متوقع 1 شوال (في حال إكمال 30 يوماً)' : 'Expected 1 Shawwal (shown in case of 30 days)')
                : '';
            csv += [
                r.ramadanDay,
                r.dateStr,
                r.weekday,
                r.hijri,
                r.fajr, r.fajr_iqamah,
                r.sunrise,
                jumuahCsvStr(r),
                r.asr,
                r.maghrib, r.maghrib_iqamah,
                r.isha, r.isha_iqamah,
                isAr ? formatFastAR(r.fastMinutes) : formatFastEN(r.fastMinutes),
                noteTxt
            ].map(escapeCSV).join(',') + '\n';
        }

        requestExport('ramadan-' + payload.hijriYear + '-timetable.csv', csv, 'text/csv;charset=utf-8;');
    }

    function exportYearCSV() {
        var vs = getViewState();
        var svc = window.PrayerScheduleService;
        if (!svc) {
            alert('Prayer data not loaded yet. Please wait.');
            return;
        }
        var targetYear = (vs && vs.exportYear) ? vs.exportYear : new Date().getFullYear();
        var rows = svc.getYearSchedule(targetYear);
        if (!rows || rows.length === 0) {
            alert('Prayer data not available for ' + targetYear + '.');
            return;
        }
        var isAr = (vs && vs.lang === 'ar');
        var csv = '\uFEFF';
        csv += '"' + String(parentConfig.masjidName || 'Masjid') + ' - Prayer Timetable ' + targetYear + '"\n';
        csv += (isAr
            ? 'الشهر,اليوم,الأسبوع,الهجري,الفجر,إقامة الفجر,الشروق,الظهر/الجمعة,إقامة الظهر,العصر,إقامة العصر,المغرب,إقامة المغرب,العشاء,إقامة العشاء,ملاحظة التوقيت\n'
            : 'Month,Day,Weekday,Hijri,Fajr,Fajr Iqamah,Sunrise,Dhuhr/Jumuah,Dhuhr Iqamah,Asr,Asr Iqamah,Maghrib,Maghrib Iqamah,Isha,Isha Iqamah,DST Note\n');

        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var dstTxt = r.dstDelta > 0 ? 'DST +1h' : (r.dstDelta < 0 ? 'Std -1h' : '');
            csv += [
                pad2(r.month),
                pad2(r.day),
                r.weekday,
                r.hijri,
                r.fajr, r.fajr_iqamah,
                r.sunrise,
                jumuahCsvStr(r), r.weekdayIdx === 5 ? '' : r.dhuhr_iqamah,
                r.asr, r.asr_iqamah,
                r.maghrib, r.maghrib_iqamah,
                r.isha, r.isha_iqamah,
                dstTxt
            ].map(escapeCSV).join(',') + '\n';
        }

        requestExport('prayer-schedule-' + targetYear + '.csv', csv, 'text/csv;charset=utf-8;');
    }

    // ── PDF Exports (EN-only jsPDF + autoTable) ──
    function drawPdfHeader(doc, title, subtitle) {
        var primaryGreen = [3, 99, 53];
        if (cachedLogoDataUrl) {
            try {
                doc.addImage(cachedLogoDataUrl, 'PNG', 8, 5, 14, 14);
            } catch (e) { console.warn('PDF logo embed failed:', e); }
        }
        var textX = cachedLogoDataUrl ? 25 : 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(primaryGreen[0], primaryGreen[1], primaryGreen[2]);
        doc.text(title, textX, 11.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(90);
        doc.text(subtitle, textX, 17);
    }

    function buildMonthBodyRows(rows) {
        var primaryGold = [219, 141, 13];
        var tableBody = [];
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (r.description) {
                tableBody.push([{
                    content: String(r.description).toUpperCase(),
                    colSpan: 8,
                    styles: {
                        halign: 'center',
                        fillColor: [252, 248, 237],
                        textColor: primaryGold,
                        fontStyle: 'bold',
                        fontSize: 6.2
                    }
                }]);
            }

            var dhuhrCell;
            if (r.weekdayIdx === 5) {
                var jArr = Array.isArray(r.jumuah) ? r.jumuah : [];
                if (jArr.length === 0) {
                    dhuhrCell = 'Not offered\n' + r.dhuhr + ' (Dhuhr)';
                } else {
                    var jLines = [];
                    for (var j = 0; j < jArr.length; j++) jLines.push(jumuahEntryStr(jArr[j]));
                    dhuhrCell = jLines.join('\n') + '\n' + r.dhuhr + ' (Dhuhr)';
                }
            } else {
                dhuhrCell = r.dhuhr + (r.dhuhr_iqamah ? ' (IQ: ' + r.dhuhr_iqamah + ')' : '');
            }

            var extra = [];
            var ms = getMilestoneEN(r, 'monthly');
            if (ms) extra.push(ms);
            if (r.dstDelta > 0) extra.push('DST +1h');
            if (r.dstDelta < 0) extra.push('Std -1h');
            var hijriCell = r.hijri + (extra.length > 0 ? '\n[' + extra.join(' · ') + ']' : '');

            tableBody.push([
                pad2(r.day) + ' ' + r.weekday,
                hijriCell,
                r.fajr + (r.fajr_iqamah ? ' (IQ: ' + r.fajr_iqamah + ')' : ''),
                r.sunrise,
                dhuhrCell,
                r.asr + (r.asr_iqamah ? ' (IQ: ' + r.asr_iqamah + ')' : ''),
                r.maghrib + (r.maghrib_iqamah ? ' (IQ: ' + r.maghrib_iqamah + ')' : ''),
                r.isha + (r.isha_iqamah ? ' (IQ: ' + r.isha_iqamah + ')' : '')
            ]);
        }
        return tableBody;
    }

    function drawMonthTableOnPage(doc, rows, monthLabel, startY, footerLines) {
        var primaryGreen = [3, 99, 53];
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(180, 115, 0);
        doc.text(monthLabel, 10, startY);

        doc.autoTable({
            startY: startY + 2.5,
            head: [['Date', 'Hijri', 'Fajr', 'Sunrise', 'Dhuhr/Jumuah', 'Asr', 'Maghrib', 'Isha']],
            body: buildMonthBodyRows(rows),
            theme: 'grid',
            headStyles: { fillColor: primaryGreen, textColor: 255, halign: 'center', fontSize: 7.5, cellPadding: 1.8 },
            bodyStyles: { fontSize: 6.4, halign: 'center', cellPadding: 1.35, textColor: 30 },
            columnStyles: {
                0: { halign: 'left', fontStyle: 'bold', cellWidth: 16 },
                1: { fontSize: 5.8, cellWidth: 30 }
            },
            margin: { left: 10, right: 10, bottom: 14 },
            styles: { font: 'helvetica', lineColor: [220, 220, 220], lineWidth: 0.2 },
            didParseCell: function (cellData) {
                if (cellData.section === 'body') {
                    var c0 = cellData.row.cells[0];
                    var txt = (c0 && c0.text && c0.text[0]) ? c0.text[0] : '';
                    if (txt.indexOf('Fri') !== -1) {
                        cellData.cell.styles.fillColor = [238, 247, 241];
                    }
                }
            }
        });

        var yPos = doc.lastAutoTable.finalY + 4;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        for (var i = 0; i < footerLines.length; i++) {
            var lineObj = footerLines[i];
            if (!lineObj || !lineObj.text) continue;
            doc.setTextColor(lineObj.warn ? 160 : 120, lineObj.warn ? 82 : 120, lineObj.warn ? 0 : 120);
            doc.text(lineObj.text, 10, yPos, { maxWidth: 190 });
            yPos += 3.5;
        }
    }

    function addPageNumbers(doc) {
        var pageCount = doc.internal.getNumberOfPages();
        for (var i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            doc.setFontSize(7.5);
            doc.setTextColor(140);
            doc.text('Generated by ' + String(parentConfig.masjidName || 'Masjid') + ' APP', 105, 291, { align: 'center' });
            doc.text('Page ' + i + ' of ' + pageCount, 200, 291, { align: 'right' });
        }
    }

    function exportCurrentScopePDF() {
        var vs = getViewState();
        if (!vs || !vs.payload || !Array.isArray(vs.payload.rows) || vs.payload.rows.length === 0) {
            alert('Prayer data not loaded yet. Please wait.');
            return;
        }
        if (vs.mode === 'ramadan') {
            exportRamadanPDF(vs);
        } else {
            exportMonthPDF(vs);
        }
    }

    function exportMonthPDF(vs) {
        var jsPDF = window.jspdf.jsPDF;
        var doc = new jsPDF('p', 'mm', 'a4');
        var payload = vs.payload;
        var monthName = MONTH_NAMES_EN[payload.month - 1];
        var subtitle = String(parentConfig.masjidFullTitle || parentConfig.masjidName || 'Masjid') + ' — ' + monthName + ' ' + payload.year;

        drawPdfHeader(doc, 'Monthly Prayer Timetable', subtitle);

        var spanTxt = '';
        if (payload.hijriSpan && window.hijriMonths) {
            var s = payload.hijriSpan;
            var m1 = window.hijriMonths[s.m1 - 1] || '';
            var m2 = window.hijriMonths[s.m2 - 1] || '';
            spanTxt = (s.m1 === s.m2 && s.y1 === s.y2)
                ? (m1 + ' ' + s.y1 + ' AH')
                : (s.y1 === s.y2 ? (m1 + ' – ' + m2 + ' ' + s.y1 + ' AH') : (m1 + ' ' + s.y1 + ' – ' + m2 + ' ' + s.y2 + ' AH'));
        }

        var footerLines = [];
        var dstTxt = buildDstNoteEN(payload.dstChanges);
        if (dstTxt) footerLines.push({ text: dstTxt, warn: false });
        var warnTxt = buildWarningLineEN(payload, String(payload.year));
        if (warnTxt) footerLines.push({ text: warnTxt, warn: true });
        footerLines.push({ text: '* Note: Iqamah times are subject to change. Hijri dates are estimated (offset: ' + (payload.hijriOffset || 0) + 'd).', warn: false });

        drawMonthTableOnPage(doc, payload.rows, monthName + ' ' + payload.year + (spanTxt ? '  (' + spanTxt + ')' : ''), 28, footerLines);
        addPageNumbers(doc);

        var filename = getSafeMasjidSlug() + '_Prayer_Times_' + payload.year + '_' + pad2(payload.month) + '_' + monthName + '.pdf';
        requestExport(filename, doc.output('datauristring'), 'application/pdf');
    }

    function exportYearPDF() {
        var vs = getViewState();
        var svc = window.PrayerScheduleService;
        if (!svc) {
            alert('Prayer data not loaded yet. Please wait.');
            return;
        }
        var targetYear = (vs && vs.exportYear) ? vs.exportYear : new Date().getFullYear();
        var jsPDF = window.jspdf.jsPDF;
        var doc = new jsPDF('p', 'mm', 'a4');
        var subtitle = String(parentConfig.masjidFullTitle || parentConfig.masjidName || 'Masjid') + ' — ' + targetYear;

        for (var m = 1; m <= 12; m++) {
            if (m > 1) doc.addPage();
            drawPdfHeader(doc, 'Prayer Timetable', subtitle);
            var mp = svc.getMonthSchedule(targetYear, m);
            var spanTxt = '';
            if (mp.hijriSpan && window.hijriMonths) {
                var s = mp.hijriSpan;
                var m1 = window.hijriMonths[s.m1 - 1] || '';
                var m2 = window.hijriMonths[s.m2 - 1] || '';
                spanTxt = (s.m1 === s.m2 && s.y1 === s.y2)
                    ? (m1 + ' ' + s.y1 + ' AH')
                    : (s.y1 === s.y2 ? (m1 + ' – ' + m2 + ' ' + s.y1 + ' AH') : (m1 + ' ' + s.y1 + ' – ' + m2 + ' ' + s.y2 + ' AH'));
            }

            var footerLines = [];
            var dstTxt = buildDstNoteEN(mp.dstChanges);
            if (dstTxt) footerLines.push({ text: dstTxt, warn: false });
            var warnTxt = buildWarningLineEN(mp, String(targetYear));
            if (warnTxt) footerLines.push({ text: warnTxt, warn: true });
            footerLines.push({ text: '* Note: Iqamah times are subject to change. Hijri dates are estimated.', warn: false });

            drawMonthTableOnPage(doc, mp.rows, MONTH_NAMES_EN[m - 1] + ' ' + targetYear + (spanTxt ? '  (' + spanTxt + ')' : ''), 28, footerLines);
        }

        addPageNumbers(doc);
        var filename = getSafeMasjidSlug() + '_Prayer_Timetable_' + targetYear + '.pdf';
        requestExport(filename, doc.output('datauristring'), 'application/pdf');
    }

    function exportRamadanPDF(vs) {
        var jsPDF = window.jspdf.jsPDF;
        var doc = new jsPDF('p', 'mm', 'a4');
        var payload = vs.payload;
        var gregSpan = (payload.gregStartYear === payload.gregEndYear)
            ? String(payload.gregStartYear)
            : (payload.gregStartYear + '-' + payload.gregEndYear);

        drawPdfHeader(
            doc,
            'Ramadan Imsakia ' + payload.hijriYear + ' AH',
            String(parentConfig.masjidFullTitle || parentConfig.masjidName || 'Masjid') + ' — ' + gregSpan
        );

        var bodyRows = [];
        for (var i = 0; i < payload.rows.length; i++) {
            var r = payload.rows[i];
            var dhuhrCell;
            if (r.weekdayIdx === 5) {
                var jArr = Array.isArray(r.jumuah) ? r.jumuah : [];
                if (jArr.length === 0) {
                    dhuhrCell = 'Not offered (' + r.dhuhr + ')';
                } else {
                    var jTimes = [];
                    for (var j = 0; j < jArr.length; j++) {
                        var jt = (typeof jArr[j] === 'object' && jArr[j] !== null)
                            ? String(jArr[j].time || '').substring(0, 5)
                            : String(jArr[j]).substring(0, 5);
                        jTimes.push(jt);
                    }
                    dhuhrCell = jTimes.join(' / ') + ' (Jumuah)';
                }
            } else {
                dhuhrCell = r.dhuhr + ' (' + r.dhuhr_iqamah + ')';
            }

            var badges = [];
            if (r.isOptionalDay30) badges.push('Exp. Eid');
            if (r.dstDelta > 0) badges.push('+1h');
            if (r.dstDelta < 0) badges.push('-1h');
            var gLabel = pad2(r.day) + ' ' + MONTH_NAMES_EN[r.month - 1].substring(0, 3) + (badges.length > 0 ? ' [' + badges.join(' ') + ']' : '');

            bodyRows.push([
                String(r.ramadanDay) + (r.isLast10 ? ' *' : '') + ' ' + r.weekday,
                gLabel,
                r.fajr + ' (' + r.fajr_iqamah + ')',
                r.sunrise,
                dhuhrCell,
                r.asr + ' (' + r.asr_iqamah + ')',
                r.maghrib + ' (' + r.maghrib_iqamah + ')',
                r.isha + ' (' + r.isha_iqamah + ')',
                formatFastEN(r.fastMinutes)
            ]);
        }

        if (payload.is29DayMonth) {
            bodyRows.push([{
                content: 'Expected 1 Shawwal (Eid al-Fitr) on Day 30 per Umm al-Qura. Times shown in case Ramadan completes 30 days.',
                colSpan: 9,
                styles: {
                    halign: 'center',
                    fillColor: [238, 247, 241],
                    textColor: [4, 120, 87],
                    fontStyle: 'bold',
                    fontSize: 6.2,
                    cellPadding: 1.4
                }
            }]);
        }

        doc.setFontSize(6.5);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(110);
        doc.text('Times shown as: Azan (Iqamah). All times local.', 102, 22, { align: 'center' });

        doc.autoTable({
            startY: 23.5,
            head: [['Day', 'Date', 'Fajr (Fast)', 'Sunrise', 'Dhuhr / Jumuah', 'Asr', 'Maghrib (Iftar)', 'Isha', 'Fast']],
            body: bodyRows,
            theme: 'grid',
            rowPageBreak: 'avoid',
            headStyles: { fillColor: [3, 99, 53], textColor: 255, halign: 'center', fontSize: 7, cellPadding: 1.8 },
            bodyStyles: { fontSize: 6.6, halign: 'center', cellPadding: { top: 1.5, right: 1.2, bottom: 1.5, left: 1.2 }, textColor: 30 },
            columnStyles: {
                0: { halign: 'left', fontStyle: 'bold', cellWidth: 18 },
                1: { cellWidth: 25 },
                2: { fillColor: [232, 245, 238], fontStyle: 'bold' },
                6: { fillColor: [254, 245, 224], fontStyle: 'bold', textColor: [146, 84, 0] },
                8: { cellWidth: 15, fontSize: 6.3 }
            },
            margin: { left: 8, right: 8, bottom: 11 },
            styles: { font: 'helvetica', lineColor: [215, 215, 215], lineWidth: 0.18 },
            didParseCell: function (cellData) {
                if (cellData.section === 'head') {
                    if (cellData.column.index === 2) cellData.cell.styles.fillColor = [4, 120, 87];
                    if (cellData.column.index === 6) cellData.cell.styles.fillColor = [194, 120, 3];
                } else if (cellData.section === 'body') {
                    var c0 = cellData.row.cells[0];
                    var c1 = cellData.row.cells[1];
                    var txt = (c0 && c0.text && c0.text[0]) ? c0.text[0] : '';
                    var txt1 = (c1 && c1.text && c1.text[0]) ? c1.text[0] : '';
                    if (txt1.indexOf('Exp. Eid') !== -1 && cellData.column.index !== 2 && cellData.column.index !== 6) {
                        cellData.cell.styles.fillColor = [238, 247, 241];
                    } else if (txt.indexOf('*') !== -1 && cellData.column.index !== 2 && cellData.column.index !== 6) {
                        cellData.cell.styles.fillColor = [254, 249, 235];
                    } else if (txt.indexOf('Fri') !== -1 && cellData.column.index !== 2 && cellData.column.index !== 6) {
                        cellData.cell.styles.fillColor = [238, 247, 241];
                    }
                }
            }
        });

        // Guard: keep footnotes on page 1 safely above the page number footer
        var yPos = Math.min(doc.lastAutoTable.finalY + 4, 270);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        var notes = [];
        var dstTxt = buildDstNoteEN(payload.dstChanges);
        if (dstTxt) notes.push({ text: dstTxt, warn: false });
        if (payload.is29DayMonth) notes.push({ text: 'Umm al-Qura indicates a 29-day Ramadan this year (subject to moon sighting).', warn: false });
        var warnTxt = buildWarningLineEN(payload, gregSpan);
        if (warnTxt) notes.push({ text: warnTxt, warn: true });
        notes.push({ text: '* Last 10 Days marked with (*). Iqamah times may change. Hijri dates are estimated (+/- 1-2 days).', warn: false });

        for (var k = 0; k < notes.length; k++) {
            doc.setTextColor(notes[k].warn ? 160 : 110, notes[k].warn ? 82 : 110, notes[k].warn ? 0 : 110);
            doc.text(notes[k].text, 8, yPos, { maxWidth: 194 });
            yPos += 3.6;
        }

        addPageNumbers(doc);
        var filename = 'ramadan-' + payload.hijriYear + '-' + gregSpan + '-imsakia.pdf';
        requestExport(filename, doc.output('datauristring'), 'application/pdf');
    }

    function triggerPrint() {
        // Optional native Android PrintManager hook (Phase 3b if added later)
        if (window.AndroidPrint && typeof window.AndroidPrint.printPage === 'function') {
            window.AndroidPrint.printPage();
            return;
        }
        // In native Capacitor Android without PrintManager hook, WebView iframe print may be unsupported:
        // guide user or fall back to EN PDF Share/Print dialog.
        if (window.isNative) {
            exportCurrentScopePDF();
            return;
        }
        window.print();
    }

    function imgToDataUrl(imgEl) {
        try {
            if (!imgEl || !imgEl.naturalWidth) return null;
            var canvas = document.createElement('canvas');
            canvas.width = imgEl.naturalWidth;
            canvas.height = imgEl.naturalHeight;
            var ctx = canvas.getContext('2d');
            ctx.drawImage(imgEl, 0, 0);
            return canvas.toDataURL('image/png');
        } catch (e) {
            console.warn('Logo canvas conversion failed:', e);
            return null;
        }
    }

    function bindClickAll(selector, handler) {
        var els = document.querySelectorAll(selector);
        for (var i = 0; i < els.length; i++) {
            els[i].addEventListener('click', handler);
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        var logoImg = document.querySelector('.page-brand img');
        if (logoImg) {
            if (logoImg.complete && logoImg.naturalWidth > 0) {
                cachedLogoDataUrl = imgToDataUrl(logoImg);
            } else {
                logoImg.addEventListener('load', function () {
                    cachedLogoDataUrl = imgToDataUrl(logoImg);
                });
            }
        }

        bindClickAll('.action-print', triggerPrint);
        bindClickAll('.action-scope-pdf', exportCurrentScopePDF);
        bindClickAll('.action-scope-csv', exportCurrentScopeCSV);
        bindClickAll('.action-year-pdf', exportYearPDF);
        bindClickAll('.action-year-csv', exportYearCSV);
    });
})();
