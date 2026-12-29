package org.masjid.app.media;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.widget.Toast;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import org.masjid.app.R;

public class MediaPlaybackManager implements Player.Listener {
    private static final String TAG = "MediaPlaybackManager";
    private static final float TTS_SPEECH_RATE = 0.85f;
    private static final long BASE_RADIO_RETRY_DELAY_MS = 1000L;

    private final Context context;
    private final ExoPlayer player;
    private final Handler mainHandler;
    private volatile TextToSpeech tts;
    private volatile boolean isTtsInitialized = false;
    private volatile byte[] prayerArtworkBytes;

    private List<RadioStation> stations = Collections.emptyList(); // immutable after setStations()
    private int currentStationIndex = -1;
    private int consecutiveRadioErrors = 0;
    private Runnable pendingRetryRunnable;

    // Pending cold-start TTS request if playPrayerQueue() arrives before TTS finishes init (M-2)
    private List<PrayerTtsEntry> pendingPrayerEntries;
    private int pendingPrayerStartIndex = 0;
    private int pendingPrayerGen = -1;

    // Playback Speed State
    private static final float[] SPEEDS = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f};
    private int currentSpeedIndex = 2; // Default to 1.0x

    // Generation counter incremented on every playback-mode switch to prevent
    // async TTS synthesis from hijacking a newer Radio/Quran selection (M-2).
    private final AtomicInteger playbackGeneration = new AtomicInteger(0);

    // Guard: set to true once release() is called; prevents post-release player access.
    private final AtomicBoolean released = new AtomicBoolean(false);

    // TTS synthesis executor — runs file synthesis off main thread
    private final ExecutorService ttsExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "TtsSynthesis");
        t.setPriority(Thread.MIN_PRIORITY);
        return t;
    });

    // Callback to notify the service when TTS state changes
    private volatile TtsStateCallback ttsStateCallback;

    public interface TtsStateCallback {
        void onTtsStarted(String title, String subtitle);
        void onTtsFinished();
        void onTtsError();
    }

    public MediaPlaybackManager(Context context) {
        this.context = context;
        this.mainHandler = new Handler(Looper.getMainLooper());
        this.player = new ExoPlayer.Builder(context).build();
        this.player.addListener(this);

        // Configure audio focus so the player properly:
        // - Requests focus when playing (enables sound on first use)
        // - Releases focus when stopped
        // - Pauses/ducks when another app takes focus
        // - Stops other media apps when we start playing
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();
        player.setAudioAttributes(audioAttributes, /* handleAudioFocus= */ true);

        this.tts = new TextToSpeech(context, status -> {
            if (released.get()) return;
            if (status == TextToSpeech.SUCCESS && tts != null) {
                // M-2: Validate TTS language support with clean fallback chain
                int langRes = tts.setLanguage(Locale.UK);
                if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                    langRes = tts.setLanguage(Locale.US);
                }
                if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.getDefault());
                }
                tts.setSpeechRate(TTS_SPEECH_RATE);
                isTtsInitialized = true;

                // Drain any cold-start prayer announcement that arrived before TTS was ready
                mainHandler.post(() -> {
                    if (released.get()) return;
                    if (pendingPrayerEntries != null && pendingPrayerGen == playbackGeneration.get()) {
                        List<PrayerTtsEntry> entries = pendingPrayerEntries;
                        int startIdx = pendingPrayerStartIndex;
                        pendingPrayerEntries = null;
                        pendingPrayerGen = -1;
                        playPrayerQueue(entries, startIdx);
                    }
                });
            } else {
                Log.e(TAG, "TTS initialization failed with status: " + status);
            }
        });

        // Clean up any stale TTS audio files from previous aborted sessions.
        // Defer to the TTS executor so we never touch the disk on the main thread
        // during service start-up (which would risk an ANR on slow devices).
        ttsExecutor.execute(this::cleanUpTtsDirectory);
    }

    public ExoPlayer getPlayer() {
        return player;
    }

    public void setTtsStateCallback(TtsStateCallback callback) {
        this.ttsStateCallback = callback;
    }

    public void setStations(List<RadioStation> stations) {
        // Wrap in an unmodifiable view so concurrent reads from the ttsExecutor
        // thread cannot race with a hypothetical future write (H-2).
        this.stations = Collections.unmodifiableList(new ArrayList<>(stations));
    }

    public void setPrayerArtworkBytes(byte[] prayerArtworkBytes) {
        this.prayerArtworkBytes = prayerArtworkBytes;
    }

    /* ------------------------------------------------------------------ */
    /*  Radio Playback                                                     */
    /* ------------------------------------------------------------------ */

    /**
     * Builds a playlist of all stations (in original order) and starts
     * playback at the given index. Prev/next controls cycle through the
     * list while preserving the original sorting.
     */
    public void playStationAtIndex(int index) {
        if (stations.isEmpty() || index < 0 || index >= stations.size()) {
            Log.e(TAG, "Invalid station index: " + index);
            return;
        }

        playbackGeneration.incrementAndGet();
        pendingPrayerEntries = null;
        pendingPrayerGen = -1;
        cancelPendingRetry();
        stopTts();
        currentStationIndex = index;
        consecutiveRadioErrors = 0;
        player.setRepeatMode(Player.REPEAT_MODE_ALL);

        List<MediaItem> playlist = buildStationPlaylist();
        player.setMediaItems(playlist, index, 0);
        player.prepare();
        player.play();
    }

    /**
     * Returns resolved MediaItems for the entire station playlist in the
     * original station order.
     */
    public List<MediaItem> buildStationPlaylist() {
        List<MediaItem> items = new ArrayList<>();
        for (RadioStation station : stations) {
            items.add(station.toMediaItem());
        }
        return items;
    }

    /* ------------------------------------------------------------------ */
    /*  Quran Playback                                                    */
    /* ------------------------------------------------------------------ */

    public List<MediaItem> buildQuranPlaylist(List<QuranSurah> surahs, byte[] artworkBytes) {
        // NOTE: this is invoked from `fetchExecutor` (see MasjidMediaService
        // .resolveQuranSurahPlayback) — ExoPlayer is single-threaded and
        // would throw "Player is accessed on the wrong thread" if we touched
        // it directly here. Post the player/TTS state changes back to the
        // application looper. The framework will load the returned items on
        // the main thread once the future resolves, so this only needs to
        // configure the repeat mode and abort any in-flight TTS.
        playbackGeneration.incrementAndGet();
        mainHandler.post(() -> {
            if (released.get()) return;
            pendingPrayerEntries = null;
            pendingPrayerGen = -1;
            cancelPendingRetry();
            currentStationIndex = -1;
            consecutiveRadioErrors = 0;
            stopTts();
            player.setRepeatMode(Player.REPEAT_MODE_ALL); // Loop 114 surahs
        });

        List<MediaItem> items = new ArrayList<>();
        for (QuranSurah surah : surahs) {
            items.add(surah.toMediaItem(artworkBytes));
        }
        return items;
    }

    /* ------------------------------------------------------------------ */
    /*  Playback Speed Custom Action                                     */
    /* ------------------------------------------------------------------ */

    public void cycleSpeed() {
        currentSpeedIndex = (currentSpeedIndex + 1) % SPEEDS.length;
        float newSpeed = SPEEDS[currentSpeedIndex];
        player.setPlaybackParameters(new androidx.media3.common.PlaybackParameters(newSpeed));
    }

    public androidx.media3.session.CommandButton getSpeedCommandButton() {
        float speed = SPEEDS[currentSpeedIndex];
        String displayName = speed + "x Speed";

        int iconResId;
        switch (currentSpeedIndex) {
            case 0: iconResId = R.drawable.ic_speed_05; break; // 0.5x
            case 1: iconResId = R.drawable.ic_speed_075; break; // 0.75x
            case 2: iconResId = R.drawable.ic_speed_10; break; // 1.0x
            case 3: iconResId = R.drawable.ic_speed_125; break; // 1.25x
            case 4: iconResId = R.drawable.ic_speed_15; break; // 1.5x
            case 5: iconResId = R.drawable.ic_speed_175; break; // 1.75x
            case 6: iconResId = R.drawable.ic_speed_20; break; // 2.0x
            default: iconResId = R.drawable.ic_speed_10; break;
        }
        
        return new androidx.media3.session.CommandButton.Builder()
                .setDisplayName(displayName)
                .setIconResId(iconResId)
                .setSessionCommand(new androidx.media3.session.SessionCommand(MediaIds.ACTION_CYCLE_SPEED, android.os.Bundle.EMPTY))
                .setEnabled(true)
                .build();
    }

    /* ------------------------------------------------------------------ */
    /*  TTS → Audio File → ExoPlayer Queue                                 */
    /*  Synthesizes each prayer to a WAV file, then loads all as a         */
    /*  playlist in ExoPlayer. This enables prev/next between prayers      */
    /*  and avoids the "Getting your Selections" loading screen.           */
    /* ------------------------------------------------------------------ */

    /** Prayer entry used to build TTS audio items. */
    public static class PrayerTtsEntry {
        public final String mediaId;
        public final String title;
        public final String subtitle;
        public final String ttsText;

        public PrayerTtsEntry(String mediaId, String title, String subtitle, String ttsText) {
            this.mediaId  = mediaId;
            this.title    = title;
            this.subtitle = subtitle;
            this.ttsText  = ttsText;
        }
    }

    /**
     * Returns the shared TTS audio cache directory.
     * Using a single helper avoids the duplicated {@code "tts_audio"} literal
     * that previously appeared in both {@link #playPrayerQueue} and {@link #release()}.
     */
    private File getTtsDir() {
        return new File(context.getCacheDir(), MediaIds.TTS_DIR_NAME);
    }
    
    private void cleanUpTtsDirectory() {
        File ttsDir = getTtsDir();
        if (ttsDir.exists()) {
            File[] files = ttsDir.listFiles();
            if (files != null) {
                for (File f : files) f.delete();
            }
            // Optionally delete the directory itself, or leave it empty
            boolean deleted = ttsDir.delete();
            Log.d(TAG, "Cleaned up old TTS directory: " + deleted);
        }
    }

    /**
     * Synthesizes all prayer TTS entries to WAV files, then loads them
     * as an ExoPlayer playlist starting at the given index.
     * This allows prev/next media controls between prayers.
     *
     * <p><b>Fix C-2:</b> The {@link UtteranceProgressListener} is registered
     * ONCE before the loop.  Each utterance ID encodes the entry index so the
     * single listener can route {@code countDown()} to the correct latch —
     * eliminating the race condition and listener leak that occurred when the
     * listener was replaced on every iteration.
     */
    public void playPrayerQueue(List<PrayerTtsEntry> entries, int startIndex) {
        final int myGen = playbackGeneration.incrementAndGet();
        cancelPendingRetry();
        currentStationIndex = -1;
        consecutiveRadioErrors = 0;

        if (!isTtsInitialized) {
            // M-2: Queue request until cold-start TTS finishes initializing instead of dropping it
            Log.i(TAG, "TTS still initializing; deferring prayer announcement");
            pendingPrayerEntries = new ArrayList<>(entries);
            pendingPrayerStartIndex = startIndex;
            pendingPrayerGen = myGen;
            return;
        }

        pendingPrayerEntries = null;
        pendingPrayerGen = -1;

        // Stop any current playback and reset speed to 1.0x for TTS (M-8)
        player.stop();
        player.clearMediaItems();
        player.setRepeatMode(Player.REPEAT_MODE_OFF);
        resetSpeedToNormal();
        stopTts();

        TtsStateCallback cb = ttsStateCallback;
        if (cb != null) {
            String title = (startIndex >= 0 && startIndex < entries.size())
                    ? entries.get(startIndex).title : "Prayer Times";
            cb.onTtsStarted(title, context.getString(R.string.aa_speaking));
        }

        // Synthesize on background thread
        ttsExecutor.execute(() -> {
            if (released.get() || myGen != playbackGeneration.get()) return;

            // Capture a local ref so release() setting tts=null cannot NPE us.
            final TextToSpeech localTts = tts;
            if (localTts == null) {
                Log.e(TAG, "TTS was shut down before synthesis started");
                return;
            }

            File ttsDir = getTtsDir();

            // M-1: Wipe stale/partial files from a previous session before starting.
            if (ttsDir.exists()) {
                File[] old = ttsDir.listFiles();
                if (old != null) { for (File f : old) f.delete(); }
            } else {
                ttsDir.mkdirs();
            }

            List<MediaItem> playlist = new ArrayList<>();

            // C-2 fix: one shared map of latch+success keyed by utterance ID.
            // The listener is set once, before the loop.
            final Map<String, CountDownLatch> latchMap   = new ConcurrentHashMap<>();
            final Map<String, boolean[]>      successMap = new ConcurrentHashMap<>();

            localTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String uid) {}

                @Override public void onDone(String uid) {
                    boolean[] s = successMap.get(uid);
                    if (s != null) s[0] = true;
                    CountDownLatch l = latchMap.get(uid);
                    if (l != null) l.countDown();
                }

                @Override public void onError(String uid) {
                    Log.e(TAG, "TTS synthesis error uid=" + uid);
                    CountDownLatch l = latchMap.get(uid);
                    if (l != null) l.countDown();
                }
            });

            for (int i = 0; i < entries.size(); i++) {
                if (released.get() || myGen != playbackGeneration.get() || Thread.currentThread().isInterrupted()) break;

                PrayerTtsEntry entry      = entries.get(i);
                String         uid        = "prayer_synth_" + myGen + "_" + i;
                File           outputFile = new File(ttsDir, "prayer_" + i + ".wav");

                CountDownLatch latch   = new CountDownLatch(1);
                boolean[]      success = {false};
                latchMap.put(uid, latch);
                successMap.put(uid, success);

                int result = localTts.synthesizeToFile(entry.ttsText, null, outputFile, uid);
                if (result != TextToSpeech.SUCCESS) {
                    Log.e(TAG, "synthesizeToFile failed for: " + entry.title);
                    latchMap.remove(uid);
                    successMap.remove(uid);
                    continue;
                }

                try {
                    if (!latch.await(10, TimeUnit.SECONDS)) {
                        Log.e(TAG, "TTS synthesis timed out for: " + entry.title);
                        latchMap.remove(uid);
                        successMap.remove(uid);
                        continue;
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                }

                latchMap.remove(uid);
                successMap.remove(uid);

                if (!success[0] || !outputFile.exists()) continue;

                MediaItem item = new MediaItem.Builder()
                        .setMediaId(entry.mediaId)
                        .setUri(Uri.fromFile(outputFile))
                        .setMediaMetadata(buildPrayerTtsMetadata(entry))
                        .build();
                playlist.add(item);
            }

            // Abort silently if user switched to Radio/Quran while TTS was synthesizing (M-2)
            if (released.get() || myGen != playbackGeneration.get()) {
                return;
            }

            if (playlist.isEmpty()) {
                Log.e(TAG, "No TTS files synthesized");
                mainHandler.post(() -> {
                    if (released.get() || myGen != playbackGeneration.get()) return;
                    TtsStateCallback c = ttsStateCallback;
                    if (c != null) c.onTtsError();
                });
                return;
            }

            // Clamp startIndex
            int safeStart = Math.max(0, Math.min(startIndex, playlist.size() - 1));
            final List<MediaItem> finalPlaylist = playlist;
            final int             finalStart    = safeStart;

            mainHandler.post(() -> {
                if (released.get() || myGen != playbackGeneration.get()) return;
                player.setMediaItems(finalPlaylist, finalStart, 0);
                player.prepare();
                player.play();
            });
        });
    }

    /**
     * Converts "HH:MM" (24h) to spoken form, e.g. "04:30" → "4 30 AM", "13:45" → "1 45 PM".
     */
    public String formatTimeForSpeech(String hhmm) {
        if (hhmm == null || hhmm.equals("-") || hhmm.isEmpty()) return "not available";
        try {
            String[] parts = hhmm.split(":");
            int h    = Integer.parseInt(parts[0]);
            int m    = Integer.parseInt(parts[1]);
            String ampm = h >= 12 ? "PM" : "AM";
            int h12 = h % 12;
            if (h12 == 0) h12 = 12;
            if (m == 0) {
                return h12 + " " + ampm;
            }
            return h12 + " " + String.format(Locale.US, "%02d", m) + " " + ampm;
        } catch (Exception e) {
            return hhmm;
        }
    }

    private void stopTts() {
        // Capture once: release() may null `tts` between the two reads,
        // which would otherwise NPE on the second access.
        TextToSpeech localTts = tts;
        if (localTts != null && localTts.isSpeaking()) {
            try {
                localTts.stop();
            } catch (Exception ignored) {
                // Engine may have shut down between isSpeaking() and stop().
            }
        }
    }

    private MediaMetadata buildPrayerTtsMetadata(PrayerTtsEntry entry) {
        return MediaArtworkUtils.buildMetadata(
                entry.title,
                entry.subtitle,
                false,
                true,
                prayerArtworkBytes
        );
    }

    public static boolean isTtsMediaId(String mediaId) {
        if (mediaId == null) return false;
        return mediaId.startsWith(MediaIds.PRAYER_PREFIX)
                || "TTS_INTRO".equals(mediaId)
                || "TTS_OUTRO".equals(mediaId);
    }

    private void resetSpeedToNormal() {
        if (currentSpeedIndex != 2) {
            currentSpeedIndex = 2; // 1.0f
            player.setPlaybackParameters(new androidx.media3.common.PlaybackParameters(1.0f));
        }
    }

    private void cancelPendingRetry() {
        if (pendingRetryRunnable != null) {
            mainHandler.removeCallbacks(pendingRetryRunnable);
            pendingRetryRunnable = null;
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Player.Listener                                                    */
    /* ------------------------------------------------------------------ */

    @Override
    public void onPlayerError(PlaybackException error) {
        Log.e(TAG, "Player error: " + error.getMessage(), error);
        cancelPendingRetry();

        // Show toast on main thread for stream errors
        mainHandler.post(() -> {
            if (released.get()) return;
            Toast.makeText(context,
                    context.getString(R.string.aa_stream_error),
                    Toast.LENGTH_SHORT).show();
        });

        // M-1: Only auto-skip when the currently active item is genuinely a Radio stream,
        // and cap retries to one full pass across stations to avoid infinite offline loops.
        MediaItem currentItem = player.getCurrentMediaItem();
        boolean isCurrentRadio = currentItem != null
                && currentItem.mediaId != null
                && currentItem.mediaId.startsWith(MediaIds.RADIO_PREFIX);

        if (isCurrentRadio && currentStationIndex >= 0 && !stations.isEmpty()) {
            consecutiveRadioErrors++;
            if (consecutiveRadioErrors >= stations.size()) {
                Log.w(TAG, "All " + stations.size() + " radio stations failed; stopping auto-retry");
                return;
            }

            int nextIndex = (currentStationIndex + 1) % stations.size();
            long backoffMs = BASE_RADIO_RETRY_DELAY_MS * Math.min(consecutiveRadioErrors, 4);
            final int capturedGen = playbackGeneration.get();
            Log.w(TAG, "Stream failed (" + consecutiveRadioErrors + "/" + stations.size()
                    + "), trying next station in " + backoffMs + "ms: " + stations.get(nextIndex).getName());

            pendingRetryRunnable = () -> {
                pendingRetryRunnable = null;
                if (released.get() || capturedGen != playbackGeneration.get()) return;
                MediaItem active = player.getCurrentMediaItem();
                if (active == null || active.mediaId == null
                        || !active.mediaId.startsWith(MediaIds.RADIO_PREFIX)) {
                    return;
                }
                player.seekToNextMediaItem();
                player.prepare();
                player.play();
            };
            mainHandler.postDelayed(pendingRetryRunnable, backoffMs);
        }
    }

    @Override
    public void onMediaItemTransition(MediaItem mediaItem, int reason) {
        cancelPendingRetry();

        if (mediaItem == null || mediaItem.mediaId == null) {
            currentStationIndex = -1;
            return;
        }

        String mediaId = mediaItem.mediaId;
        if (mediaId.startsWith(MediaIds.RADIO_PREFIX)) {
            int radioIdx = MediaIds.parseRadioIndex(mediaId);
            if (radioIdx >= 0 && radioIdx < stations.size()) {
                currentStationIndex = radioIdx;
            } else {
                currentStationIndex = -1;
            }
            // Invalidate any in-flight TTS synthesis when radio starts (M-2)
            playbackGeneration.incrementAndGet();
            // Enforce 1.0x speed for live radio
            resetSpeedToNormal();
        } else {
            // M-1: Reset station index when leaving radio (Quran or Prayer TTS)
            currentStationIndex = -1;
            consecutiveRadioErrors = 0;

            if (isTtsMediaId(mediaId)) {
                // M-8: Enforce 1.0x speed for TTS announcements (avoid compounding on 0.85x)
                resetSpeedToNormal();
            } else {
                // Switching to Quran cancels any in-flight TTS synthesis
                playbackGeneration.incrementAndGet();
            }
        }
    }

    @Override
    public void onPlaybackStateChanged(int playbackState) {
        if (playbackState == Player.STATE_READY) {
            consecutiveRadioErrors = 0;
        } else if (playbackState == Player.STATE_ENDED) {
            // M-8: Only fire onTtsFinished() when a TTS track actually ended
            MediaItem currentItem = player.getCurrentMediaItem();
            if (currentItem != null && isTtsMediaId(currentItem.mediaId)) {
                TtsStateCallback cb = ttsStateCallback;
                if (cb != null) {
                    cb.onTtsFinished();
                }
            }
        }
    }

    @Override
    public void onIsPlayingChanged(boolean isPlaying) {
        if (!isPlaying && player.getPlaybackState() != Player.STATE_BUFFERING) {
            cancelPendingRetry();
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Lifecycle                                                           */
    /* ------------------------------------------------------------------ */

    public void release() {
        // H-1: Signal to any in-flight background tasks that we are done.
        released.set(true);
        playbackGeneration.incrementAndGet();
        cancelPendingRetry();
        pendingPrayerEntries = null;
        pendingPrayerGen = -1;
        // M-2: Sever callback reference so the service's anonymous class can be GC'd.
        ttsStateCallback = null;

        player.removeListener(this);
        player.release();
        ttsExecutor.shutdownNow();
        try {
            // M-2: Wait briefly for active TTS synthesis to stop before shutting down TTS
            // and deleting WAV files so there is no concurrent shutdown/delete race.
            ttsExecutor.awaitTermination(800, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }

        TextToSpeech localTts = tts;
        tts = null;
        if (localTts != null) {
            try {
                localTts.stop();
                localTts.shutdown();
            } catch (Exception ignored) {}
        }

        // Clean up TTS audio files and the directory itself.
        cleanUpTtsDirectory();
    }
}
