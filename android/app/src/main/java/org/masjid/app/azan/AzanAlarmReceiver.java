package org.masjid.app.azan;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.masjid.app.MainActivity;
import org.masjid.app.R;

/**
 * Triggered by AlarmManager at exact prayer time.
 * Launches {@link AzanPlaybackService} for audible Azan/Beep playback, with a
 * defensive fallback notification if Android blocks background FGS start.
 */
public class AzanAlarmReceiver extends BroadcastReceiver {
    private static final String TAG = "AzanAlarmReceiver";

    private static final String CHANNEL_SILENT = "prayer_silent_v2";
    private static final String CHANNEL_FALLBACK_FAJR = "prayer_azan_fajr_v2";
    private static final String CHANNEL_FALLBACK_AZAN = "prayer_azan_v2";
    private static final String CHANNEL_FALLBACK_BEEP = "prayer_beep_v2";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !AzanAlarmStore.ACTION_FIRE_AZAN.equals(intent.getAction())) {
            return;
        }

        Context appContext = context.getApplicationContext();
        int alarmId = intent.getIntExtra(AzanAlarmStore.EXTRA_ID, 1001);
        String key = intent.getStringExtra(AzanAlarmStore.EXTRA_KEY);
        String name = intent.getStringExtra(AzanAlarmStore.EXTRA_NAME);
        String type = intent.getStringExtra(AzanAlarmStore.EXTRA_TYPE);

        if (key == null) key = "";
        if (name == null || name.isEmpty()) name = "Prayer";
        if (type == null || type.isEmpty()) type = "azan";

        AzanAlarmStore.removeById(appContext, alarmId);

        if (!NotificationManagerCompat.from(appContext).areNotificationsEnabled()) {
            Log.d(TAG, "Skipping prayer alert (" + name + "): notifications disabled");
            return;
        }

        if ("silent".equalsIgnoreCase(type)) {
            postSimpleNotification(appContext, alarmId, name, CHANNEL_SILENT, null, false);
            return;
        }

        Intent serviceIntent = new Intent(appContext, AzanPlaybackService.class);
        serviceIntent.setAction(AzanPlaybackService.ACTION_PLAY_AZAN);
        serviceIntent.putExtra(AzanAlarmStore.EXTRA_ID, alarmId);
        serviceIntent.putExtra(AzanAlarmStore.EXTRA_KEY, key);
        serviceIntent.putExtra(AzanAlarmStore.EXTRA_NAME, name);
        serviceIntent.putExtra(AzanAlarmStore.EXTRA_TYPE, type);

        try {
            ContextCompat.startForegroundService(appContext, serviceIntent);
        } catch (Exception e) {
            // Android 14-17 may throw ForegroundServiceStartNotAllowedException if exact
            // alarms are disabled or OEM background rules intervene. Fall back gracefully
            // to a standard sound notification channel so the user is still alerted.
            Log.w(TAG, "Foreground service start blocked; posting fallback notification for " + name, e);
            String fallbackChannel;
            String rawSound;
            if ("beep".equalsIgnoreCase(type)) {
                fallbackChannel = CHANNEL_FALLBACK_BEEP;
                rawSound = "prayer_beep";
            } else if ("fajr".equalsIgnoreCase(key)) {
                fallbackChannel = CHANNEL_FALLBACK_FAJR;
                rawSound = "fajr_mashari";
            } else {
                fallbackChannel = CHANNEL_FALLBACK_AZAN;
                rawSound = "azan_makka";
            }
            postSimpleNotification(appContext, alarmId, name, fallbackChannel, rawSound, true);
        }
    }

    static void postSimpleNotification(
            Context context,
            int notifId,
            String prayerName,
            String channelId,
            String rawSoundName,
            boolean highImportance
    ) {
        ensureChannel(context, channelId, rawSoundName, highImportance);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
                context,
                notifId,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_masjid)
                .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher))
                .setColor(Color.parseColor("#10b981"))
                .setContentTitle("\uD83D\uDD4C " + prayerName + " Prayer Time")
                .setContentText("It is time for " + prayerName + " prayer.")
                .setContentIntent(contentPi)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(highImportance ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_LOW);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
    }

    private static void ensureChannel(Context context, String channelId, String rawSoundName, boolean highImportance) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        String name;
        String desc;
        if (CHANNEL_SILENT.equals(channelId)) {
            name = "Silent Prayer Alert";
            desc = "Visual prayer reminder without sound";
        } else if (CHANNEL_FALLBACK_FAJR.equals(channelId)) {
            name = "Fajr Azan (Fallback)";
            desc = "Fajr prayer notification fallback sound";
        } else if (CHANNEL_FALLBACK_BEEP.equals(channelId)) {
            name = "Prayer Beep (Fallback)";
            desc = "Short prayer beep fallback sound";
        } else {
            name = "Prayer Azan (Fallback)";
            desc = "Prayer notification fallback sound";
        }

        int importance = highImportance ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_LOW;
        NotificationChannel ch = new NotificationChannel(channelId, name, importance);
        ch.setDescription(desc);
        ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        ch.enableLights(true);
        ch.setLightColor(Color.parseColor("#10b981"));

        if (rawSoundName != null && !rawSoundName.isEmpty()) {
            Uri soundUri = Uri.parse(
                    ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/raw/" + rawSoundName);
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            ch.setSound(soundUri, attrs);
            ch.enableVibration(true);
        } else {
            ch.setSound(null, null);
            ch.enableVibration(false);
        }

        nm.createNotificationChannel(ch);
    }
}
