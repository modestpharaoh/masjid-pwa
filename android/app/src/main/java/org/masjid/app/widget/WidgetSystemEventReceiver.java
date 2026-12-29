package org.masjid.app.widget;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.UserManager;
import android.util.Log;

import androidx.core.app.NotificationManagerCompat;

import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import com.capacitorjs.plugins.localnotifications.LocalNotificationSchedule;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.getcapacitor.CapConfig;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import org.masjid.app.azan.AzanAlarmStore;

public class WidgetSystemEventReceiver extends BroadcastReceiver {
    private static final String TAG = "WidgetSystemReceiver";
    private static final long RECEIVER_TIMEOUT_MS = 8_000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) {
            return;
        }

        String action = intent.getAction();
        boolean isExactAlarmStateChanged = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action);

        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                && !Intent.ACTION_TIME_CHANGED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !isExactAlarmStateChanged) {
            Log.w(TAG, "Ignoring unsupported broadcast action: " + action);
            return;
        }

        Context appContext = context.getApplicationContext();
        Log.d(TAG, "Received system event: " + action);

        // Re-arm all future native Azan alarms via AlarmManager on reboot, update,
        // clock/timezone changes, and Android 12-17 exact-alarm permission changes.
        // Only arms future alarms (never launches FGS directly from BOOT_COMPLETED).
        AzanAlarmStore.restoreFutureAlarms(appContext);

        // Also keep any legacy Capacitor local notifications clean on non-boot events.
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || isExactAlarmStateChanged) {
            restoreFutureAzanNotifications(appContext);
        }

        // W-2: Use goAsync() so the async widget refresh & alarm reschedule completes
        // before Android freezes/reclaims the BroadcastReceiver process.
        final PendingResult pendingResult = goAsync();
        final AtomicBoolean finished = new AtomicBoolean(false);
        final Handler handler = new Handler(Looper.getMainLooper());
        final Runnable finishOnce = () -> {
            if (finished.compareAndSet(false, true)) {
                handler.removeCallbacksAndMessages(null);
                pendingResult.finish();
            }
        };
        handler.postDelayed(finishOnce, RECEIVER_TIMEOUT_MS);
        WidgetUpdater.refreshOrStop(appContext, finishOnce);
    }

    private void restoreFutureAzanNotifications(Context context) {
        try {
            UserManager um = context.getSystemService(UserManager.class);
            if (um != null && !um.isUserUnlocked()) {
                return;
            }

            NotificationStorage storage = new NotificationStorage(context);
            List<String> ids = storage.getSavedNotificationIds();
            if (ids == null || ids.isEmpty()) {
                return;
            }

            Date now = new Date();
            ArrayList<LocalNotification> futureNotifications = new ArrayList<>();
            for (String id : ids) {
                LocalNotification notification = storage.getSavedNotification(id);
                if (notification == null) continue;

                LocalNotificationSchedule schedule = notification.getSchedule();
                Date at = schedule != null ? schedule.getAt() : null;
                if (at != null && !at.after(now)) {
                    // Prune expired one-shot alerts so later reboots never fire a burst
                    storage.deleteNotification(id);
                    continue;
                }
                futureNotifications.add(notification);
            }

            if (futureNotifications.isEmpty()) {
                return;
            }

            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
                Log.d(TAG, "Skipping Azan restore: notifications are disabled by user");
                return;
            }

            CapConfig config = CapConfig.loadDefault(context);
            LocalNotificationManager manager =
                    new LocalNotificationManager(storage, null, context, config);
            manager.schedule(null, futureNotifications);
            Log.d(TAG, "Restored " + futureNotifications.size() + " future notification(s)");
        } catch (Exception e) {
            Log.w(TAG, "Failed to restore future Azan notifications", e);
        }
    }
}