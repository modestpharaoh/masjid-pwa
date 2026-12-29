(function () {
    'use strict';

    var cfg = window.masjidPwaIqamah || {};
    var rules = Array.isArray(cfg.rules) ? cfg.rules : [];
    var currentTab = 'visual';
    var expandedSet = {}; // Track expanded cards by index (default collapsed for clean overview)
    var dragSrcIdx = null;

    var noticeEl = document.getElementById('mpwaIqamahNotice');
    var cardsEl = document.getElementById('mpwaIqamahCards');
    var jsonTextEl = document.getElementById('mpwaIqamahJsonText');
    var visualPane = document.getElementById('mpwaIqamahVisualPane');
    var jsonPane = document.getElementById('mpwaIqamahJsonPane');
    var metaEl = document.getElementById('mpwaIqamahMeta');
    var revsEl = document.getElementById('mpwaIqamahRevisions');
    var previewDateEl = document.getElementById('mpwaPreviewDate');
    var previewResEl = document.getElementById('mpwaPreviewResult');

    var PRAYERS = ['fajr', 'zuhr', 'asr', 'maghrib', 'isha'];

    function escHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showNotice(msg, type) {
        if (!noticeEl) return;
        noticeEl.className = 'mpwa-notice' + (type ? ' ' + type : '');
        noticeEl.textContent = msg;
        noticeEl.style.display = 'block';
    }

    function defaultRule() {
        return {
            startDate: cfg.todayIso || new Date().toISOString().slice(0, 10),
            description: 'New Schedule Rule',
            fajr: { type: 'offset', value: 20 },
            zuhr: { type: 'offset', value: 20 },
            asr: { type: 'offset', value: 15 },
            maghrib: { type: 'offset', value: 10 },
            isha: { type: 'offset', value: 10 },
            jumuah: [{ time: '13:30', label: 'Men & Women' }],
            hijriOffset: 0
        };
    }

    function dayBeforeIso(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
        var d = new Date(iso + 'T12:00:00Z');
        d.setUTCDate(d.getUTCDate() - 1);
        return d.toISOString().slice(0, 10);
    }

    // Compute effective end date for each rule (day before next chronological startDate)
    function computeEffectiveEnds(list) {
        var dates = list
            .map(function (r) { return r.startDate || ''; })
            .filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); })
            .sort();
        var ends = {};
        list.forEach(function (r, idx) {
            var s = r.startDate || '';
            if (!s) {
                ends[idx] = '—';
                return;
            }
            var nextDate = '';
            for (var i = 0; i < dates.length; i++) {
                if (dates[i] > s) {
                    nextDate = dates[i];
                    break;
                }
            }
            ends[idx] = nextDate ? dayBeforeIso(nextDate) : 'Ongoing';
        });
        return ends;
    }

    function findActiveIndex(list) {
        var today = cfg.todayIso || new Date().toISOString().slice(0, 10);
        var bestIdx = -1;
        var bestDate = '';
        list.forEach(function (r, i) {
            if (r.startDate && r.startDate <= today && r.startDate >= bestDate) {
                bestDate = r.startDate;
                bestIdx = i;
            }
        });
        return bestIdx;
    }

    function updateMeta(source, mtime) {
        if (!metaEl) return;
        var srcLabel = source === 'app-config'
            ? 'Loaded from wp-content/app-config/iqamah-settings.json'
            : (source === 'prod-pwa-fallback' ? 'Bootstrapped from Production PWA default (not yet saved to wp-content/app-config/)' : 'Empty — add rules or import a JSON file');
        metaEl.textContent = srcLabel + (mtime ? (' · Last updated: ' + mtime) : '') + ' · ' + rules.length + ' / ' + (cfg.maxRules || 25) + ' rules (click a header to expand/collapse, drag ⋮⋮ to reorder)';
    }

    function renderCards() {
        if (!cardsEl) return;
        if (!rules.length) {
            cardsEl.innerHTML = '<p class="description">No Iqamah rules yet. Click "+ Add Rule" or "Import JSON".</p>';
            jsonTextEl.value = '[]';
            updateMeta(cfg.source, cfg.mtime);
            return;
        }
        var activeIdx = findActiveIndex(rules);
        var endsMap = computeEffectiveEnds(rules);
        var today = cfg.todayIso || new Date().toISOString().slice(0, 10);

        cardsEl.innerHTML = rules.map(function (rule, idx) {
            var isExpanded = !!expandedSet[idx];
            var isActive = idx === activeIdx;
            var isUpcoming = rule.startDate && rule.startDate > today;
            var badge = isActive
                ? '<span class="mpwa-pill green">Active Today</span>'
                : (isUpcoming ? '<span class="mpwa-pill blue">Upcoming</span>' : '<span class="mpwa-pill">Past</span>');
            var rangeText = (rule.startDate || 'No Date') + ' → ' + (endsMap[idx] || 'Ongoing');

            var prayersHtml = PRAYERS.map(function (p) {
                var pr = rule[p] || { type: 'offset', value: 10 };
                var type = pr.type || 'offset';
                var val = pr.value != null ? pr.value : '';
                var opts = '<option value="offset"' + (type === 'offset' ? ' selected' : '') + '>Offset (min)</option>' +
                    '<option value="fixed"' + (type === 'fixed' ? ' selected' : '') + '>Fixed (HH:MM)</option>';
                if (p === 'isha') {
                    opts += '<option value="maghrib"' + (type === 'maghrib' ? ' selected' : '') + '>Follows Maghrib</option>';
                }
                var valInput = type === 'maghrib'
                    ? '<span class="description" style="font-size:11px;">Combined after Maghrib</span>'
                    : (type === 'offset'
                        ? '<input type="number" min="0" max="120" data-prayer-val="' + p + '" value="' + escHtml(val) + '">'
                        : '<input type="time" data-prayer-val="' + p + '" value="' + escHtml(val) + '">');

                return '<div class="mpwa-prayer-box">' +
                    '<strong>' + p + '</strong>' +
                    '<select data-prayer-type="' + p + '">' + opts + '</select>' +
                    '<div data-prayer-val-wrap="' + p + '">' + valInput + '</div>' +
                    '</div>';
            }).join('');

            var jList = Array.isArray(rule.jumuah) ? rule.jumuah : [];
            var jumuahHtml = jList.map(function (j, jIdx) {
                var jt = typeof j === 'object' ? (j.time || '') : String(j);
                var jl = typeof j === 'object' ? (j.label || '') : '';
                return '<div class="mpwa-jumuah-row" data-jumuah-row="' + jIdx + '">' +
                    '<input type="time" data-jumuah-time value="' + escHtml(jt) + '">' +
                    '<input type="text" data-jumuah-label value="' + escHtml(jl) + '" placeholder="Label (e.g. Men Only, Men & Women)">' +
                    '<button type="button" class="button button-small mpwa-btn-danger" data-remove-jumuah="' + jIdx + '">✕</button>' +
                    '</div>';
            }).join('');

            return '<div class="mpwa-rule-card' + (isActive ? ' is-active' : '') + (isExpanded ? '' : ' is-collapsed') + '" data-rule-idx="' + idx + '" draggable="true">' +
                '<div class="mpwa-rule-head" data-toggle-card="' + idx + '">' +
                '<div class="mpwa-rule-head-left">' +
                '<span class="mpwa-drag-handle" title="Drag to reorder">⋮⋮</span>' +
                '<span class="mpwa-chevron">' + (isExpanded ? '▾' : '▸') + '</span>' +
                '<span class="mpwa-date-range">📅 ' + escHtml(rangeText) + '</span>' +
                '<strong>' + escHtml(rule.description || 'Untitled Rule') + '</strong>' +
                badge +
                '</div>' +
                '<div class="mpwa-toolbar-group" data-no-toggle>' +
                '<button type="button" class="button button-small" data-dup-rule="' + idx + '">Duplicate</button>' +
                '<button type="button" class="button button-small mpwa-btn-danger" data-del-rule="' + idx + '">Delete</button>' +
                '</div>' +
                '</div>' +
                '<div class="mpwa-rule-body">' +
                '<div class="mpwa-form-grid">' +
                '<div class="mpwa-field"><label>Effective Start Date</label><input type="date" data-field="startDate" value="' + escHtml(rule.startDate || '') + '"></div>' +
                '<div class="mpwa-field" style="grid-column:span 2;"><label>Description</label><input type="text" data-field="description" value="' + escHtml(rule.description || '') + '"></div>' +
                '<div class="mpwa-field"><label>Hijri Offset (-3 to +3)</label><input type="number" min="-3" max="3" data-field="hijriOffset" value="' + escHtml(rule.hijriOffset != null ? rule.hijriOffset : 0) + '"></div>' +
                '</div>' +
                '<div class="mpwa-prayers-row">' + prayersHtml + '</div>' +
                '<div><label style="font-size:12px;font-weight:600;color:#475569;display:block;margin-bottom:6px;">Jumuah Shifts (max 3)</label>' +
                '<div class="mpwa-jumuah-list">' + jumuahHtml + '</div>' +
                (jList.length < 3 ? '<button type="button" class="button button-small" data-add-jumuah="' + idx + '" style="margin-top:8px;">+ Add Jumuah Shift</button>' : '') +
                '</div>' +
                '</div>' +
                '</div>';
        }).join('');

        jsonTextEl.value = JSON.stringify(rules, null, 2);
        updateMeta(cfg.source, cfg.mtime);
    }

    function readRulesFromDom() {
        var cards = cardsEl.querySelectorAll('[data-rule-idx]');
        var next = [];
        cards.forEach(function (card) {
            var item = {
                startDate: card.querySelector('[data-field="startDate"]').value.trim(),
                description: card.querySelector('[data-field="description"]').value.trim()
            };
            PRAYERS.forEach(function (p) {
                var type = card.querySelector('[data-prayer-type="' + p + '"]').value;
                if (type === 'maghrib') {
                    item[p] = { type: 'maghrib' };
                } else {
                    var valEl = card.querySelector('[data-prayer-val="' + p + '"]');
                    var v = valEl ? valEl.value : '';
                    item[p] = {
                        type: type,
                        value: type === 'offset' ? Number(v || 0) : String(v || '').trim()
                    };
                }
            });
            var jRows = card.querySelectorAll('[data-jumuah-row]');
            item.jumuah = [];
            jRows.forEach(function (jr) {
                var t = jr.querySelector('[data-jumuah-time]').value.trim();
                var l = jr.querySelector('[data-jumuah-label]').value.trim();
                if (t) item.jumuah.push({ time: t, label: l });
            });
            item.hijriOffset = Number(card.querySelector('[data-field="hijriOffset"]').value || 0);
            next.push(item);
        });
        return next;
    }

    function getCurrentJsonPayload() {
        if (currentTab === 'json') {
            var parsed = JSON.parse(jsonTextEl.value);
            rules = parsed;
            return JSON.stringify(parsed);
        }
        rules = readRulesFromDom();
        jsonTextEl.value = JSON.stringify(rules, null, 2);
        return JSON.stringify(rules);
    }

    function renderRevisions(revs) {
        if (!revsEl) return;
        if (!Array.isArray(revs) || !revs.length) {
            revsEl.innerHTML = '<p class="description">No saved revisions yet.</p>';
            return;
        }
        var rows = revs.map(function (r) {
            return '<tr>' +
                '<td>#' + escHtml(r.id) + '</td>' +
                '<td>' + escHtml(r.created_at) + '</td>' +
                '<td>' + escHtml(r.user) + '</td>' +
                '<td>' + escHtml(r.summary) + '</td>' +
                '<td><button type="button" class="button button-small" data-restore-rev="' + escHtml(r.id) + '">Restore</button></td>' +
                '</tr>';
        }).join('');
        revsEl.innerHTML = '<table class="mpwa-rev-table"><thead><tr><th>ID</th><th>Timestamp</th><th>User</th><th>Summary</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }

    function postForm(action, fields) {
        var fd = new FormData();
        fd.append('action', action);
        fd.append('nonce', cfg.nonce);
        Object.keys(fields || {}).forEach(function (k) { fd.append(k, fields[k]); });
        return fetch(cfg.ajaxUrl, { method: 'POST', body: fd }).then(function (r) { return r.json(); });
    }

    function saveAll() {
        var payload;
        try {
            payload = getCurrentJsonPayload();
        } catch (err) {
            showNotice('Invalid JSON: ' + err.message, 'error');
            return;
        }
        var summaryEl = document.getElementById('mpwaIqamahSummary');
        var summary = summaryEl ? summaryEl.value.trim() : '';

        postForm('masjid_pwa_save_iqamah', { payload: payload, summary: summary }).then(function (res) {
            if (res && res.success) {
                rules = res.data.data || [];
                cfg.source = 'app-config';
                cfg.mtime = res.data.mtime || '';
                renderCards();
                renderRevisions(res.data.revisions || []);
                if (summaryEl) summaryEl.value = '';
                showNotice('Saved ' + res.data.count + ' Iqamah rule(s) to wp-content/app-config/iqamah-settings.json!', '');
            } else {
                showNotice((res && res.data && res.data.message) || 'Save failed.', 'error');
            }
        }).catch(function () {
            showNotice('Network error while saving schedule.', 'error');
        });
    }

    function runPreview() {
        var payload;
        try {
            payload = getCurrentJsonPayload();
        } catch (err) {
            showNotice('Fix JSON errors before running preview: ' + err.message, 'error');
            return;
        }
        var dateVal = previewDateEl ? previewDateEl.value : (cfg.todayIso || '');
        previewResEl.innerHTML = '<p class="description">Calculating...</p>';
        postForm('masjid_pwa_preview_iqamah', { date: dateVal, payload: payload }).then(function (res) {
            if (!res || !res.success) {
                previewResEl.innerHTML = '<div class="mpwa-notice error">' + escHtml((res && res.data && res.data.message) || 'Preview failed.') + '</div>';
                return;
            }
            var d = res.data;
            var jStr = (Array.isArray(d.jumuah) ? d.jumuah : []).map(function (j) {
                return typeof j === 'object' ? (j.time + (j.label ? ' (' + j.label + ')' : '')) : String(j);
            }).join(' · ') || '—';

            previewResEl.innerHTML =
                '<p style="margin:10px 0 4px;font-size:13px;"><strong>' + escHtml(d.d_date) + '</strong> · Hijri: <strong>' + escHtml(d.hijri_date_convert) + '</strong> · DST: <strong>' + (d.is_dst ? 'Yes (+1h)' : 'No') + '</strong> · TZ: <code>' + escHtml(d.timezone) + '</code> · Active Rule: <em>' + escHtml(d.active_rule_start + ' — ' + d.active_rule_desc) + '</em></p>' +
                '<table class="mpwa-preview-table"><thead><tr><th>Prayer</th><th>Fajr</th><th>Sunrise</th><th>Zuhr</th><th>Asr</th><th>Maghrib</th><th>Isha</th><th>Jumuah</th></tr></thead>' +
                '<tbody>' +
                '<tr><td><strong>Azan</strong></td><td>' + escHtml(d.fajr_begins.slice(0, 5)) + '</td><td>' + escHtml(d.sunrise.slice(0, 5)) + '</td><td>' + escHtml(d.zuhr_begins.slice(0, 5)) + '</td><td>' + escHtml(d.asr_mithl_1.slice(0, 5)) + '</td><td>' + escHtml(d.maghrib_begins.slice(0, 5)) + '</td><td>' + escHtml(d.isha_begins.slice(0, 5)) + '</td><td rowspan="2">' + escHtml(jStr) + '</td></tr>' +
                '<tr><td><strong>Iqamah</strong></td><td>' + escHtml(d.fajr_jamah.slice(0, 5)) + '</td><td>—</td><td>' + escHtml(d.zuhr_jamah.slice(0, 5)) + '</td><td>' + escHtml(d.asr_jamah.slice(0, 5)) + '</td><td>' + escHtml(d.maghrib_jamah.slice(0, 5)) + '</td><td>' + escHtml(d.isha_jamah.slice(0, 5)) + '</td></tr>' +
                '</tbody></table>';
        });
    }

    // Tab switching
    document.querySelectorAll('[data-iqamah-tab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var nextTab = btn.getAttribute('data-iqamah-tab');
            if (nextTab === currentTab) return;
            if (nextTab === 'json') {
                rules = readRulesFromDom();
                jsonTextEl.value = JSON.stringify(rules, null, 2);
            } else {
                try {
                    var parsed = JSON.parse(jsonTextEl.value);
                    if (!Array.isArray(parsed)) throw new Error('Must be a JSON array');
                    rules = parsed;
                    renderCards();
                } catch (err) {
                    showNotice('Cannot switch to Visual Editor — fix JSON first: ' + err.message, 'error');
                    return;
                }
            }
            currentTab = nextTab;
            document.querySelectorAll('[data-iqamah-tab]').forEach(function (b) {
                b.classList.toggle('active', b.getAttribute('data-iqamah-tab') === currentTab);
            });
            visualPane.style.display = currentTab === 'visual' ? '' : 'none';
            jsonPane.style.display = currentTab === 'json' ? '' : 'none';
        });
    });

    // Drag and Drop sorting
    cardsEl.addEventListener('dragstart', function (e) {
        var card = e.target.closest('[data-rule-idx]');
        if (!card) return;
        // Avoid accidental drag while selecting text inside inputs
        if (e.target.closest('input, select, textarea, button')) {
            e.preventDefault();
            return;
        }
        dragSrcIdx = Number(card.getAttribute('data-rule-idx'));
        card.classList.add('mpwa-dragging');
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(dragSrcIdx));
        }
    });

    cardsEl.addEventListener('dragover', function (e) {
        var card = e.target.closest('[data-rule-idx]');
        if (!card || dragSrcIdx === null) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        cardsEl.querySelectorAll('.mpwa-drag-over').forEach(function (el) { el.classList.remove('mpwa-drag-over'); });
        if (Number(card.getAttribute('data-rule-idx')) !== dragSrcIdx) {
            card.classList.add('mpwa-drag-over');
        }
    });

    cardsEl.addEventListener('dragleave', function (e) {
        var card = e.target.closest('[data-rule-idx]');
        if (card) card.classList.remove('mpwa-drag-over');
    });

    cardsEl.addEventListener('drop', function (e) {
        var card = e.target.closest('[data-rule-idx]');
        if (!card || dragSrcIdx === null) return;
        e.preventDefault();
        var targetIdx = Number(card.getAttribute('data-rule-idx'));
        if (targetIdx !== dragSrcIdx) {
            rules = readRulesFromDom();
            var movedRule = rules.splice(dragSrcIdx, 1)[0];
            rules.splice(targetIdx, 0, movedRule);
            // Remap expanded state cleanly
            var oldExp = rules.map(function (_, i) { return !!expandedSet[i]; });
            var movedExp = oldExp.splice(dragSrcIdx, 1)[0];
            oldExp.splice(targetIdx, 0, movedExp);
            expandedSet = {};
            oldExp.forEach(function (val, i) { if (val) expandedSet[i] = true; });
            renderCards();
        }
        dragSrcIdx = null;
    });

    cardsEl.addEventListener('dragend', function () {
        dragSrcIdx = null;
        cardsEl.querySelectorAll('.mpwa-dragging, .mpwa-drag-over').forEach(function (el) {
            el.classList.remove('mpwa-dragging', 'mpwa-drag-over');
        });
    });

    // Card interactions
    cardsEl.addEventListener('change', function (e) {
        var sel = e.target.closest('[data-prayer-type]');
        if (sel) {
            rules = readRulesFromDom();
            var idx = Number(sel.closest('[data-rule-idx]').getAttribute('data-rule-idx'));
            var p = sel.getAttribute('data-prayer-type');
            if (sel.value === 'maghrib') {
                rules[idx][p] = { type: 'maghrib' };
            } else if (sel.value === 'fixed') {
                rules[idx][p] = { type: 'fixed', value: '20:30' };
            } else {
                rules[idx][p] = { type: 'offset', value: 15 };
            }
            expandedSet[idx] = true;
            renderCards();
        }
    });

    cardsEl.addEventListener('click', function (e) {
        var dup = e.target.closest('[data-dup-rule]');
        if (dup) {
            rules = readRulesFromDom();
            var idx = Number(dup.getAttribute('data-dup-rule'));
            rules.splice(idx + 1, 0, JSON.parse(JSON.stringify(rules[idx])));
            var nextExp = {};
            Object.keys(expandedSet).forEach(function (k) {
                var n = Number(k);
                if (expandedSet[k]) nextExp[n > idx ? n + 1 : n] = true;
            });
            nextExp[idx + 1] = true;
            expandedSet = nextExp;
            renderCards();
            return;
        }
        var del = e.target.closest('[data-del-rule]');
        if (del) {
            rules = readRulesFromDom();
            var dIdx = Number(del.getAttribute('data-del-rule'));
            rules.splice(dIdx, 1);
            var remExp = {};
            Object.keys(expandedSet).forEach(function (k) {
                var n = Number(k);
                if (expandedSet[k] && n !== dIdx) remExp[n > dIdx ? n - 1 : n] = true;
            });
            expandedSet = remExp;
            renderCards();
            return;
        }
        var addJ = e.target.closest('[data-add-jumuah]');
        if (addJ) {
            rules = readRulesFromDom();
            var jRuleIdx = Number(addJ.getAttribute('data-add-jumuah'));
            rules[jRuleIdx].jumuah = rules[jRuleIdx].jumuah || [];
            if (rules[jRuleIdx].jumuah.length < 3) {
                rules[jRuleIdx].jumuah.push({ time: '13:30', label: '' });
                expandedSet[jRuleIdx] = true;
                renderCards();
            }
            return;
        }
        var remJ = e.target.closest('[data-remove-jumuah]');
        if (remJ) {
            rules = readRulesFromDom();
            var rIdx = Number(remJ.closest('[data-rule-idx]').getAttribute('data-rule-idx'));
            var jIdx = Number(remJ.getAttribute('data-remove-jumuah'));
            rules[rIdx].jumuah.splice(jIdx, 1);
            expandedSet[rIdx] = true;
            renderCards();
            return;
        }
        var toggleHead = e.target.closest('[data-toggle-card]');
        if (toggleHead && !e.target.closest('[data-no-toggle]')) {
            var tIdx = Number(toggleHead.getAttribute('data-toggle-card'));
            var cardEl = toggleHead.closest('[data-rule-idx]');
            var nowExpanded = !expandedSet[tIdx];
            expandedSet[tIdx] = nowExpanded;
            if (cardEl) {
                cardEl.classList.toggle('is-collapsed', !nowExpanded);
                var chev = cardEl.querySelector('.mpwa-chevron');
                if (chev) chev.textContent = nowExpanded ? '▾' : '▸';
            }
        }
    });

    document.getElementById('mpwaAddIqamahRuleBtn').addEventListener('click', function () {
        if (currentTab === 'visual') rules = readRulesFromDom();
        rules.push(defaultRule());
        expandedSet[rules.length - 1] = true;
        renderCards();
    });

    document.getElementById('mpwaExpandAllIqamahBtn').addEventListener('click', function () {
        if (currentTab === 'visual') rules = readRulesFromDom();
        expandedSet = {};
        rules.forEach(function (_, i) { expandedSet[i] = true; });
        renderCards();
    });

    document.getElementById('mpwaCollapseAllIqamahBtn').addEventListener('click', function () {
        if (currentTab === 'visual') rules = readRulesFromDom();
        expandedSet = {};
        renderCards();
    });

    document.getElementById('mpwaSortIqamahBtn').addEventListener('click', function () {
        if (currentTab === 'visual') rules = readRulesFromDom();
        rules.sort(function (a, b) {
            return String(a.startDate || '').localeCompare(String(b.startDate || ''));
        });
        expandedSet = {};
        renderCards();
        showNotice('Sorted rules chronologically by Start Date. Click "Save & Publish Schedule" to persist.', '');
    });

    document.getElementById('mpwaImportIqamahFile').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        file.text().then(function (txt) {
            var parsed = JSON.parse(txt);
            if (!Array.isArray(parsed)) throw new Error('Expected a JSON array');
            rules = parsed;
            expandedSet = {};
            renderCards();
            showNotice('Imported ' + rules.length + ' rule(s). Review and click "Save & Publish Schedule" to make live.', 'warn');
        }).catch(function (err) {
            showNotice('Import failed: ' + err.message, 'error');
        });
        e.target.value = '';
    });

    document.getElementById('mpwaExportIqamahBtn').addEventListener('click', function () {
        try {
            var payload = JSON.stringify(JSON.parse(getCurrentJsonPayload()), null, 2) + '\n';
            var blob = new Blob([payload], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'iqamah-settings.json';
            a.click();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        } catch (err) {
            showNotice('Cannot export invalid JSON: ' + err.message, 'error');
        }
    });

    document.getElementById('mpwaSaveIqamahBtn').addEventListener('click', saveAll);
    document.getElementById('mpwaSaveIqamahBtnBottom').addEventListener('click', saveAll);
    document.getElementById('mpwaRunPreviewBtn').addEventListener('click', runPreview);

    revsEl.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-restore-rev]');
        if (!btn) return;
        var revId = btn.getAttribute('data-restore-rev');
        if (!window.confirm('Restore Iqamah schedule to revision #' + revId + '?')) return;
        postForm('masjid_pwa_restore_iqamah', { revision_id: revId }).then(function (res) {
            if (res && res.success) {
                rules = res.data.data || [];
                cfg.source = 'app-config';
                cfg.mtime = res.data.mtime || '';
                expandedSet = {};
                renderCards();
                renderRevisions(res.data.revisions || []);
                showNotice('Restored Iqamah schedule from revision #' + revId + '.', '');
            } else {
                showNotice((res && res.data && res.data.message) || 'Restore failed.', 'error');
            }
        });
    });

    if (previewDateEl) previewDateEl.value = cfg.todayIso || new Date().toISOString().slice(0, 10);
    renderCards();
    renderRevisions(cfg.revisions || []);
})();
