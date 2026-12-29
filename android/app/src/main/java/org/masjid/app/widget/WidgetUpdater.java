package org.masjid.app.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.widget.RemoteViews;

import java.util.concurrent.atomic.AtomicBoolean;

import org.masjid.app.BuildConfig;
import org.masjid.app.MainActivity;
import org.masjid.app.R;

public class WidgetUpdater {

    public static final String ACTION_UPDATE_PRAYER_WIDGETS = BuildConfig.APPLICATION_ID + ".widget.UPDATE_PRAYERS";
    private static final String TAG = "WidgetUpdater";
    private static final int REQUEST_CODE_WIDGET_ALARM = 100;
    private static final int REQUEST_CODE_COMPACT_CLICK = 101;
    private static final int REQUEST_CODE_NEXT_CLICK = 102;
    private static final int REQUEST_CODE_CURRENT_CLICK = 103;
    private static final long INEXACT_WINDOW_MS = 60_000L;
    private static final long BOUNDARY_BUFFER_MS = 1_500L;
    private static final AtomicBoolean UPDATE_IN_PROGRESS = new AtomicBoolean(false);

    // Glass opacity prefs
    private static final String PREFS_NAME = "MasjidWidgetPrefs";
    private static final String PREF_WIDGET_GLASS_OPACITY = "widget_glass_opacity";
    private static final String PREF_SHOW_IQAMAH = "show_iqamah_times";
    
    // Per-widget preference prefixes
    private static final String PREF_PREFIX_SHOW_IQAMAH = "widget_show_iqamah_";
    private static final String PREF_PREFIX_GLASS_OPACITY = "widget_opacity_";
    
    private static final int DEFAULT_GLASS_OPACITY = 76; // percent
    private static final int MIN_GLASS_OPACITY = 35;
    private static final int MAX_GLASS_OPACITY = 92;

    public static void updateAllWidgetsAndReschedule(Context context) {
        updateAllWidgetsAndReschedule(context, null);
    }

    public static void updateAllWidgetsAndReschedule(Context context, Runnable onComplete) {
        final Context appContext = context.getApplicationContext();
        if (!hasAnyPrayerWidgets(appContext)) {
            cancelScheduledUpdate(appContext);
            if (onComplete != null) onComplete.run();
            return;
        }

        if (!UPDATE_IN_PROGRESS.compareAndSet(false, true)) {
            if (onComplete != null) onComplete.run();
            return;
        }

        PrayerDataProvider.getActiveState(appContext, false, state -> {
            try {
                if (!hasAnyPrayerWidgets(appContext)) {
                    cancelScheduledUpdate(appContext);
                    return;
                }

                if (state == null || state.schedule == null) {
                    Log.w(TAG, "Skipping widget update: ActiveWidgetState is null");
                    return;
                }

                updateCompactWidgets(appContext, state);
                updateNextWidgets(appContext, state);
                updateCurrentWidgets(appContext, state);

                scheduleNextUpdate(appContext, state.nextPrayerTimeMs);
            } finally {
                UPDATE_IN_PROGRESS.set(false);
                if (onComplete != null) onComplete.run();
            }
        });
    }

    public static void updateAllWidgetsFast(Context context) {
        final Context appContext = context.getApplicationContext();
        if (!hasAnyPrayerWidgets(appContext)) return;

        PrayerDataProvider.getActiveState(appContext, true, state -> {
            if (state == null || state.schedule == null) return;
            updateCompactWidgets(appContext, state);
            updateNextWidgets(appContext, state);
            updateCurrentWidgets(appContext, state);
        });
    }

    public static void refreshOrStop(Context context) {
        refreshOrStop(context, null);
    }

    public static void refreshOrStop(Context context, Runnable onComplete) {
        Context appContext = context.getApplicationContext();
        if (hasAnyPrayerWidgets(appContext)) {
            updateAllWidgetsAndReschedule(appContext, onComplete);
        } else {
            cancelScheduledUpdate(appContext);
            if (onComplete != null) onComplete.run();
        }
    }

    /**
     * W-10: Remove per-widget preferences when widget instances are deleted.
     */
    public static void cleanupDeletedWidgetPrefs(Context context, int[] appWidgetIds) {
        if (context == null || appWidgetIds == null || appWidgetIds.length == 0) return;
        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        for (int id : appWidgetIds) {
            editor.remove(PREF_PREFIX_SHOW_IQAMAH + id);
            editor.remove(PREF_PREFIX_GLASS_OPACITY + id);
        }
        editor.apply();
    }

    private static void updateCompactWidgets(Context context, ActiveWidgetState state) {
        if (state == null || state.schedule == null || state.nextPrayerName == null) return;
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
        int[] appWidgetIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, CompactPrayerWidget.class));
        if (appWidgetIds.length == 0) return;

        PendingIntent pendingIntent = buildLaunchAppPendingIntent(context, REQUEST_CODE_COMPACT_CLICK);
        // Hoist out of the per-widget loop: SharedPreferences is process-shared
        // so reusing the same instance avoids redundant lookups when several
        // widget instances are placed on the home screen.
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_compact);

            applyGlassAlpha(context, views, R.id.widget_container_compact, appWidgetId, prefs);

            views.setTextViewText(R.id.tv_zuhr_label, state.schedule.isFriday ? "Jumuah" : "Zuhr");
            views.setTextViewText(R.id.tv_fajr_time, state.schedule.fajr);
            views.setTextViewText(R.id.tv_zuhr_time, state.schedule.zuhr);
            views.setTextViewText(R.id.tv_asr_time, state.schedule.asr);
            views.setTextViewText(R.id.tv_maghrib_time, state.schedule.maghrib);
            views.setTextViewText(R.id.tv_isha_time, state.schedule.isha);

            // Header info
            views.setTextViewText(R.id.tv_masjid_label, PrayerDataProvider.getMasjidName(context));
            views.setTextViewText(R.id.tv_hijri_date,
                    PrayerDataProvider.getHijriDateLabel(state.hijriOffsetDays, state.isTomorrow));
            views.setTextViewText(R.id.tv_header_sunrise_time, state.schedule.sunrise);
            
            // Tint sunrise icon to gold
            int goldColor = context.getResources().getColor(R.color.widget_logo_gold);
            views.setInt(R.id.iv_sunrise_icon, "setColorFilter", goldColor);

            boolean showIqamah = prefs.getBoolean(PREF_PREFIX_SHOW_IQAMAH + appWidgetId, 
                                 prefs.getBoolean(PREF_SHOW_IQAMAH, true));

            setIqamahDisplay(context, views, R.id.tv_fajr_iqamah, state.schedule.fajrIqamah, showIqamah);
            setIqamahDisplay(context, views, R.id.tv_zuhr_iqamah, state.schedule.zuhrIqamah, showIqamah);
            setIqamahDisplay(context, views, R.id.tv_asr_iqamah, state.schedule.asrIqamah, showIqamah);
            setIqamahDisplay(context, views, R.id.tv_maghrib_iqamah, state.schedule.maghribIqamah, showIqamah);
            setIqamahDisplay(context, views, R.id.tv_isha_iqamah, state.schedule.ishaIqamah, showIqamah);

            // Reset all chips first to avoid sticky highlights from previous updates
            resetChipStyling(views, R.id.row_fajr, R.id.tv_fajr_label, R.id.tv_fajr_time, R.id.tv_fajr_iqamah);
            resetChipStyling(views, R.id.row_zuhr, R.id.tv_zuhr_label, R.id.tv_zuhr_time, R.id.tv_zuhr_iqamah);
            resetChipStyling(views, R.id.row_asr, R.id.tv_asr_label, R.id.tv_asr_time, R.id.tv_asr_iqamah);
            resetChipStyling(views, R.id.row_maghrib, R.id.tv_maghrib_label, R.id.tv_maghrib_time, R.id.tv_maghrib_iqamah);
            resetChipStyling(views, R.id.row_isha, R.id.tv_isha_label, R.id.tv_isha_time, R.id.tv_isha_iqamah);
            resetChipStyling(views, R.id.row_sunrise_header, R.id.iv_sunrise_icon, R.id.tv_header_sunrise_time, 0);

            // Highlight next prayer chip (matching web app active card)
            switch (state.nextPrayerName) {
                case "Fajr":
                    styleActiveChip(views, R.id.row_fajr, R.id.tv_fajr_label, R.id.tv_fajr_time, R.id.tv_fajr_iqamah);
                    break;
                case "Zuhr":
                    styleActiveChip(views, R.id.row_zuhr, R.id.tv_zuhr_label, R.id.tv_zuhr_time, R.id.tv_zuhr_iqamah);
                    break;
                case "Asr":
                    styleActiveChip(views, R.id.row_asr, R.id.tv_asr_label, R.id.tv_asr_time, R.id.tv_asr_iqamah);
                    break;
                case "Maghrib":
                    styleActiveChip(views, R.id.row_maghrib, R.id.tv_maghrib_label, R.id.tv_maghrib_time, R.id.tv_maghrib_iqamah);
                    break;
                case "Isha":
                    styleActiveChip(views, R.id.row_isha, R.id.tv_isha_label, R.id.tv_isha_time, R.id.tv_isha_iqamah);
                    break;
                case "Sunrise":
                    styleActiveChip(views, R.id.row_sunrise_header, R.id.iv_sunrise_icon, R.id.tv_header_sunrise_time, 0);
                    views.setInt(R.id.iv_sunrise_icon, "setColorFilter", context.getResources().getColor(android.R.color.white));
                    break;
            }

            views.setOnClickPendingIntent(R.id.widget_container_compact, pendingIntent);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }

    private static void updateNextWidgets(Context context, ActiveWidgetState state) {
        if (state == null || state.schedule == null || state.nextPrayerName == null) return;
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
        int[] appWidgetIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, NextPrayerWidget.class));
        if (appWidgetIds.length == 0) return;

        PendingIntent pendingIntent = buildLaunchAppPendingIntent(context, REQUEST_CODE_NEXT_CLICK);
        long remainingMs = Math.max(0L, state.nextPrayerTimeMs - System.currentTimeMillis());
        long chronometerBase = SystemClock.elapsedRealtime() + remainingMs;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String nextLabel = displayPrayerName(state, state.nextPrayerName);

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_next);

            applyGlassAlpha(context, views, R.id.widget_container_next, appWidgetId, prefs);
            
            views.setTextViewText(R.id.tv_next_prayer_name,
                    context.getString(R.string.widget_next_prayer_format, nextLabel));
            views.setTextViewText(R.id.tv_next_prayer_time, state.nextPrayerTimeStr);
 
            boolean showIqamah = prefs.getBoolean(PREF_PREFIX_SHOW_IQAMAH + appWidgetId, 
                                 prefs.getBoolean(PREF_SHOW_IQAMAH, true));
            String nextIqamah = getNextIqamahTime(state);
            boolean hasIqamah = hasValidIqamah(state.nextPrayerName, nextIqamah);

            if (showIqamah && hasIqamah) {
                views.setViewVisibility(R.id.tv_next_iqamah_separator, android.view.View.VISIBLE);
                views.setViewVisibility(R.id.tv_next_iqamah_time, android.view.View.VISIBLE);
                views.setTextViewText(R.id.tv_next_iqamah_time, nextIqamah);
            } else {
                views.setViewVisibility(R.id.tv_next_iqamah_separator, android.view.View.GONE);
                views.setViewVisibility(R.id.tv_next_iqamah_time, android.view.View.GONE);
            }
 
            views.setChronometer(R.id.tv_next_prayer_countdown, chronometerBase, null, remainingMs > 0L);
            views.setChronometerCountDown(R.id.tv_next_prayer_countdown, true);

            views.setOnClickPendingIntent(R.id.widget_container_next, pendingIntent);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }

    private static void updateCurrentWidgets(Context context, ActiveWidgetState state) {
        if (state == null || state.schedule == null || state.nextPrayerName == null) return;
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
        int[] appWidgetIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, CurrentPrayerWidget.class));
        if (appWidgetIds.length == 0) return;

        PendingIntent pendingIntent = buildLaunchAppPendingIntent(context, REQUEST_CODE_CURRENT_CLICK);
        String currentPrayerTime = getDisplayTimeForPrayer(state);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String currentLabel = displayPrayerName(state, state.currentPrayerName);
        String nextLabel = displayPrayerName(state, state.nextPrayerName);

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_current);

            applyGlassAlpha(context, views, R.id.widget_container_current, appWidgetId, prefs);

            // 1st line: Hijri Date
            views.setTextViewText(R.id.tv_hijri_date,
                    PrayerDataProvider.getHijriDateLabel(state.hijriOffsetDays, state.isTomorrow));

            boolean showIqamah = prefs.getBoolean(PREF_PREFIX_SHOW_IQAMAH + appWidgetId,
                                 prefs.getBoolean(PREF_SHOW_IQAMAH, true));

            // 2nd line: Current Prayer (Highlighted)
            views.setTextViewText(R.id.tv_current_prayer_name, currentLabel);
            views.setTextViewText(R.id.tv_current_prayer_time, currentPrayerTime);

            String currentIqamah = getCurrentIqamahTime(state);
            boolean hasCurrentIqamah = hasValidIqamah(state.currentPrayerName, currentIqamah);

            if (showIqamah && hasCurrentIqamah) {
                views.setViewVisibility(R.id.tv_current_iqamah_separator, android.view.View.VISIBLE);
                views.setViewVisibility(R.id.tv_current_iqamah_time, android.view.View.VISIBLE);
                views.setTextViewText(R.id.tv_current_iqamah_time, currentIqamah);
            } else {
                views.setViewVisibility(R.id.tv_current_iqamah_separator, android.view.View.GONE);
                views.setViewVisibility(R.id.tv_current_iqamah_time, android.view.View.GONE);
            }

            // Highlight current prayer box
            styleActiveChip(views, R.id.ll_current_prayer_box, R.id.tv_current_prayer_name, R.id.tv_current_prayer_time, R.id.tv_current_iqamah_time);
            views.setBoolean(R.id.tv_current_time_separator, "setEnabled", false);
            views.setBoolean(R.id.tv_current_iqamah_separator, "setEnabled", false);

            // 3rd line: Next Prayer (Normal)
            views.setTextViewText(R.id.tv_next_prayer_name, nextLabel);
            views.setTextViewText(R.id.tv_next_prayer_time, state.nextPrayerTimeStr);

            String nextIqamah = getNextIqamahTime(state);
            boolean hasNextIqamah = hasValidIqamah(state.nextPrayerName, nextIqamah);

            if (showIqamah && hasNextIqamah) {
                views.setViewVisibility(R.id.tv_next_iqamah_separator, android.view.View.VISIBLE);
                views.setViewVisibility(R.id.tv_next_iqamah_time, android.view.View.VISIBLE);
                views.setTextViewText(R.id.tv_next_iqamah_time, nextIqamah);
            } else {
                views.setViewVisibility(R.id.tv_next_iqamah_separator, android.view.View.GONE);
                views.setViewVisibility(R.id.tv_next_iqamah_time, android.view.View.GONE);
            }

            views.setOnClickPendingIntent(R.id.widget_container_current, pendingIntent);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }

    private static void scheduleNextUpdate(Context context, long nextUpdateMs) {
        if (!hasAnyPrayerWidgets(context)) {
            cancelScheduledUpdate(context);
            return;
        }

        long now = System.currentTimeMillis();
        // W-4 & W-7: Add a small positive buffer past the prayer boundary so early
        // wakeups never re-select the same prayer; if nextUpdateMs is already in the
        // past, schedule a prompt 5s recovery refresh.
        long triggerMs = (nextUpdateMs > now) ? (nextUpdateMs + BOUNDARY_BUFFER_MS) : (now + 5_000L);

        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        PendingIntent pendingIntent = buildUpdatePendingIntent(context, pendingIntentFlags(true));
        alarmManager.cancel(pendingIntent);

        try {
            // W-4: Use setExactAndAllowWhileIdle instead of setAlarmClock so a passive
            // home-screen widget does not place a permanent alarm icon in the status bar.
            if (canUseExactAlarms(alarmManager)) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pendingIntent);
                Log.d(TAG, "Scheduled next widget update via setExactAndAllowWhileIdle at " + triggerMs);
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pendingIntent);
                Log.d(TAG, "Scheduled next widget update via setAndAllowWhileIdle at " + triggerMs);
            }
        } catch (SecurityException e) {
            Log.w(TAG, "Exact alarm permission denied for widget update, falling back to inexact", e);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pendingIntent);
            } else {
                alarmManager.setWindow(AlarmManager.RTC, triggerMs, INEXACT_WINDOW_MS, pendingIntent);
            }
        }
    }

    public static void cancelScheduledUpdate(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        PendingIntent pendingIntent = buildUpdatePendingIntent(
                context,
                PendingIntent.FLAG_NO_CREATE | pendingIntentFlags(false));
        if (pendingIntent != null) {
            alarmManager.cancel(pendingIntent);
            pendingIntent.cancel();
        }
    }

    public static boolean hasAnyPrayerWidgets(Context context) {
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
        return hasWidgetInstances(appWidgetManager, context, CompactPrayerWidget.class)
                || hasWidgetInstances(appWidgetManager, context, NextPrayerWidget.class)
                || hasWidgetInstances(appWidgetManager, context, CurrentPrayerWidget.class);
    }

    private static boolean hasWidgetInstances(AppWidgetManager manager, Context context, Class<?> providerClass) {
        return manager.getAppWidgetIds(new ComponentName(context, providerClass)).length > 0;
    }

    private static String getDisplayTimeForPrayer(ActiveWidgetState state) {
        switch (state.currentPrayerName) {
            case "Fajr":
                return state.schedule.fajr;
            case "Sunrise":
                return state.schedule.sunrise;
            case "Zuhr":
                return state.schedule.zuhr;
            case "Asr":
                return state.schedule.asr;
            case "Maghrib":
                return state.schedule.maghrib;
            case "Isha":
                return state.schedule.isha;
            default:
                return "-";
        }
    }

    private static PendingIntent buildLaunchAppPendingIntent(Context context, int requestCode) {
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                pendingIntentFlags(true));
    }
 
    private static PendingIntent buildUpdatePendingIntent(Context context, int flags) {
        Intent intent = new Intent(context, WidgetUpdateReceiver.class);
        intent.setAction(ACTION_UPDATE_PRAYER_WIDGETS);
        return PendingIntent.getBroadcast(context, REQUEST_CODE_WIDGET_ALARM, intent, flags);
    }

    private static boolean canUseExactAlarms(AlarmManager alarmManager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        return alarmManager.canScheduleExactAlarms();
    }

    private static int pendingIntentFlags(boolean updateCurrent) {
        int flags = PendingIntent.FLAG_IMMUTABLE;
        if (updateCurrent) {
            flags |= PendingIntent.FLAG_UPDATE_CURRENT;
        }
        return flags;
    }

    /**
     * Sets the overall widget alpha based on the user's glass opacity preference.
     * Uses setFloat("setAlpha", float) which is a safe RemoteViews method on View.
     */
    private static void applyGlassAlpha(Context context, RemoteViews views, int containerId, int widgetId, SharedPreferences prefs) {
        int opacity = clamp(resolveGlassOpacity(prefs, widgetId), MIN_GLASS_OPACITY, MAX_GLASS_OPACITY);
        float alpha = opacity / 100f;
        views.setFloat(containerId, "setAlpha", alpha);
    }
 
    private static int resolveGlassOpacity(SharedPreferences prefs, int widgetId) {
        // Try widget specific first
        String key = PREF_PREFIX_GLASS_OPACITY + widgetId;
        if (prefs.contains(key)) {
            return prefs.getInt(key, DEFAULT_GLASS_OPACITY);
        }

        if (!prefs.contains(PREF_WIDGET_GLASS_OPACITY)) {
            return DEFAULT_GLASS_OPACITY;
        }

        // Legacy global fallback — historically this pref was stored either
        // as Int (newer builds) or String (older PWA migration). Avoid
        // prefs.getAll(), which materialises a HashMap of every saved pref
        // on each call; with multiple widgets that's measurable I/O.
        try {
            return prefs.getInt(PREF_WIDGET_GLASS_OPACITY, DEFAULT_GLASS_OPACITY);
        } catch (ClassCastException notInt) {
            try {
                String s = prefs.getString(PREF_WIDGET_GLASS_OPACITY, null);
                if (s != null) return Integer.parseInt(s);
            } catch (ClassCastException | NumberFormatException ignored) {
                // Fall through to default below.
            }
        }
        return DEFAULT_GLASS_OPACITY;
    }

    /**
     * Highlights the active prayer chip while preserving rounded corners and border.
     * We map the active state to the disabled state via setEnabled(false) so the widget
     * automatically uses the dark/light ColorStateLists resolving natively in the RemoteViews.
     */
    private static void styleActiveChip(RemoteViews views, int rowId, int labelId, int timeId, int iqamahId) {
        views.setInt(rowId, "setBackgroundResource", R.drawable.widget_prayer_chip_active);
        views.setBoolean(labelId, "setEnabled", false);
        views.setBoolean(timeId, "setEnabled", false);
        if (iqamahId != 0) {
            views.setBoolean(iqamahId, "setEnabled", false);
        }
    }

    private static void resetChipStyling(RemoteViews views, int rowId, int labelId, int timeId, int iqamahId) {
        views.setInt(rowId, "setBackgroundResource", R.drawable.widget_prayer_chip);
        views.setBoolean(labelId, "setEnabled", true);
        views.setBoolean(timeId, "setEnabled", true);
        if (iqamahId != 0) {
            views.setBoolean(iqamahId, "setEnabled", true);
        }
    }
 
    private static void setIqamahDisplay(Context context, RemoteViews views, int viewId, String time, boolean show) {
        if (time != null && !time.equals("-") && show) {
            views.setTextViewText(viewId, context.getString(R.string.widget_iqamah_format, time));
            views.setViewVisibility(viewId, android.view.View.VISIBLE);
        } else {
            views.setViewVisibility(viewId, android.view.View.GONE);
        }
    }
 
    private static boolean hasValidIqamah(String prayerName, String iqamahTime) {
        return iqamahTime != null
                && !iqamahTime.isEmpty()
                && !"-".equals(iqamahTime)
                && !"Sunrise".equals(prayerName);
    }

    private static String displayPrayerName(ActiveWidgetState state, String internalName) {
        if (internalName == null) return "-";
        if ("Zuhr".equals(internalName) && state != null && state.schedule != null && state.schedule.isFriday) {
            return "Jumuah";
        }
        return internalName;
    }

    private static String getNextIqamahTime(ActiveWidgetState state) {
        switch (state.nextPrayerName) {
            case "Fajr": return state.schedule.fajrIqamah;
            case "Zuhr": return state.schedule.zuhrIqamah;
            case "Asr": return state.schedule.asrIqamah;
            case "Maghrib": return state.schedule.maghribIqamah;
            case "Isha": return state.schedule.ishaIqamah;
            default: return null;
        }
    }
 
    private static String getCurrentIqamahTime(ActiveWidgetState state) {
        switch (state.currentPrayerName) {
            case "Fajr": return state.schedule.fajrIqamah;
            case "Zuhr": return state.schedule.zuhrIqamah;
            case "Asr": return state.schedule.asrIqamah;
            case "Maghrib": return state.schedule.maghribIqamah;
            case "Isha": return state.schedule.ishaIqamah;
            default: return null;
        }
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}
