(function () {
    'use strict';

    var cfg = window.masjidPwaNotifications || {};
    var items = Array.isArray(cfg.items) ? cfg.items : [];
    var currentTab = 'visual';
    var statusFilter = 'all';
    var expandedSet = {}; // Default collapsed for clean summary overview
    var dragSrcIdx = null;

    var noticeEl = document.getElementById('mpwaNotifsNotice');
    var cardsEl = document.getElementById('mpwaNotifsCards');
    var jsonTextEl = document.getElementById('mpwaNotifsJsonText');
    var visualPane = document.getElementById('mpwaNotifsVisualPane');
    var jsonPane = document.getElementById('mpwaNotifsJsonPane');
    var metaEl = document.getElementById('mpwaNotifsMeta');
    var revsEl = document.getElementById('mpwaNotifsRevisions');
    var filterEl = document.getElementById('mpwaNotifsFilter');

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

    function getStatus(item) {
        var today = cfg.todayIso || new Date().toISOString().slice(0, 10);
        if (item.endDate && item.endDate < today) return 'expired';
        if (item.startDate && item.startDate > today) return 'scheduled';
        return 'active';
    }

    function defaultItem() {
        var today = cfg.todayIso || new Date().toISOString().slice(0, 10);
        return {
            message: '',
            startDate: today,
            endDate: today,
            duration: 10,
            important: false,
            fontSize: 3,
            qrLink: '',
            'hide-in-portrait': false,
            'tv-only': false
        };
    }

    function updateMeta(source, mtime) {
        if (!metaEl) return;
        var srcLabel = source === 'app-config'
            ? 'Loaded from wp-content/app-config/notifications.json'
            : (source === 'prod-pwa-fallback' ? 'Bootstrapped from Production PWA default (not yet saved to wp-content/app-config/)' : 'Empty — add announcements or import a JSON file');
        metaEl.textContent = srcLabel + (mtime ? (' · Last updated: ' + mtime) : '') + ' · ' + items.length + ' / ' + (cfg.maxItems || 30) + ' announcements (click a header to expand/collapse, drag ⋮⋮ to reorder)';
    }

    function renderCards() {
        if (!cardsEl) return;
        if (!items.length) {
            cardsEl.innerHTML = '<p class="description">No announcements yet. Click "+ Add Announcement" or "Import JSON".</p>';
            jsonTextEl.value = '[]';
            updateMeta(cfg.source, cfg.mtime);
            return;
        }

        cardsEl.innerHTML = items.map(function (it, idx) {
            var isExpanded = !!expandedSet[idx];
            var st = getStatus(it);
            var hidden = (statusFilter !== 'all' && statusFilter !== st);
            var pill = st === 'active'
                ? '<span class="mpwa-pill green">Active Now</span>'
                : (st === 'scheduled' ? '<span class="mpwa-pill blue">Scheduled</span>' : '<span class="mpwa-pill red">Expired</span>');
            var firstLine = String(it.message || 'New Announcement').split('\n')[0].slice(0, 68);
            var rangeText = (it.startDate || 'Always') + ' → ' + (it.endDate || 'Ongoing');

            return '<div class="mpwa-rule-card' + (st === 'active' ? ' is-active' : '') + (isExpanded ? '' : ' is-collapsed') + '" data-notif-idx="' + idx + '" draggable="true"' + (hidden ? ' style="display:none;"' : '') + '>' +
                '<div class="mpwa-rule-head" data-toggle-ncard="' + idx + '">' +
                '<div class="mpwa-rule-head-left">' +
                '<span class="mpwa-drag-handle" title="Drag to reorder">⋮⋮</span>' +
                '<span class="mpwa-chevron">' + (isExpanded ? '▾' : '▸') + '</span>' +
                '<strong>#' + (idx + 1) + '</strong>' +
                '<span class="mpwa-date-range">📅 ' + escHtml(rangeText) + '</span>' +
                '<span>' + escHtml(firstLine) + '</span>' +
                pill +
                (it.important ? '<span class="mpwa-pill amber">Important</span>' : '') +
                (it['tv-only'] ? '<span class="mpwa-pill">TV Only</span>' : '') +
                '</div>' +
                '<div class="mpwa-toolbar-group" data-no-toggle>' +
                '<button type="button" class="button button-small" data-move-up="' + idx + '"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button type="button" class="button button-small" data-move-down="' + idx + '"' + (idx === items.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '<button type="button" class="button button-small" data-dup-notif="' + idx + '">Duplicate</button>' +
                '<button type="button" class="button button-small mpwa-btn-danger" data-del-notif="' + idx + '">Delete</button>' +
                '</div>' +
                '</div>' +
                '<div class="mpwa-rule-body">' +
                '<div class="mpwa-field" style="margin-bottom:12px;">' +
                '<label>Announcement Message (supports emojis & line breaks)</label>' +
                '<textarea rows="3" data-nfield="message">' + escHtml(it.message || '') + '</textarea>' +
                '</div>' +
                '<div class="mpwa-form-grid">' +
                '<div class="mpwa-field"><label>Start Date</label><input type="date" data-nfield="startDate" value="' + escHtml(it.startDate || '') + '"></div>' +
                '<div class="mpwa-field"><label>End Date</label><input type="date" data-nfield="endDate" value="' + escHtml(it.endDate || '') + '"></div>' +
                '<div class="mpwa-field"><label>Duration (seconds)</label><input type="number" min="1" max="120" data-nfield="duration" value="' + escHtml(it.duration != null ? it.duration : 10) + '"></div>' +
                '<div class="mpwa-field"><label>Font Size (1–5)</label><input type="number" min="1" max="5" data-nfield="fontSize" value="' + escHtml(it.fontSize != null ? it.fontSize : 3) + '"></div>' +
                '<div class="mpwa-field" style="grid-column:span 2;"><label>QR Link URL (optional, http/https only)</label><input type="url" data-nfield="qrLink" value="' + escHtml(it.qrLink || '') + '" placeholder="https://..."></div>' +
                '</div>' +
                '<div class="mpwa-toolbar-group">' +
                '<label><input type="checkbox" data-nfield="important"' + (it.important ? ' checked' : '') + '> Important highlight</label>' +
                '<label><input type="checkbox" data-nfield="hide-in-portrait"' + (it['hide-in-portrait'] ? ' checked' : '') + '> Hide in mobile portrait</label>' +
                '<label><input type="checkbox" data-nfield="tv-only"' + (it['tv-only'] ? ' checked' : '') + '> TV screens only</label>' +
                '</div>' +
                '</div>' +
                '</div>';
        }).join('');

        jsonTextEl.value = JSON.stringify(items, null, 2);
        updateMeta(cfg.source, cfg.mtime);
    }

    function readItemsFromDom() {
        var cards = cardsEl.querySelectorAll('[data-notif-idx]');
        var next = [];
        cards.forEach(function (card) {
            next.push({
                message: card.querySelector('[data-nfield="message"]').value,
                startDate: card.querySelector('[data-nfield="startDate"]').value.trim(),
                endDate: card.querySelector('[data-nfield="endDate"]').value.trim(),
                duration: Number(card.querySelector('[data-nfield="duration"]').value || 10),
                important: card.querySelector('[data-nfield="important"]').checked,
                fontSize: Number(card.querySelector('[data-nfield="fontSize"]').value || 3),
                qrLink: card.querySelector('[data-nfield="qrLink"]').value.trim(),
                'hide-in-portrait': card.querySelector('[data-nfield="hide-in-portrait"]').checked,
                'tv-only': card.querySelector('[data-nfield="tv-only"]').checked
            });
        });
        return next;
    }

    function getCurrentJsonPayload() {
        if (currentTab === 'json') {
            var parsed = JSON.parse(jsonTextEl.value);
            items = parsed;
            return JSON.stringify(parsed);
        }
        items = readItemsFromDom();
        jsonTextEl.value = JSON.stringify(items, null, 2);
        return JSON.stringify(items);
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
                '<td><button type="button" class="button button-small" data-restore-nrev="' + escHtml(r.id) + '">Restore</button></td>' +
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
        var summaryEl = document.getElementById('mpwaNotifsSummary');
        var summary = summaryEl ? summaryEl.value.trim() : '';

        postForm('masjid_pwa_save_notifications', { payload: payload, summary: summary }).then(function (res) {
            if (res && res.success) {
                items = res.data.data || [];
                cfg.source = 'app-config';
                cfg.mtime = res.data.mtime || '';
                renderCards();
                renderRevisions(res.data.revisions || []);
                if (summaryEl) summaryEl.value = '';
                showNotice('Saved ' + res.data.count + ' announcement(s) to wp-content/app-config/notifications.json!', '');
            } else {
                showNotice((res && res.data && res.data.message) || 'Save failed.', 'error');
            }
        }).catch(function () {
            showNotice('Network error while saving announcements.', 'error');
        });
    }

    function moveItem(fromIdx, toIdx) {
        if (fromIdx === toIdx || toIdx < 0 || toIdx >= items.length) return;
        items = readItemsFromDom();
        var moved = items.splice(fromIdx, 1)[0];
        items.splice(toIdx, 0, moved);
        var expArr = items.map(function (_, i) { return !!expandedSet[i]; });
        var movedExp = expArr.splice(fromIdx, 1)[0];
        expArr.splice(toIdx, 0, movedExp);
        expandedSet = {};
        expArr.forEach(function (val, i) { if (val) expandedSet[i] = true; });
        renderCards();
    }

    document.querySelectorAll('[data-notifs-tab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var nextTab = btn.getAttribute('data-notifs-tab');
            if (nextTab === currentTab) return;
            if (nextTab === 'json') {
                items = readItemsFromDom();
                jsonTextEl.value = JSON.stringify(items, null, 2);
            } else {
                try {
                    var parsed = JSON.parse(jsonTextEl.value);
                    if (!Array.isArray(parsed)) throw new Error('Must be a JSON array');
                    items = parsed;
                    renderCards();
                } catch (err) {
                    showNotice('Cannot switch to Visual Editor — fix JSON first: ' + err.message, 'error');
                    return;
                }
            }
            currentTab = nextTab;
            document.querySelectorAll('[data-notifs-tab]').forEach(function (b) {
                b.classList.toggle('active', b.getAttribute('data-notifs-tab') === currentTab);
            });
            visualPane.style.display = currentTab === 'visual' ? '' : 'none';
            jsonPane.style.display = currentTab === 'json' ? '' : 'none';
        });
    });

    if (filterEl) {
        filterEl.addEventListener('change', function () {
            if (currentTab === 'visual') items = readItemsFromDom();
            statusFilter = filterEl.value;
            renderCards();
        });
    }

    // Drag and Drop sorting
    cardsEl.addEventListener('dragstart', function (e) {
        var card = e.target.closest('[data-notif-idx]');
        if (!card) return;
        if (e.target.closest('input, select, textarea, button')) {
            e.preventDefault();
            return;
        }
        dragSrcIdx = Number(card.getAttribute('data-notif-idx'));
        card.classList.add('mpwa-dragging');
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(dragSrcIdx));
        }
    });

    cardsEl.addEventListener('dragover', function (e) {
        var card = e.target.closest('[data-notif-idx]');
        if (!card || dragSrcIdx === null) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        cardsEl.querySelectorAll('.mpwa-drag-over').forEach(function (el) { el.classList.remove('mpwa-drag-over'); });
        if (Number(card.getAttribute('data-notif-idx')) !== dragSrcIdx) {
            card.classList.add('mpwa-drag-over');
        }
    });

    cardsEl.addEventListener('dragleave', function (e) {
        var card = e.target.closest('[data-notif-idx]');
        if (card) card.classList.remove('mpwa-drag-over');
    });

    cardsEl.addEventListener('drop', function (e) {
        var card = e.target.closest('[data-notif-idx]');
        if (!card || dragSrcIdx === null) return;
        e.preventDefault();
        var targetIdx = Number(card.getAttribute('data-notif-idx'));
        moveItem(dragSrcIdx, targetIdx);
        dragSrcIdx = null;
    });

    cardsEl.addEventListener('dragend', function () {
        dragSrcIdx = null;
        cardsEl.querySelectorAll('.mpwa-dragging, .mpwa-drag-over').forEach(function (el) {
            el.classList.remove('mpwa-dragging', 'mpwa-drag-over');
        });
    });

    cardsEl.addEventListener('click', function (e) {
        var up = e.target.closest('[data-move-up]');
        if (up) {
            var i = Number(up.getAttribute('data-move-up'));
            moveItem(i, i - 1);
            return;
        }
        var dn = e.target.closest('[data-move-down]');
        if (dn) {
            var j = Number(dn.getAttribute('data-move-down'));
            moveItem(j, j + 1);
            return;
        }
        var dup = e.target.closest('[data-dup-notif]');
        if (dup) {
            items = readItemsFromDom();
            var dIdx = Number(dup.getAttribute('data-dup-notif'));
            items.splice(dIdx + 1, 0, JSON.parse(JSON.stringify(items[dIdx])));
            var nextExp = {};
            Object.keys(expandedSet).forEach(function (k) {
                var n = Number(k);
                if (expandedSet[k]) nextExp[n > dIdx ? n + 1 : n] = true;
            });
            nextExp[dIdx + 1] = true;
            expandedSet = nextExp;
            renderCards();
            return;
        }
        var del = e.target.closest('[data-del-notif]');
        if (del) {
            items = readItemsFromDom();
            var remIdx = Number(del.getAttribute('data-del-notif'));
            items.splice(remIdx, 1);
            var remExp = {};
            Object.keys(expandedSet).forEach(function (k) {
                var n = Number(k);
                if (expandedSet[k] && n !== remIdx) remExp[n > remIdx ? n - 1 : n] = true;
            });
            expandedSet = remExp;
            renderCards();
            return;
        }
        var toggleHead = e.target.closest('[data-toggle-ncard]');
        if (toggleHead && !e.target.closest('[data-no-toggle]')) {
            var tIdx = Number(toggleHead.getAttribute('data-toggle-ncard'));
            var cardEl = toggleHead.closest('[data-notif-idx]');
            var nowExpanded = !expandedSet[tIdx];
            expandedSet[tIdx] = nowExpanded;
            if (cardEl) {
                cardEl.classList.toggle('is-collapsed', !nowExpanded);
                var chev = cardEl.querySelector('.mpwa-chevron');
                if (chev) chev.textContent = nowExpanded ? '▾' : '▸';
            }
        }
    });

    document.getElementById('mpwaAddNotifBtn').addEventListener('click', function () {
        if (currentTab === 'visual') items = readItemsFromDom();
        statusFilter = 'all';
        if (filterEl) filterEl.value = 'all';
        items.unshift(defaultItem());
        var shifted = {};
        Object.keys(expandedSet).forEach(function (k) {
            if (expandedSet[k]) shifted[Number(k) + 1] = true;
        });
        shifted[0] = true;
        expandedSet = shifted;
        renderCards();
    });

    document.getElementById('mpwaExpandAllNotifsBtn').addEventListener('click', function () {
        if (currentTab === 'visual') items = readItemsFromDom();
        expandedSet = {};
        items.forEach(function (_, i) { expandedSet[i] = true; });
        renderCards();
    });

    document.getElementById('mpwaCollapseAllNotifsBtn').addEventListener('click', function () {
        if (currentTab === 'visual') items = readItemsFromDom();
        expandedSet = {};
        renderCards();
    });

    document.getElementById('mpwaImportNotifsFile').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        file.text().then(function (txt) {
            var parsed = JSON.parse(txt);
            if (!Array.isArray(parsed)) throw new Error('Expected a JSON array');
            items = parsed;
            expandedSet = {};
            renderCards();
            showNotice('Imported ' + items.length + ' announcement(s). Click "Save & Publish Announcements" to make live.', 'warn');
        }).catch(function (err) {
            showNotice('Import failed: ' + err.message, 'error');
        });
        e.target.value = '';
    });

    document.getElementById('mpwaExportNotifsBtn').addEventListener('click', function () {
        try {
            var payload = JSON.stringify(JSON.parse(getCurrentJsonPayload()), null, 2) + '\n';
            var blob = new Blob([payload], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'notifications.json';
            a.click();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        } catch (err) {
            showNotice('Cannot export invalid JSON: ' + err.message, 'error');
        }
    });

    document.getElementById('mpwaSaveNotifsBtn').addEventListener('click', saveAll);
    document.getElementById('mpwaSaveNotifsBtnBottom').addEventListener('click', saveAll);

    revsEl.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-restore-nrev]');
        if (!btn) return;
        var revId = btn.getAttribute('data-restore-nrev');
        if (!window.confirm('Restore announcements to revision #' + revId + '?')) return;
        postForm('masjid_pwa_restore_notifications', { revision_id: revId }).then(function (res) {
            if (res && res.success) {
                items = res.data.data || [];
                cfg.source = 'app-config';
                cfg.mtime = res.data.mtime || '';
                expandedSet = {};
                renderCards();
                renderRevisions(res.data.revisions || []);
                showNotice('Restored announcements from revision #' + revId + '.', '');
            } else {
                showNotice((res && res.data && res.data.message) || 'Restore failed.', 'error');
            }
        });
    });

    renderCards();
    renderRevisions(cfg.revisions || []);
})();
