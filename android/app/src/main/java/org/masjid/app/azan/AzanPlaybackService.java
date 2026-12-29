package org.masjid.app.azan;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import org.masjid.app.BuildConfig;
import org.masjid.app.MainActivity;
import org.masjid.app.R;

/**
 * Foreground media-playback service that plays the full Azan (or Prayer Beep)
 * reliably on Android 7 through Android 17 (API 24-37) with a "Stop Azan"
 * notification action and clean AudioFocus / WakeLock lifecycle handling.
 */
public class AzanPlaybackService extends Service {
    private static final String TAG = "AzanPlaybackService";

    public static final String ACTION_PLAY_AZAN = BuildConfig.APPLICATION_ID + ".azan.ACTION_PLAY_AZAN";
    public static final String ACTION_STOP_AZAN = BuildConfig.APPLICATION_ID + ".azan.ACTION_STOP_AZAN";

    private static final String CHANNEL_PLAYBACK = "prayer_azan_playback_v2";
    private static final int FOREGROUND_NOTIF_ID = 9050;
    private static final long MAX_WAKELOCK_MS = 4 * 60 * 1000L; // 4 minutes safety ceiling

    private MediaPlayer mediaPlayer;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private String activePrayerName = "Prayer";
    private boolean audioFocusHeld = false;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            Log.d(TAG, "Audio focus lost (" + focusChange + "); stopping Azan playback");
            finishPlayback(false);
        }
    };

    public static void stop(Context context) {
        if (context == null) return;
        try {
            Intent stopIntent = new Intent(context.getApplicationContext(), AzanPlaybackService.class);
            stopIntent.setAction(ACTION_STOP_AZAN);
            context.getApplicationContext().stopService(stopIntent);
        } catch (Exception e) {
            Log.w(TAG, "Error stopping AzanPlaybackService", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        ensurePlaybackChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP_AZAN.equals(action)) {
            Log.d(TAG, "Stop action received");
            finishPlayback(true);
            return START_NOT_STICKY;
        }

        String key = intent != null ? intent.getStringExtra(AzanAlarmStore.EXTRA_KEY) : "";
        String name = intent != null ? intent.getStringExtra(AzanAlarmStore.EXTRA_NAME) : "Prayer";
        String type = intent != null ? intent.getStringExtra(AzanAlarmStore.EXTRA_TYPE) : "azan";
        if (name == null || name.isEmpty()) name = "Prayer";
        if (key == null) key = "";
        if (type == null || type.isEmpty()) type = "azan";
        activePrayerName = name;

        boolean isBeep = "beep".equalsIgnoreCase(type);
        Notification playingNotif = buildNotification(name, isBeep ? "Prayer time alert" : "Playing Azan\u2026", true);

        // Call startForeground immediately to satisfy Android 12-17 FGS timing rules.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(FOREGROUND_NOTIF_ID, playingNotif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(FOREGROUND_NOTIF_ID, playingNotif);
        }

        // Respect device Silent / Vibrate / Do Not Disturb states
        if (shouldSuppressAudio()) {
            Log.d(TAG, "Device is in Silent/Vibrate/DND mode; showing visual reminder only");
            vibrateBrieflyIfVibrateMode();
            finishPlayback(false);
            return START_NOT_STICKY;
        }

        int rawResId;
        if (isBeep) {
            rawResId = R.raw.prayer_beep;
        } else if ("fajr".equalsIgnoreCase(key)) {
            rawResId = R.raw.fajr_mashari;
        } else {
            rawResId = R.raw.azan_makka;
        }

        startMediaPlayback(rawResId);
        return START_NOT_STICKY;
    }

    private boolean shouldSuppressAudio() {
        if (audioManager != null) {
            int ringerMode = audioManager.getRingerMode();
            if (ringerMode == AudioManager.RINGER_MODE_SILENT
                    || ringerMode == AudioManager.RINGER_MODE_VIBRATE) {
                return true;
            }
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            int filter = nm.getCurrentInterruptionFilter();
            if (filter == NotificationManager.INTERRUPTION_FILTER_NONE
                    || filter == NotificationManager.INTERRUPTION_FILTER_ALARMS
                    || filter == NotificationManager.INTERRUPTION_FILTER_PRIORITY) {
                return true;
            }
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private void vibrateBrieflyIfVibrateMode() {
        if (audioManager == null || audioManager.getRingerMode() != AudioManager.RINGER_MODE_VIBRATE) {
            return;
        }
        try {
            Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(new long[]{0, 300, 150, 300}, -1));
                } else {
                    vibrator.vibrate(new long[]{0, 300, 150, 300}, -1);
                }
            }
        } catch (Exception ignored) {}
    }

    private void startMediaPlayback(int rawResId) {
        releasePlayer();
        acquireWakeLock();

        AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();

        requestAudioFocus(audioAttrs);

        try (AssetFileDescriptor afd = getResources().openRawResourceFd(rawResId)) {
            if (afd == null) {
                Log.e(TAG, "Raw audio resource missing: " + rawResId);
                finishPlayback(false);
                return;
            }

            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(audioAttrs);
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            mp.setOnPreparedListener(player -> {
                try {
                    player.start();
                } catch (Exception e) {
                    Log.e(TAG, "Failed to start MediaPlayer", e);
                    finishPlayback(false);
                }
            });
            mp.setOnCompletionListener(player -> {
                Log.d(TAG, "Azan playback completed for " + activePrayerName);
                finishPlayback(false);
            });
            mp.setOnErrorListener((player, what, extra) -> {
                Log.e(TAG, "MediaPlayer error what=" + what + " extra=" + extra);
                finishPlayback(false);
                return true;
            });

            mediaPlayer = mp;
            mp.prepareAsync();
        } catch (Exception e) {
            Log.e(TAG, "Failed preparing Azan audio", e);
            finishPlayback(false);
        }
    }

    private void finishPlayback(boolean removeNotification) {
        releasePlayer();
        abandonAudioFocus();
        releaseWakeLock();

        if (!removeNotification) {
            // Update to a quiet reminder without the Stop button and detach so it stays in the shade.
            Notification reminder = buildNotification(
                    activePrayerName,
                    "It is time for " + activePrayerName + " prayer.",
                    false
            );
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(FOREGROUND_NOTIF_ID, reminder);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                //noinspection deprecation
                stopForeground(false);
            }
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                //noinspection deprecation
                stopForeground(true);
            }
        }
        stopSelf();
    }

    private Notification buildNotification(String prayerName, String body, boolean includeStopAction) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
                this,
                FOREGROUND_NOTIF_ID,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_PLAYBACK)
                .setSmallIcon(R.drawable.ic_stat_masjid)
                .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
                .setColor(Color.parseColor("#10b981"))
                .setContentTitle("\uD83D\uDD4C " + prayerName + " Prayer Time")
                .setContentText(body)
                .setContentIntent(contentPi)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSilent(true)
                .setAutoCancel(!includeStopAction);

        if (includeStopAction) {
            Intent stopIntent = new Intent(this, AzanPlaybackService.class);
            stopIntent.setAction(ACTION_STOP_AZAN);
            PendingIntent stopPi = PendingIntent.getService(
                    this,
                    FOREGROUND_NOTIF_ID + 1,
                    stopIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "Stop Azan", stopPi);
            builder.setDeleteIntent(stopPi);
        }

        return builder.build();
    }

    private void ensurePlaybackChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        // Sound is null on the channel because MediaPlayer plays the full Azan directly.
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_PLAYBACK,
                "Prayer Azan Playback",
                NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription("Full Azan playback and prayer alerts with Stop control");
        ch.setSound(null, null);
        ch.enableVibration(true);
        ch.enableLights(true);
        ch.setLightColor(Color.parseColor("#10b981"));
        ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private void requestAudioFocus(AudioAttributes attrs) {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                audioFocusHeld = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            } else {
                //noinspection deprecation
                int res = audioManager.requestAudioFocus(
                        focusChangeListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
                audioFocusHeld = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            }
        } catch (Exception e) {
            Log.w(TAG, "Audio focus request failed", e);
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null || !audioFocusHeld) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                //noinspection deprecation
                audioManager.abandonAudioFocus(focusChangeListener);
            }
        } catch (Exception ignored) {}
        audioFocusHeld = false;
    }

    private void acquireWakeLock() {
        releaseWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, BuildConfig.APPLICATION_ID + ":AzanPlayback");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(MAX_WAKELOCK_MS);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not acquire wake lock", e);
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) {
                    wakeLock.release();
                }
            } catch (Exception ignored) {}
            wakeLock = null;
        }
    }

    private void releasePlayer() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    @Override
    public void onDestroy() {
        releasePlayer();
        abandonAudioFocus();
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
