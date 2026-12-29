/**
 * Notification Helper — unified abstraction for browser (Web Push) and
 * Capacitor Local Notifications.
 *
 * On Android (Capacitor), notifications use NATIVE SOUND playback via
 * notification channels. This means azan/beep plays even when the app
 * is closed or the screen is off.
 *
 * On Web (PWA), notifications are visual-only; JS audio handles sound.
 */
const PrayerNotification = (function () {
  'use strict';

  // Always use the MAIN frame's Capacitor instance (window.top / window.parent).
  // On Android WebView (API 24-37), Capacitor's addDocumentStartJavaScript
  // injects window.Capacitor into same-origin iframes too, but native
  // MessageHandler strictly enforces `if (isMainFrame)` and silently drops
  // every plugin call originating from an iframe's own androidBridge!
  let capWindow = null;
  try {
    if (window.top && window.top.Capacitor && window.top.Capacitor.isNativePlatform && window.top.Capacitor.isNativePlatform()) {
      capWindow = window.top;
    } else if (window.parent && window.parent.Capacitor && window.parent.Capacitor.isNativePlatform && window.parent.Capacitor.isNativePlatform()) {
      capWindow = window.parent;
    } else if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
      capWindow = window;
    }
  } catch (e) {
    try {
      if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
        capWindow = window;
      }
    } catch (innerErr) {
      capWindow = null;
    }
  }

  const isCapacitor = !!capWindow;
  const PERMISSION_CACHE_KEY = 'masjid_notif_permission_granted';

  // Android notification channels — each has its own sound locked at creation
  // Once created, sound can only be changed by the user in system settings.
  // Use IMPORTANCE_HIGH (4) — IMPORTANCE_MAX (5) is deprecated/unused on Android 8-17.
  const CHANNELS = {
    azan_fajr: {
      id: 'prayer_azan_fajr',
      name: 'Fajr Azan',
      description: 'Full Fajr azan for Fajr prayer notifications',
      sound: 'fajr_mashari',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#10b981'
    },
    azan: {
      id: 'prayer_azan',
      name: 'Prayer Azan',
      description: 'Full Makka azan for prayer notifications',
      sound: 'azan_makka',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#10b981'
    },
    beep: {
      id: 'prayer_beep_custom_mp3',
      name: 'Prayer Beep',
      description: 'Custom prayer beep sound for prayer alerts',
      sound: 'prayer_beep',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#DB8D0D'
    },
    silent: {
      id: 'prayer_silent_mp3',
      name: 'Silent Prayer Alert',
      description: 'Visual prayer notification with a silent audio track',
      sound: 'prayer_silent',
      importance: 3,
      visibility: 1,
      vibration: false,
      lights: true,
      lightColor: '#10b981'
    }
  };

  var createdChannels = {};
  var TIMEOUT_SENTINEL = { __lnTimeout: true };
  var ROLLING_SCHEDULE_DAYS = 7;
  var SCHEDULED_PRAYERS = [
    { key: 'fajr', name: 'Fajr', field: 'fajr' },
    { key: 'zuhr', name: 'Zuhr', field: 'dhuhr' },
    { key: 'asr', name: 'Asr', field: 'asr' },
    { key: 'maghrib', name: 'Maghrib', field: 'maghrib' },
    { key: 'isha', name: 'Isha', field: 'isha' }
  ];
  var syncChain = Promise.resolve();
  var syncGeneration = 0;

  // ---------- Timeout wrapper ----------
  function withTimeout(promise, ms) {
    ms = ms || 3000;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        resolve(TIMEOUT_SENTINEL);
      }, ms);
      promise.then(function (result) {
        clearTimeout(timer);
        resolve(result);
      }).catch(function (err) {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  // ---------- Channel helpers ----------

  /**
   * Pick the right notification channel for a prayer + type combo.
   */
  function getChannelForPrayer(prayerKey, type) {
    if (type === 'silent') {
      return CHANNELS.silent;
    }
    if (type === 'azan') {
      return (prayerKey === 'fajr') ? CHANNELS.azan_fajr : CHANNELS.azan;
    }
    return CHANNELS.beep;
  }

  /**
   * Ensure all notification channels are created (Android 8+).
   * This is idempotent — Android ignores re-creation of existing channels.
   */
  async function ensureChannels() {
    if (!isCapacitor) return false;

    try {
      var LocalNotifications = capWindow.Capacitor.Plugins.LocalNotifications;
      if (!LocalNotifications) return false;

      var allChannels = [CHANNELS.azan_fajr, CHANNELS.azan, CHANNELS.beep, CHANNELS.silent];
      var pendingChannels = allChannels.filter(function (ch) {
        return !createdChannels[ch.id];
      });
      if (pendingChannels.length === 0) return true;

      // Create missing channels in parallel; only mark each channel created
      // when createChannel() resolves before timing out.
      var channelPromises = pendingChannels.map(function (ch) {
        var channelDef = {
          id: ch.id,
          name: ch.name,
          description: ch.description,
          importance: ch.importance,
          visibility: ch.visibility,
          vibration: ch.vibration,
          lights: ch.lights,
          lightColor: ch.lightColor
        };
        if (Object.prototype.hasOwnProperty.call(ch, 'sound')) {
          channelDef.sound = ch.sound;
        }
        return withTimeout(LocalNotifications.createChannel(channelDef), 3000).then(function (res) {
          if (res !== TIMEOUT_SENTINEL) {
            createdChannels[ch.id] = true;
            return true;
          }
          console.warn('Channel ' + ch.id + ' creation timed out; will retry later');
          return false;
        }).catch(function (chErr) {
          console.warn('Channel ' + ch.id + ' creation failed:', chErr);
          return false;
        });
      });

      var results = await Promise.all(channelPromises);
      var allOk = results.every(Boolean);
      if (allOk) {
        console.log('Notification channels created');
      }
      return allOk;
    } catch (e) {
      console.error('Failed to create notification channels:', e);
      return false;
    }
  }

  // ---------- Permission helpers ----------

  async function checkNativeAreEnabled(LocalNotifications) {
    if (!LocalNotifications || typeof LocalNotifications.areEnabled !== 'function') {
      return null;
    }
    try {
      var res = await withTimeout(LocalNotifications.areEnabled(), 5000);
      if (res !== TIMEOUT_SENTINEL && res && typeof res.value === 'boolean') {
        return res.value;
      }
    } catch (e) { /* fall through */ }
    return null;
  }

  async function requestPermission() {
    if (isCapacitor) {
      try {
        var LocalNotifications = capWindow.Capacitor.Plugins.LocalNotifications;
        if (!LocalNotifications) return false;

        // Do NOT wrap interactive OS permission dialogs in a short timeout —
        // users on Android 13-17 may take >5s to read and tap Allow.
        var result = await LocalNotifications.requestPermissions();
        var granted = false;

        if (result && typeof result.display === 'string') {
          granted = result.display === 'granted';
        } else {
          var liveEnabled = await checkNativeAreEnabled(LocalNotifications);
          if (liveEnabled !== null) {
            granted = liveEnabled;
          } else {
            return localStorage.getItem(PERMISSION_CACHE_KEY) === 'true';
          }
        }

        // Cross-check OS notification master switch (Android 13-17)
        if (granted) {
          var enabledCheck = await checkNativeAreEnabled(LocalNotifications);
          if (enabledCheck === false) {
            granted = false;
          }
        }

        localStorage.setItem(PERMISSION_CACHE_KEY, granted ? 'true' : 'false');
        return granted;
      } catch (e) {
        console.error('Capacitor permission request failed:', e);
        return false;
      }
    }

    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') {
      localStorage.setItem(PERMISSION_CACHE_KEY, 'true');
      return true;
    }
    if (Notification.permission === 'denied') return false;

    var webResult = await Notification.requestPermission();
    var webGranted = webResult === 'granted';
    localStorage.setItem(PERMISSION_CACHE_KEY, webGranted ? 'true' : 'false');
    return webGranted;
  }

  async function hasPermission() {
    var cached = localStorage.getItem(PERMISSION_CACHE_KEY);

    if (isCapacitor) {
      try {
        var LocalNotifications = capWindow.Capacitor.Plugins.LocalNotifications;
        if (!LocalNotifications) return cached === 'true';

        var checks = await Promise.all([
          withTimeout(LocalNotifications.checkPermissions(), 5000),
          checkNativeAreEnabled(LocalNotifications)
        ]);
        var status = checks[0];
        var enabledVal = checks[1];

        if (status !== TIMEOUT_SENTINEL && status && typeof status.display === 'string') {
          // On Android 13-17, notifications truly work only when POST_NOTIFICATIONS
          // is granted AND the app's master notification toggle is enabled.
          var granted = status.display === 'granted' && enabledVal !== false;
          localStorage.setItem(PERMISSION_CACHE_KEY, granted ? 'true' : 'false');
          return granted;
        }

        if (enabledVal !== null) {
          localStorage.setItem(PERMISSION_CACHE_KEY, enabledVal ? 'true' : 'false');
          return enabledVal;
        }
      } catch (e) { /* fall through */ }
      return cached === 'true';
    }

    if (!('Notification' in window)) return false;
    var webGranted = Notification.permission === 'granted';
    localStorage.setItem(PERMISSION_CACHE_KEY, webGranted ? 'true' : 'false');
    return webGranted;
  }

  async function hasExactAlarmPermission() {
    if (!isCapacitor) return true;

    try {
      // SCHEDULE_EXACT_ALARM is declared in AndroidManifest.xml (USE_EXACT_ALARM
      // was removed for Google Play policy compliance). Check live grant state.
      var LocalNotifications = capWindow.Capacitor.Plugins.LocalNotifications;
      if (!LocalNotifications) return false;

      if (LocalNotifications.checkExactNotificationSetting) {
        var status = await withTimeout(LocalNotifications.checkExactNotificationSetting(), 5000);
        if (status !== TIMEOUT_SENTINEL && status && typeof status.exact_alarm === 'string') {
          return status.exact_alarm === 'granted';
        }
        return false;
      }
    } catch (e) {
      console.warn('Exact alarm permission check failed:', e);
      return false;
    }

    return true;
  }

  async function requestExactAlarmPermission() {
    if (!isCapacitor) return true;

    try {
      var LocalNotifications = capWindow.Capacitor.Plugins.LocalNotifications;
      if (!LocalNotifications) return false;

      if (LocalNotifications.changeExactNotificationSetting) {
        // Launches the Android Alarms & reminders settings screen — do not apply a timeout.
        var result = await LocalNotifications.changeExactNotificationSetting();
        if (result && typeof result.exact_alarm === 'string') {
          return result.exact_alarm === 'granted';
        }
        // Fallback: re-check live state once the settings activity returns
        return await hasExactAlarmPermission();
      }

      console.log('Native bridge for exact alarm setting request not found.');
    } catch (e) {
      console.warn('Exact alarm permission request failed:', e);
    }

    return false;
  }

  /**
   * Subscribe to Capacitor App resume (appStateChange -> isActive: true) so
   * iframe pages immediately detect permission changes made in Android Settings.
   * Returns a cleanup function.
   */
  function onAppResume(callback) {
    if (!isCapacitor || typeof callback !== 'function') {
      return function () {};
    }
    try {
      var AppPlugin = capWindow.Capacitor && capWindow.Capacitor.Plugins && capWindow.Capacitor.Plugins.App;
      if (!AppPlugin || typeof AppPlugin.addListener !== 'function') {
        return function () {};
      }
      var handlePromise = AppPlugin.addListener('appStateChange', function (state) {
        if (state && state.isActive) {
          callback();
        }
      });
      return function () {
        if (handlePromise && typeof handlePromise.then === 'function') {
          handlePromise.then(function (h) {
            if (h && typeof h.remove === 'function') h.remove();
          }).catch(function () {});
        } else if (handlePromise && typeof handlePromise.remove === 'function') {
          handlePromise.remove();
        }
      };
    } catch (e) {
      return function () {};
    }
  }

  // ---------- Web-only notification (visual, no sound) ----------

  /**
   * Show a visual browser notification (Web/PWA only).
   * Sound is handled by JS audio in prayers-tables.js for web.
   */
  async function sendWebNotification(title, body, options) {
    if (isCapacitor) return; // Android uses scheduled notifications with native sound
    options = options || {};

    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    var notifOptions = {
      body: body,
      icon: '../icons/icon_x192.png',
      badge: '../icons/icon_x128.png',
      tag: 'prayer-' + (options.prayerKey || 'generic'),
      renotify: true,
      silent: true, // Sound is handled by JS audio, not the notification
      requireInteraction: false
    };

    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      try {
        var reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, notifOptions);
        return;
      } catch (e) {
        console.warn('SW showNotification failed:', e);
      }
    }

    try {
      new Notification(title, notifOptions);
    } catch (e) {
      console.error('Notification constructor failed:', e);
    }
  }

  // ---------- Scheduled Notifications (Capacitor only) ----------

  /**
   * Schedule all prayer notifications for the day.
   * Each notification is assigned to the correct channel so the
   * native sound (azan/beep) plays automatically.
   *
  * @param {Array} prayers — [{ key, name, time: Date, type: 'azan'|'beep'|'silent' }]
   */
  async function scheduleAll(prayers) {
    if (!isCapacitor) return;
    if (!prayers || prayers.length === 0) return;

    var plugins = capWindow.Capacitor && capWindow.Capacitor.Plugins ? capWindow.Capacitor.Plugins : null;
    var AzanNotification = plugins && plugins.AzanNotification ? plugins.AzanNotification : null;

    // Prefer our native Android AzanNotification plugin (AlarmManager + MediaPlayer
    // Foreground Service with Stop Azan action) so full 3-minute Azan plays reliably
    // across Android 7-17 without SystemUI notification-sound truncation.
    if (AzanNotification && typeof AzanNotification.scheduleAll === 'function') {
      try {
        var nowNative = new Date();
        var nativeItems = [];
        prayers.forEach(function (prayer) {
          if (!prayer.time || prayer.time <= nowNative) return;
          nativeItems.push({
            id: _idForPrayer(prayer.key, 'scheduled', prayer.dayOffset),
            key: prayer.key,
            name: prayer.name,
            triggerAtMs: prayer.time.getTime(),
            type: prayer.type || 'azan'
          });
        });

        if (nativeItems.length > 0) {
          var nativeRes = await withTimeout(
            AzanNotification.scheduleAll({ notifications: nativeItems }),
            8000
          );
          if (nativeRes === TIMEOUT_SENTINEL) {
            console.warn('Timed out scheduling native Azan alarms');
          } else {
            console.log('Scheduled', nativeItems.length, 'native Azan alarm(s) via AzanPlaybackService');
          }
        }
        return;
      } catch (nativeErr) {
        console.warn('Native AzanNotification scheduling failed; falling back to LocalNotifications:', nativeErr);
      }
    }

    // Fallback: standard @capacitor/local-notifications
    await ensureChannels();

    try {
      var LocalNotifications = plugins ? plugins.LocalNotifications : null;
      if (!LocalNotifications) return;
      var notifications = [];
      var now = new Date();

      prayers.forEach(function (prayer) {
        if (!prayer.time || prayer.time <= now) {
          console.warn('Skipping notification for', prayer.name, '- time is in the past or invalid:', prayer.time);
          return;
        }

        var channel = getChannelForPrayer(prayer.key, prayer.type);

        var notif = {
          id: _idForPrayer(prayer.key, 'scheduled', prayer.dayOffset),
          title: '🕌 ' + prayer.name + ' Prayer Time',
          body: 'It is time for ' + prayer.name + ' prayer.',
          schedule: {
            at: prayer.time,
            allowWhileIdle: true,
            exact: true  // Ensure exact timing for prayer notifications
          },
          channelId: channel.id,
          sound: channel.sound || undefined,
          // Omit smallIcon so @capacitor/local-notifications inherits the app's
          // configured drawable (capacitor.config.js -> ic_stat_masjid).
          largeIcon: 'ic_launcher',
          autoCancel: true
        };

        notifications.push(notif);
      });

      if (notifications.length > 0) {
        var schedRes = await withTimeout(
          LocalNotifications.schedule({ notifications: notifications }),
          8000
        );
        if (schedRes === TIMEOUT_SENTINEL) {
          console.warn('Timed out scheduling', notifications.length, 'prayer notifications');
        } else {
          console.log('Scheduled', notifications.length, 'prayer notifications with native sound');
        }
      }
    } catch (e) {
      console.error('Failed to schedule notifications:', e);
    }
  }

  /**
   * Stop any currently playing native Azan foreground service.
   */
  async function stopAzan() {
    if (!isCapacitor) return;
    try {
      var AzanNotification = capWindow.Capacitor && capWindow.Capacitor.Plugins && capWindow.Capacitor.Plugins.AzanNotification;
      if (AzanNotification && typeof AzanNotification.stopAzan === 'function') {
        await withTimeout(AzanNotification.stopAzan(), 3000);
      }
    } catch (e) {
      console.warn('Failed to stop native Azan:', e);
    }
  }

  /**
   * Cancel all pending prayer notifications (both native AzanAlarmStore and any
   * legacy @capacitor/local-notifications slots so upgraded devices never fire
   * duplicate alarms).
   */
  async function cancelAll() {
    if (!isCapacitor) return true;

    var ok = true;
    var plugins = capWindow.Capacitor && capWindow.Capacitor.Plugins ? capWindow.Capacitor.Plugins : null;

    // 1. Cancel native AzanNotification alarms (if plugin is registered)
    var AzanNotification = plugins && plugins.AzanNotification ? plugins.AzanNotification : null;
    if (AzanNotification && typeof AzanNotification.cancelAll === 'function') {
      try {
        var nativeCancel = await withTimeout(AzanNotification.cancelAll(), 4000);
        if (nativeCancel === TIMEOUT_SENTINEL) {
          console.warn('Timed out cancelling native Azan alarms');
          ok = false;
        }
      } catch (nativeErr) {
        console.warn('Failed cancelling native Azan alarms:', nativeErr);
        ok = false;
      }
    }

    // 2. Also cancel any legacy LocalNotifications pending slots
    try {
      var LocalNotifications = plugins ? plugins.LocalNotifications : null;
      if (!LocalNotifications) return ok;

      var idSet = {};
      for (var d = 0; d < ROLLING_SCHEDULE_DAYS; d++) {
        for (var k = 0; k < SCHEDULED_PRAYERS.length; k++) {
          idSet[_idForPrayer(SCHEDULED_PRAYERS[k].key, 'scheduled', d)] = true;
        }
      }

      var pending = await withTimeout(LocalNotifications.getPending(), 3000);
      if (pending !== TIMEOUT_SENTINEL && pending && pending.notifications) {
        pending.notifications.forEach(function (n) {
          if (n && typeof n.id === 'number') {
            idSet[n.id] = true;
          }
        });
      } else if (pending === TIMEOUT_SENTINEL) {
        console.warn('getPending() timed out; cancelling deterministic prayer IDs');
      }

      var toCancel = Object.keys(idSet).map(function (idStr) {
        return { id: parseInt(idStr, 10) };
      });
      if (toCancel.length > 0) {
        var cancelRes = await withTimeout(
          LocalNotifications.cancel({ notifications: toCancel }),
          4000
        );
        if (cancelRes === TIMEOUT_SENTINEL) {
          console.warn('Timed out cancelling legacy pending notifications');
          ok = false;
        }
      }
      return ok;
    } catch (e) {
      console.error('Failed to cancel notifications:', e);
      return false;
    }
  }

  function _parseDayPrayerDate(baseDate, timeStr) {
    if (!timeStr) return null;
    var parts = String(timeStr).split(':');
    if (parts.length < 2) return null;
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var s = parts.length >= 3 ? parseInt(parts[2], 10) : 0;
    if (isNaN(h) || isNaN(m) || isNaN(s)) return null;
    return new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), h, m, s, 0);
  }

  /**
   * Serialized 7-day rolling-window reschedule from localStorage azanSettings
   * + PrayerScheduleService. Safe to call from both prayers-tables.js and
   * azan-settings.js (rapid toggles are serialized and never interleave).
   */
  function syncFromSettings(scheduleService) {
    if (!isCapacitor) return Promise.resolve(false);

    var myGen = ++syncGeneration;
    var svc = scheduleService || (typeof window !== 'undefined' ? window.PrayerScheduleService : null);

    syncChain = syncChain.then(async function () {
      if (myGen !== syncGeneration) return false;

      var azanSettingsRaw = localStorage.getItem('azanSettings');
      var azanSettings = {};
      try {
        azanSettings = azanSettingsRaw ? JSON.parse(azanSettingsRaw) : {};
      } catch (e) {
        console.error('Invalid azanSettings in localStorage:', e);
        return false;
      }

      var anyEnabled = SCHEDULED_PRAYERS.some(function (p) {
        return azanSettings[p.key] && azanSettings[p.key].enabled;
      });

      if (!anyEnabled) {
        await cancelAll();
        await ensureChannels();
        return true;
      }

      var permitted = await hasPermission();
      if (!permitted || myGen !== syncGeneration) {
        await ensureChannels();
        return false;
      }

      if (!svc || typeof svc.getDaySchedule !== 'function') {
        console.warn('PrayerScheduleService not available for multi-day notification sync');
        return false;
      }

      if (typeof svc.ensureLoaded === 'function') {
        await svc.ensureLoaded(false);
      }
      if (myGen !== syncGeneration) return false;

      var now = new Date();
      var toSchedule = [];
      for (var dayOffset = 0; dayOffset < ROLLING_SCHEDULE_DAYS; dayOffset++) {
        var targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
        var dayRow = svc.getDaySchedule(targetDate);
        if (!dayRow) continue;

        SCHEDULED_PRAYERS.forEach(function (p) {
          var cfg = azanSettings[p.key];
          if (!cfg || !cfg.enabled) return;

          var prayerTime = _parseDayPrayerDate(targetDate, dayRow[p.field]);
          if (!prayerTime || prayerTime <= now) return;

          toSchedule.push({
            key: p.key,
            name: p.name,
            time: prayerTime,
            type: cfg.type || 'azan',
            dayOffset: dayOffset
          });
        });
      }

      if (myGen !== syncGeneration) return false;

      await cancelAll();
      if (myGen !== syncGeneration) return false;

      if (toSchedule.length > 0) {
        await scheduleAll(toSchedule);
      } else {
        await ensureChannels();
      }
      return true;
    }).catch(function (err) {
      console.warn('Notification syncFromSettings failed:', err);
      return false;
    });

    return syncChain;
  }

  // ---------- Internal helpers ----------

  function _idForPrayer(key, suffix, dayOffset) {
    var prayerMap = { fajr: 1, zuhr: 2, asr: 3, maghrib: 4, isha: 5, generic: 9 };
    var base = (prayerMap[String(key || '').toLowerCase()] || 9) * 100;
    var suffixMap = { now: 1, scheduled: 2 };
    var day = (typeof dayOffset === 'number' && dayOffset >= 0) ? Math.floor(dayOffset) : 0;
    return base + (day * 10) + (suffixMap[suffix] || 0);
  }

  // ---------- Public API ----------

  return {
    isCapacitor: isCapacitor,
    ROLLING_SCHEDULE_DAYS: ROLLING_SCHEDULE_DAYS,
    requestPermission: requestPermission,
    hasPermission: hasPermission,
    hasExactAlarmPermission: hasExactAlarmPermission,
    requestExactAlarmPermission: requestExactAlarmPermission,
    onAppResume: onAppResume,
    sendWebNotification: sendWebNotification,
    scheduleAll: scheduleAll,
    cancelAll: cancelAll,
    stopAzan: stopAzan,
    syncFromSettings: syncFromSettings,
    ensureChannels: ensureChannels  // Expose for early initialization
  };
})();
