package org.masjid.app.azan;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import org.masjid.app.BuildConfig;

import java.util.ArrayList;
import java.util.List;

/**
 * Persistent AlarmManager store & scheduler for native Android Azan alerts.
 * Stores the 7-day rolling schedule in SharedPreferences so future alarms
 * survive device reboots, app updates, clock/timezone changes, and exact-alarm
 * permission toggles on Android 7 through Android 17 (API 24-37).
 */
public final class AzanAlarmStore {
    private static final String TAG = "AzanAlarmStore";
    private static final String PREFS_NAME = "MasjidAzanAlarms";
    private static final String KEY_ALARMS_JSON = "scheduled_alarms_v1";

    public static final String ACTION_FIRE_AZAN = BuildConfig.APPLICATION_ID + ".azan.ACTION_FIRE_AZAN";
    public static final String EXTRA_ID = "azan_id";
    public static final String EXTRA_KEY = "azan_key";
    public static final String EXTRA_NAME = "azan_name";
    public static final String EXTRA_TYPE = "azan_type";

    public static final class AlarmItem {
        public final int id;
        public final String key;
        public final String name;
        public final long triggerAtMs;
        public final String type;

        public AlarmItem(int id, String key, String name, long triggerAtMs, String type) {
            this.id = id;
            this.key = key != null ? key : "";
            this.name = name != null ? name : "Prayer";
            this.triggerAtMs = triggerAtMs;
            this.type = type != null ? type : "azan";
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", id);
                obj.put("key", key);
                obj.put("name", name);
                obj.put("triggerAtMs", triggerAtMs);
                obj.put("type", type);
            } catch (Exception ignored) {}
            return obj;
        }

        public static AlarmItem fromJson(JSONObject obj) {
            if (obj == null) return null;
            int id = obj.optInt("id", -1);
            long triggerAtMs = obj.optLong("triggerAtMs", 0L);
            if (id <= 0 || triggerAtMs <= 0L) return null;
            return new AlarmItem(
                    id,
                    obj.optString("key", ""),
                    obj.optString("name", "Prayer"),
                    triggerAtMs,
                    obj.optString("type", "azan")
            );
        }
    }

    private AzanAlarmStore() {}

    public static synchronized int scheduleAll(Context context, List<AlarmItem> items) {
        Context appContext = context.getApplicationContext();
        cancelStoredAlarms(appContext);

        long now = System.currentTimeMillis();
        List<AlarmItem> futureItems = new ArrayList<>();
        if (items != null) {
            for (AlarmItem item : items) {
                if (item != null && item.id > 0 && item.triggerAtMs > now) {
                    futureItems.add(item);
                }
            }
        }

        saveItems(appContext, futureItems);

        int armed = 0;
        for (AlarmItem item : futureItems) {
            if (armAlarm(appContext, item)) {
                armed++;
            }
        }
        Log.d(TAG, "Armed " + armed + " native Azan alarm(s)");
        return armed;
    }

    public static synchronized void cancelAll(Context context) {
        Context appContext = context.getApplicationContext();
        cancelStoredAlarms(appContext);
        saveItems(appContext, new ArrayList<>());
    }

    public static synchronized void removeById(Context context, int id) {
        Context appContext = context.getApplicationContext();
        List<AlarmItem> current = loadItems(appContext);
        List<AlarmItem> remaining = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (AlarmItem item : current) {
            if (item.id != id && item.triggerAtMs > now) {
                remaining.add(item);
            }
        }
        saveItems(appContext, remaining);
    }

    /**
     * Prunes expired alarms and re-arms all future alarms on AlarmManager.
     * Safe to invoke from BOOT_COMPLETED, MY_PACKAGE_REPLACED, TIME_SET,
     * TIMEZONE_CHANGED, and SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
     * (never starts a Foreground Service from the boot receiver).
     */
    public static synchronized int restoreFutureAlarms(Context context) {
        Context appContext = context.getApplicationContext();
        List<AlarmItem> current = loadItems(appContext);
        if (current.isEmpty()) {
            return 0;
        }

        long now = System.currentTimeMillis();
        List<AlarmItem> future = new ArrayList<>();
        for (AlarmItem item : current) {
            if (item.triggerAtMs > now) {
                future.add(item);
            } else {
                cancelSingleAlarm(appContext, item.id);
            }
        }

        saveItems(appContext, future);

        int armed = 0;
        for (AlarmItem item : future) {
            if (armAlarm(appContext, item)) {
                armed++;
            }
        }
        Log.d(TAG, "Restored " + armed + " future Azan alarm(s)");
        return armed;
    }

    public static synchronized List<AlarmItem> getPending(Context context) {
        Context appContext = context.getApplicationContext();
        long now = System.currentTimeMillis();
        List<AlarmItem> future = new ArrayList<>();
        for (AlarmItem item : loadItems(appContext)) {
            if (item.triggerAtMs > now) {
                future.add(item);
            }
        }
        return future;
    }

    private static boolean armAlarm(Context context, AlarmItem item) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return false;

        PendingIntent pi = buildAlarmPendingIntent(context, item, PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.triggerAtMs, pi);
                } else {
                    Log.w(TAG, "Exact alarm permission off; using inexact alarm for " + item.name);
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.triggerAtMs, pi);
                }
            } else {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.triggerAtMs, pi);
            }
            return true;
        } catch (SecurityException se) {
            Log.w(TAG, "Exact alarm denied at runtime; falling back to inexact alarm", se);
            try {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.triggerAtMs, pi);
                return true;
            } catch (Exception ex) {
                Log.e(TAG, "Failed fallback inexact alarm for " + item.name, ex);
                return false;
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to schedule alarm for " + item.name, e);
            return false;
        }
    }

    private static void cancelStoredAlarms(Context context) {
        List<AlarmItem> existing = loadItems(context);
        for (AlarmItem item : existing) {
            cancelSingleAlarm(context, item.id);
        }
    }

    private static void cancelSingleAlarm(Context context, int id) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        Intent intent = new Intent(context, AzanAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_AZAN);
        int flags = PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getBroadcast(context, id, intent, flags);
        if (pi != null) {
            alarmManager.cancel(pi);
            pi.cancel();
        }
    }

    private static PendingIntent buildAlarmPendingIntent(Context context, AlarmItem item, int baseFlags) {
        Intent intent = new Intent(context, AzanAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_AZAN);
        intent.putExtra(EXTRA_ID, item.id);
        intent.putExtra(EXTRA_KEY, item.key);
        intent.putExtra(EXTRA_NAME, item.name);
        intent.putExtra(EXTRA_TYPE, item.type);
        return PendingIntent.getBroadcast(context, item.id, intent, baseFlags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static List<AlarmItem> loadItems(Context context) {
        List<AlarmItem> result = new ArrayList<>();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ALARMS_JSON, null);
        if (raw == null || raw.isEmpty()) return result;

        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                AlarmItem item = AlarmItem.fromJson(arr.optJSONObject(i));
                if (item != null) {
                    result.add(item);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed parsing stored Azan alarms", e);
        }
        return result;
    }

    private static void saveItems(Context context, List<AlarmItem> items) {
        JSONArray arr = new JSONArray();
        for (AlarmItem item : items) {
            arr.put(item.toJson());
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_ALARMS_JSON, arr.toString()).apply();
    }
}
