(function () {
    'use strict';

    var cfg = window.masjidPwaSettings || {};
    var form = document.getElementById('mpwaSettingsForm');
    var noticeEl = document.getElementById('mpwaSettingsNotice');
    var selfTestOut = document.getElementById('mpwaSelfTestOutput');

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

    function postForm(action, fields) {
        var fd = new FormData();
        fd.append('action', action);
        fd.append('nonce', cfg.nonce);
        Object.keys(fields || {}).forEach(function (k) { fd.append(k, fields[k]); });
        return fetch(cfg.ajaxUrl, { method: 'POST', body: fd }).then(function (r) { return r.json(); });
    }

    function collectSettings() {
        var obj = {};
        ['prod_slug', 'dev_slug', 'backup_retention', 'cors_origin', 'timezone_override', 'isha_maghrib_offset', 'max_iqamah_rules', 'max_notifications'].forEach(function (k) {
            if (form.elements[k]) obj[k] = form.elements[k].value;
        });
        ['dev_enabled', 'cors_enabled', 'legacy_api_enabled', 'legacy_static_mirror', 'delete_data_on_uninstall'].forEach(function (k) {
            if (form.elements[k]) obj[k] = form.elements[k].checked;
        });
        return obj;
    }

    function collectRoleMatrix() {
        var roles = {};
        form.querySelectorAll('[data-role-cap]').forEach(function (cb) {
            var r = cb.getAttribute('data-role');
            var c = cb.getAttribute('data-cap');
            roles[r] = roles[r] || {};
            roles[r][c] = cb.checked;
        });
        return roles;
    }

    var saveBtn = document.getElementById('mpwaSaveSettingsBtn');
    if (saveBtn && form) {
        saveBtn.addEventListener('click', function () {
            saveBtn.disabled = true;
            postForm('masjid_pwa_save_settings', {
                settings: JSON.stringify(collectSettings()),
                roles: JSON.stringify(collectRoleMatrix())
            }).then(function (res) {
                saveBtn.disabled = false;
                if (res && res.success) {
                    var ap = document.getElementById('mpwaApacheSnippet');
                    var ng = document.getElementById('mpwaNginxSnippet');
                    if (ap && res.data.apache) ap.textContent = res.data.apache;
                    if (ng && res.data.nginx) ng.textContent = res.data.nginx;
                    var htOk = res.data.htaccess && res.data.htaccess.root && res.data.htaccess.root.ok;
                    showNotice(
                        htOk
                            ? 'Settings, role permissions, and .htaccess rules saved!'
                            : 'Settings & roles saved (root .htaccess not writable — copy rules from Diagnostics below).',
                        htOk ? '' : 'warn'
                    );
                } else {
                    showNotice((res && res.data && res.data.message) || 'Failed to save settings.', 'error');
                }
            }).catch(function () {
                saveBtn.disabled = false;
                showNotice('Network error saving settings.', 'error');
            });
        });
    }

    var syncHtBtn = document.getElementById('mpwaSyncHtaccessBtn');
    if (syncHtBtn) {
        syncHtBtn.addEventListener('click', function () {
            syncHtBtn.disabled = true;
            postForm('masjid_pwa_sync_htaccess', {}).then(function (res) {
                syncHtBtn.disabled = false;
                if (res && res.success) {
                    var rootMsg = res.data.root ? res.data.root.message : 'Done.';
                    showNotice(rootMsg, res.data.root && res.data.root.ok ? '' : 'warn');
                } else {
                    showNotice('Failed syncing .htaccess.', 'error');
                }
            });
        });
    }

    var regenBtn = document.getElementById('mpwaRegenMirrorBtn');
    if (regenBtn) {
        regenBtn.addEventListener('click', function () {
            regenBtn.disabled = true;
            postForm('masjid_pwa_regenerate_mirror', {}).then(function (res) {
                regenBtn.disabled = false;
                if (res && res.success) {
                    showNotice('Generated static mirror files (' + (res.data.written || []).join(', ') + ') at ' + res.data.mtime, '');
                } else {
                    showNotice((res && res.data && res.data.message) || 'Failed generating static mirror.', 'error');
                }
            });
        });
    }

    var selfTestBtn = document.getElementById('mpwaRunSelfTestBtn');
    if (selfTestBtn && selfTestOut) {
        selfTestBtn.addEventListener('click', function () {
            selfTestBtn.disabled = true;
            selfTestOut.innerHTML = '<p class="description">Testing live endpoints...</p>';
            postForm('masjid_pwa_test_endpoints', {}).then(function (res) {
                selfTestBtn.disabled = false;
                if (!res || !res.success) {
                    selfTestOut.innerHTML = '<div class="mpwa-notice error">Self-test failed.</div>';
                    return;
                }
                var rows = (res.data.results || []).map(function (r) {
                    var rawUrl = String(r.url || '');
                    var safeLink = /^https?:\/\//i.test(rawUrl)
                        ? '<a href="' + escHtml(rawUrl) + '" target="_blank" rel="noopener noreferrer">' + escHtml(rawUrl) + '</a>'
                        : escHtml(rawUrl);
                    return '<tr>' +
                        '<td><strong>' + escHtml(r.label) + '</strong></td>' +
                        '<td><span class="mpwa-pill ' + (r.ok ? 'green' : 'red') + '">' + escHtml(r.status) + '</span></td>' +
                        '<td>' + safeLink + '</td>' +
                        '<td>' + escHtml(r.detail || '—') + '</td>' +
                        '</tr>';
                }).join('');
                selfTestOut.innerHTML = '<table class="mpwa-rev-table"><thead><tr><th>Check</th><th>HTTP</th><th>URL</th><th>Headers / Notes</th></tr></thead><tbody>' + rows + '</tbody></table>';
            });
        });
    }

    // 1-click Copy shortcode buttons
    document.querySelectorAll('[data-copy-text]').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var text = btn.getAttribute('data-copy-text');
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(function () {
                    var orig = btn.textContent;
                    btn.textContent = 'Copied!';
                    setTimeout(function () { btn.textContent = orig; }, 1200);
                });
            }
        });
    });
})();
