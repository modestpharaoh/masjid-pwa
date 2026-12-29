(function () {
    'use strict';

    var cfg = window.masjidPwaReleases || {};
    var noticeEl = document.getElementById('mpwaReleasesNotice');
    var uploadingSlots = {};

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

    function renderSlot(slot, info) {
        var card = document.querySelector('[data-slot-card="' + slot + '"]');
        if (!card || !info) return;

        var verEl = card.querySelector('[data-slot-version]');
        if (verEl) {
            verEl.textContent = info.installed ? ('v' + (info.version || 'unknown')) : 'Not Uploaded';
            verEl.className = 'mpwa-pill ' + (info.installed ? (slot === 'prod' ? 'green' : 'blue') : 'amber');
        }
        var mEl = card.querySelector('[data-meta-masjid]');
        if (mEl) mEl.textContent = info.masjid_name || '—';
        var dEl = card.querySelector('[data-meta-deployed]');
        if (dEl) dEl.textContent = info.deployed_at ? (info.deployed_at + ' by ' + info.deployed_by) : '—';
        var sEl = card.querySelector('[data-meta-source]');
        if (sEl) sEl.textContent = info.source_label || '—';

        var backups = Array.isArray(info.backups) ? info.backups : [];
        var cntEl = card.querySelector('[data-backup-count]');
        if (cntEl) cntEl.textContent = String(backups.length);

        var container = card.querySelector('[data-backups-container="' + slot + '"]');
        if (container) {
            if (!backups.length) {
                container.innerHTML = '<p class="description">No saved backups for this slot yet.</p>';
            } else {
                var rows = backups.map(function (b) {
                    return '<tr>' +
                        '<td><code>' + escHtml(b.id) + '</code></td>' +
                        '<td><strong>v' + escHtml(b.version) + '</strong></td>' +
                        '<td>' + escHtml(b.mtime) + '</td>' +
                        '<td>' +
                        '<button type="button" class="button button-small" data-rollback="' + escHtml(slot) + '" data-backup-id="' + escHtml(b.id) + '">Restore</button> ' +
                        '<button type="button" class="button button-small mpwa-btn-danger" data-delete-backup="' + escHtml(slot) + '" data-backup-id="' + escHtml(b.id) + '">Delete</button>' +
                        '</td>' +
                        '</tr>';
                }).join('');
                container.innerHTML = '<table class="mpwa-backup-table"><thead><tr><th>Backup ID</th><th>Version</th><th>Saved</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table>';
            }
        }

        if (slot === 'dev') {
            var promoteBtn = document.getElementById('mpwaPromoteBtn');
            if (promoteBtn) promoteBtn.disabled = !info.installed;
        }
    }

    function uploadSlot(slot) {
        if (uploadingSlots[slot]) {
            return;
        }
        var input = document.querySelector('[data-file-input="' + slot + '"]');
        var file = input && input.files && input.files[0];
        if (!file) {
            showNotice('Please choose a .tar.gz, .tgz, or .zip PWA archive first.', 'warn');
            return;
        }

        uploadingSlots[slot] = true;
        var progressWrap = document.querySelector('[data-progress="' + slot + '"]');
        var progressBar = progressWrap ? progressWrap.querySelector('.mpwa-progress-bar') : null;
        var btn = document.querySelector('[data-upload-btn="' + slot + '"]');
        if (btn) btn.disabled = true;
        if (progressWrap) progressWrap.style.display = 'block';
        if (progressBar) progressBar.style.width = '5%';

        var fd = new FormData();
        fd.append('action', 'masjid_pwa_upload_release');
        fd.append('nonce', cfg.nonce);
        fd.append('slot', slot);
        fd.append('archive', file);

        var xhr = new XMLHttpRequest();
        xhr.open('POST', cfg.ajaxUrl, true);
        xhr.upload.onprogress = function (e) {
            if (e.lengthComputable && progressBar) {
                var pct = Math.min(95, Math.round((e.loaded / e.total) * 100));
                progressBar.style.width = pct + '%';
            }
        };
        xhr.onload = function () {
            uploadingSlots[slot] = false;
            if (btn) btn.disabled = false;
            if (progressBar) progressBar.style.width = '100%';
            setTimeout(function () { if (progressWrap) progressWrap.style.display = 'none'; }, 500);
            try {
                var res = JSON.parse(xhr.responseText);
                if (res && res.success) {
                    renderSlot(slot, res.data.info);
                    if (input) input.value = '';
                    showNotice('Deployed v' + res.data.version + ' to ' + slot.toUpperCase() + ' successfully!', '');
                } else {
                    showNotice((res && res.data && res.data.message) || 'Upload failed.', 'error');
                }
            } catch (err) {
                showNotice('Unexpected server response (' + xhr.status + '). Check PHP upload limits.', 'error');
            }
        };
        xhr.onerror = xhr.onabort = function () {
            uploadingSlots[slot] = false;
            if (btn) btn.disabled = false;
            if (progressWrap) progressWrap.style.display = 'none';
            showNotice('Network error while uploading archive.', 'error');
        };
        xhr.send(fd);
    }

    function postAction(action, extra) {
        var fd = new FormData();
        fd.append('action', action);
        fd.append('nonce', cfg.nonce);
        Object.keys(extra || {}).forEach(function (k) { fd.append(k, extra[k]); });
        return fetch(cfg.ajaxUrl, { method: 'POST', body: fd }).then(function (r) { return r.json(); });
    }

    // Wire dropzones & upload buttons
    ['prod', 'dev'].forEach(function (slot) {
        var dz = document.querySelector('[data-dropzone="' + slot + '"]');
        var input = document.querySelector('[data-file-input="' + slot + '"]');
        var btn = document.querySelector('[data-upload-btn="' + slot + '"]');

        if (btn) {
            btn.addEventListener('click', function () { uploadSlot(slot); });
        }
        if (dz && input) {
            ['dragenter', 'dragover'].forEach(function (ev) {
                dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('dragover'); });
            });
            ['dragleave', 'drop'].forEach(function (ev) {
                dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('dragover'); });
            });
            dz.addEventListener('drop', function (e) {
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
                    input.files = e.dataTransfer.files;
                }
            });
        }
    });

    // Promote Dev -> Prod
    var promoteBtn = document.getElementById('mpwaPromoteBtn');
    if (promoteBtn) {
        promoteBtn.addEventListener('click', function () {
            if (!window.confirm('Promote the current Development PWA build to Production? (Current Production will be backed up automatically.)')) {
                return;
            }
            promoteBtn.disabled = true;
            postAction('masjid_pwa_promote_dev', {}).then(function (res) {
                promoteBtn.disabled = false;
                if (res && res.success) {
                    renderSlot('prod', res.data.info);
                    showNotice('Promoted Development (v' + res.data.version + ') to Production!', '');
                } else {
                    showNotice((res && res.data && res.data.message) || 'Promotion failed.', 'error');
                }
            }).catch(function () {
                promoteBtn.disabled = false;
                showNotice('Network error during promotion.', 'error');
            });
        });
    }

    // Delegated Rollback & Delete Backup actions
    document.addEventListener('click', function (e) {
        var rb = e.target.closest('[data-rollback]');
        if (rb) {
            var slot = rb.getAttribute('data-rollback');
            var bid = rb.getAttribute('data-backup-id');
            if (!window.confirm('Restore ' + slot.toUpperCase() + ' slot to backup "' + bid + '"?')) return;
            rb.disabled = true;
            postAction('masjid_pwa_rollback_slot', { slot: slot, backup_id: bid }).then(function (res) {
                if (res && res.success) {
                    renderSlot(slot, res.data.info);
                    showNotice('Restored ' + slot.toUpperCase() + ' slot to v' + res.data.version + '.', '');
                } else {
                    rb.disabled = false;
                    showNotice((res && res.data && res.data.message) || 'Rollback failed.', 'error');
                }
            });
            return;
        }

        var del = e.target.closest('[data-delete-backup]');
        if (del) {
            var dslot = del.getAttribute('data-delete-backup');
            var dbid = del.getAttribute('data-backup-id');
            if (!window.confirm('Permanently delete backup "' + dbid + '"?')) return;
            del.disabled = true;
            postAction('masjid_pwa_delete_backup', { slot: dslot, backup_id: dbid }).then(function (res) {
                if (res && res.success) {
                    renderSlot(dslot, res.data.info);
                    showNotice('Deleted backup "' + dbid + '".', '');
                } else {
                    del.disabled = false;
                    showNotice((res && res.data && res.data.message) || 'Delete failed.', 'error');
                }
            });
        }
    });

    // Initial render
    renderSlot('prod', cfg.prod);
    renderSlot('dev', cfg.dev);
})();
