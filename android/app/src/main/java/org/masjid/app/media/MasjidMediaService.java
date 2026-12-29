package org.masjid.app.media;

import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaSession;

import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import org.masjid.app.R;
import org.masjid.app.widget.ActiveWidgetState;
import org.masjid.app.widget.PrayerDataProvider;
import org.masjid.app.widget.PrayerTimeData;

public class MasjidMediaService extends MediaLibraryService {
    private static final String TAG = "MasjidMediaService";

    private static final int PRAYER_ARTWORK_RESOURCE_ID = R.mipmap.ic_launcher;

    // C-1: Maximum logo size we will load into memory (200 KB)
    private static final int MAX_LOGO_BYTES = 200 * 1024;

    // Bounded LRU search cache to prevent unbounded memory growth on long Auto sessions
    private static final int MAX_SEARCH_CACHE_ENTRIES = 16;
    // Defensive cap on user-supplied query length
    private static final int MAX_SEARCH_QUERY_LENGTH = 200;

    private MediaLibrarySession session;
    private MediaPlaybackManager playbackManager;
    // M-4: Immutable snapshots swapped atomically so fetchExecutor reads never race with onDestroy()
    private volatile List<RadioStation> stations = Collections.emptyList();
    private volatile List<QuranReciter> quranReciters = Collections.emptyList();

    // Cached prayer data for building the browse tree
    private volatile ActiveWidgetState cachedPrayerState;
    // Volatile because these are written on the main thread (onCreate /
    // onDestroy) but read from `fetchExecutor` worker threads in the
    // Quran-resolution path.
    private volatile byte[] prayerArtworkBytes;
    private volatile byte[] quranArtworkBytes;
    
    // Background executor for on-demand link resolution
    private final java.util.concurrent.ExecutorService fetchExecutor = java.util.concurrent.Executors.newSingleThreadExecutor();
    
    // M-3: Debounce concurrent refreshPrayerData() calls from Binder threads
    private final AtomicBoolean refreshPending = new AtomicBoolean(false);
    // F-5: Hold reference so we can remove it on destroy
    private androidx.media3.common.Player.Listener speedToggleListener;

    @Override
    public void onCreate() {
        super.onCreate();
        loadStations();
        prayerArtworkBytes = MediaArtworkUtils.loadDrawableArtworkBytes(this, PRAYER_ARTWORK_RESOURCE_ID);
        quranArtworkBytes = MediaArtworkUtils.loadDrawableArtworkBytes(this, R.drawable.ic_quran_calligraphy);
        refreshPrayerData();

        QuranDataProvider.fetchQuranData(this, reciters -> {
            this.quranReciters = Collections.unmodifiableList(new ArrayList<>(reciters));
            if (session != null && !reciters.isEmpty()) {
                // Post to main thread to ensure safe Media3 session interaction
                new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                    if (session != null) {
                        session.notifyChildrenChanged(MediaIds.ROOT_ID, 0, null);
                        session.notifyChildrenChanged(MediaIds.QURAN_CAT_ID, 0, null);
                    }
                });
            }
        });

        playbackManager = new MediaPlaybackManager(this);
        playbackManager.setStations(stations);
        playbackManager.setPrayerArtworkBytes(prayerArtworkBytes);
        playbackManager.setTtsStateCallback(new MediaPlaybackManager.TtsStateCallback() {
            @Override
            public void onTtsStarted(String title, String subtitle) {
                Log.d(TAG, "TTS started: " + title);
            }

            @Override
            public void onTtsFinished() {
                Log.d(TAG, "TTS finished");
            }

            @Override
            public void onTtsError() {
                Log.e(TAG, "TTS error");
            }
        });

        session = new MediaLibrarySession.Builder(this, playbackManager.getPlayer(), new LibraryCallback())
                .build();
                
        // Listen to media item transitions to dynamically show/hide the speed button
        // M-8: Show speed control ONLY for Quran recitations (hide for live Radio and Prayer TTS)
        // Also persist last played Quran reciter, surah, and position for Android Auto resume.
        speedToggleListener = new androidx.media3.common.Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable androidx.media3.common.MediaItem mediaItem, int reason) {
                if (session != null) {
                    boolean showSpeed = mediaItem != null
                            && mediaItem.mediaId != null
                            && mediaItem.mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX);

                    com.google.common.collect.ImmutableList<androidx.media3.session.CommandButton> layout =
                            showSpeed
                                    ? com.google.common.collect.ImmutableList.of(playbackManager.getSpeedCommandButton())
                                    : com.google.common.collect.ImmutableList.of();

                    // Update all connected controllers
                    session.setCustomLayout(layout);

                    if (showSpeed) {
                        saveLastQuranSelection(mediaItem.mediaId, 0L);
                    }
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!isPlaying && playbackManager != null) {
                    saveCurrentQuranPosition();
                }
            }
        };
        playbackManager.getPlayer().addListener(speedToggleListener);

        // Pre-resolve last played reciter in the background (Offline optimization)
        fetchExecutor.execute(() -> {
            int lastId = getSharedPreferences(MediaIds.PREFS_NAME, MODE_PRIVATE)
                    .getInt(MediaIds.PREF_LAST_RECITER_ID, -1);
            if (lastId != -1) {
                Log.d("MasjidMediaService", "Pre-resolving surahs for last played reciter: " + lastId);
                QuranDataProvider.getSurahsForReciterSync(this, lastId);
            }
        });
    }

    private void loadStations() {
        List<RadioStation> loaded = new ArrayList<>();
        try (InputStream is = getAssets().open("public/assets/data/radio-channels.json");
             BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            JSONArray arr = new JSONArray(sb.toString());
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String url = obj.getString("url");

                // Workaround: radiojar.com streams redirect HTTPS → HTTP which
                // Android's network stack blocks.  Downgrade to HTTP upfront
                // (same approach as GlobalRadio in the PWA — see global-radio.js).
                if (url.contains("radiojar.com")) {
                    url = url.replace("https://", "http://");
                }

                // Read logo image bytes from bundled Capacitor assets.
                // Android Auto runs in a separate process and cannot read
                // file:// URIs from our private directories, so we embed
                // the raw bytes directly in MediaMetadata.
                String logoPath = obj.optString("logo", "");
                byte[] logoBytes = readLogoBytes(logoPath);

                loaded.add(new RadioStation(
                        obj.getString("name"),
                        obj.getString("location"),
                        url,
                        logoPath,
                        logoBytes,
                        i
                ));
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to load stations", e);
        }
        stations = Collections.unmodifiableList(loaded);
    }

    /**
     * Reads logo image bytes from the Capacitor-synced assets.
     *
     * <p><b>Security (C-1):</b> The path is canonicalised and constrained to
     * the {@code "public/assets/"} prefix to prevent path-traversal attacks in
     * the event the JSON source is ever compromised.  The size is also capped
     * at {@link #MAX_LOGO_BYTES} to avoid heap pressure on Auto head units.
     */
    private byte[] readLogoBytes(String relativePath) {
        if (relativePath == null || relativePath.isEmpty()) return null;

        // Normalise relative path to an asset-relative path.
        // e.g. "../icons/foo.webp" → "public/assets/icons/foo.webp"
        String assetPath = relativePath
                .replace("../icons/", "public/assets/icons/")
                .replace("../", "public/assets/");

        // C-1 & M-12: Normalize path segments manually without URI.create() so
        // filenames with spaces work cleanly while blocking any path traversal.
        String[] rawSegments = assetPath.replace('\\', '/').split("/");
        List<String> cleanSegments = new ArrayList<>();
        for (String seg : rawSegments) {
            if (seg.isEmpty() || ".".equals(seg)) continue;
            if ("..".equals(seg)) {
                Log.w(TAG, "Rejected potentially unsafe logo path: " + relativePath);
                return null;
            }
            cleanSegments.add(seg);
        }
        String normalized = String.join("/", cleanSegments);
        if (!normalized.startsWith("public/assets/")) {
            Log.w(TAG, "Rejected potentially unsafe logo path: " + relativePath);
            return null;
        }
        assetPath = normalized;

        // M-4: Skip oversized logos to avoid heap pressure on Auto head units.
        // Use try-with-resources to ensure the AssetFileDescriptor is always closed.
        try (android.content.res.AssetFileDescriptor afd = getAssets().openFd(assetPath)) {
            if (afd.getLength() > MAX_LOGO_BYTES) {
                Log.w(TAG, "Logo exceeds max size, skipping: " + assetPath);
                return null;
            }
        } catch (Exception ignored) {
            // openFd not always available; fall through to normal read
        }

        try (InputStream in = getAssets().open(assetPath);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int read;
            int totalRead = 0;
            while ((read = in.read(buffer)) != -1) {
                totalRead += read;
                if (totalRead > MAX_LOGO_BYTES) {
                    Log.w(TAG, "Logo stream exceeded max size, aborting: " + assetPath);
                    return null;
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        } catch (Exception e) {
            Log.w(TAG, "Could not read logo: " + assetPath, e);
            return null;
        }
    }

    /**
     * Pre-fetch prayer data so the browse tree can show times in subtitles.
     * Debounced: only one outstanding refresh at a time.
     */
    private void refreshPrayerData() {
        if (!refreshPending.compareAndSet(false, true)) {
            return; // M-3: another refresh already in flight
        }
        PrayerDataProvider.getActiveState(this, false, state -> {
            cachedPrayerState = state;
            refreshPending.set(false);
            // M-5: Notify connected Auto controllers so placeholder subtitles update immediately
            MediaLibrarySession activeSession = session;
            if (activeSession != null) {
                new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
                    if (session != null) {
                        session.notifyChildrenChanged(MediaIds.PRAYER_CAT_ID, 0, null);
                    }
                });
            }
        });
    }

    @Nullable
    @Override
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    private void saveLastQuranSelection(String mediaId, long positionMs) {
        if (mediaId == null || !mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX)) return;
        String[] parts = mediaId.substring(MediaIds.QURAN_SURAH_PREFIX.length()).split("_");
        if (parts.length != 2) return;
        try {
            int reciterId = Integer.parseInt(parts[0]);
            int surahIndex = Integer.parseInt(parts[1]);
            if (surahIndex < 1 || surahIndex > 114) return;
            getSharedPreferences(MediaIds.PREFS_NAME, MODE_PRIVATE).edit()
                    .putInt(MediaIds.PREF_LAST_RECITER_ID, reciterId)
                    .putInt(MediaIds.PREF_LAST_SURAH_INDEX, surahIndex)
                    .putLong(MediaIds.PREF_LAST_SURAH_POS_MS, Math.max(0L, positionMs))
                    .apply();
            if (session != null) {
                session.notifyChildrenChanged(MediaIds.QURAN_CAT_ID, 0, null);
            }
        } catch (NumberFormatException ignored) {}
    }

    private void saveCurrentQuranPosition() {
        if (playbackManager == null) return;
        MediaItem current = playbackManager.getPlayer().getCurrentMediaItem();
        if (current != null && current.mediaId != null
                && current.mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX)) {
            long pos = Math.max(0L, playbackManager.getPlayer().getCurrentPosition());
            saveLastQuranSelection(current.mediaId, pos);
        }
    }

    @Override
    public void onDestroy() {
        // Persist current Quran surah & playback position before releasing player
        saveCurrentQuranPosition();

        // Remove the speed-toggle listener before releasing the player (F-5)
        if (speedToggleListener != null && playbackManager != null) {
            playbackManager.getPlayer().removeListener(speedToggleListener);
            speedToggleListener = null;
        }
        if (session != null) {
            session.release();
            session = null;
        }
        if (playbackManager != null) {
            playbackManager.release();
            playbackManager = null;
        }

        // Interrupt in-flight Quran API network requests *first* so any task
        // already running on fetchExecutor unblocks promptly.
        QuranDataProvider.shutdown();

        fetchExecutor.shutdownNow();
        try {
            // Wait briefly for running tasks to observe the interrupt and
            // exit before we null out the fields they may still be reading
            // (e.g. quranArtworkBytes inside resolveQuranSurahPlayback).
            fetchExecutor.awaitTermination(500, java.util.concurrent.TimeUnit.MILLISECONDS);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }

        // M-4: Swap volatile snapshots with immutable empty lists instead of mutating
        // collections that a terminating worker thread could still be iterating.
        stations = Collections.emptyList();
        quranReciters = Collections.emptyList();
        cachedPrayerState = null;
        prayerArtworkBytes = null;
        quranArtworkBytes = null;

        super.onDestroy();
    }

    /* ------------------------------------------------------------------ */
    /*  Library Callback                                                    */
    /* ------------------------------------------------------------------ */

    private class LibraryCallback implements MediaLibrarySession.Callback {
        // Bounded LRU map (access-order). Synchronised because reads come from
        // Binder threads while writes happen on fetchExecutor.
        private final Map<String, List<MediaItem>> searchResultsCache =
                Collections.synchronizedMap(new LinkedHashMap<String, List<MediaItem>>(16, 0.75f, true) {
                    @Override
                    protected boolean removeEldestEntry(Map.Entry<String, List<MediaItem>> eldest) {
                        return size() > MAX_SEARCH_CACHE_ENTRIES;
                    }
                });

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(
                @NonNull MediaLibrarySession session,
                @NonNull MediaSession.ControllerInfo browser,
                @Nullable LibraryParams params) {

            MediaMetadata metadata = new MediaMetadata.Builder()
                    .setTitle(getString(R.string.app_name))
                    .setIsBrowsable(true)
                    .setIsPlayable(false)
                    .build();
            MediaItem root = new MediaItem.Builder()
                    .setMediaId(MediaIds.ROOT_ID)
                    .setMediaMetadata(metadata)
                    .build();
            return Futures.immediateFuture(LibraryResult.ofItem(root, params));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(
                @NonNull MediaLibrarySession session,
                @NonNull MediaSession.ControllerInfo browser,
                @NonNull String parentId,
                int page,
                int pageSize,
                @Nullable LibraryParams params) {

            List<MediaItem> items = new ArrayList<>();

            if (parentId.startsWith(MediaIds.QURAN_RECITER_PREFIX)) {
                return Futures.submit(() -> {
                    List<MediaItem> reciterItems = new ArrayList<>();
                    try {
                        int reciterId = Integer.parseInt(parentId.substring(MediaIds.QURAN_RECITER_PREFIX.length()));
                        List<QuranSurah> surahs = QuranDataProvider.getSurahsForReciterSync(MasjidMediaService.this, reciterId);
                        byte[] art = quranArtworkBytes;
                        for (QuranSurah s : surahs) {
                            reciterItems.add(s.toBrowsableItem(art));
                        }
                    } catch (Exception ignored) {}
                    return LibraryResult.ofItemList(paginateList(reciterItems, page, pageSize), params);
                }, fetchExecutor);
            }

            switch (parentId) {
                case MediaIds.ROOT_ID:
                    // Prayer Times listed FIRST (default category)
                    items.add(createCategory(MediaIds.PRAYER_CAT_ID, getString(R.string.aa_prayer_announcements), prayerArtworkBytes));
                    items.add(createCategory(MediaIds.QURAN_CAT_ID, getString(R.string.aa_quran_recitations), quranArtworkBytes));
                    items.add(createCategory(MediaIds.RADIO_CAT_ID,  getString(R.string.aa_radio_stations), null));
                    break;

                case MediaIds.RADIO_CAT_ID:
                    for (RadioStation s : stations) {
                        items.add(s.toBrowsableItem());
                    }
                    break;

                case MediaIds.PRAYER_CAT_ID:
                    items.addAll(buildPrayerItems());
                    break;
                    
                case MediaIds.QURAN_CAT_ID:
                    MediaItem resumeItem = buildQuranResumeItem();
                    if (resumeItem != null) {
                        items.add(resumeItem);
                    }
                    for (QuranReciter r : quranReciters) {
                        items.add(r.toBrowsableItem(quranArtworkBytes));
                    }
                    break;
            }

            return Futures.immediateFuture(LibraryResult.ofItemList(paginateList(items, page, pageSize), params));
        }

        private ImmutableList<MediaItem> paginateList(List<MediaItem> items, int page, int pageSize) {
            if (items == null || items.isEmpty()) return ImmutableList.of();
            if (page < 0 || pageSize <= 0 || pageSize == Integer.MAX_VALUE) {
                return ImmutableList.copyOf(items);
            }
            long startLong = (long) page * (long) pageSize;
            if (startLong >= items.size()) return ImmutableList.of();
            int fromIndex = (int) startLong;
            int toIndex = (int) Math.min(startLong + pageSize, items.size());
            return ImmutableList.copyOf(items.subList(fromIndex, toIndex));
        }

        @NonNull
        @Override
        public MediaSession.ConnectionResult onConnect(
                @NonNull MediaSession session,
                @NonNull MediaSession.ControllerInfo controllerInfo) {

            androidx.media3.session.SessionCommand cycleSpeedCmd =
                    new androidx.media3.session.SessionCommand(MediaIds.ACTION_CYCLE_SPEED, android.os.Bundle.EMPTY);
            
            androidx.media3.session.SessionCommands sessionCommands = 
                    MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon()
                        .add(cycleSpeedCmd)
                        .build();

            androidx.media3.common.MediaItem currentItem = session.getPlayer().getCurrentMediaItem();
            boolean showSpeed = currentItem != null
                    && currentItem.mediaId != null
                    && currentItem.mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX);

            com.google.common.collect.ImmutableList<androidx.media3.session.CommandButton> initialLayout =
                    showSpeed
                            ? com.google.common.collect.ImmutableList.of(playbackManager.getSpeedCommandButton())
                            : com.google.common.collect.ImmutableList.of();

            return new MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                    .setAvailableSessionCommands(sessionCommands)
                    .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS)
                    .setCustomLayout(initialLayout)
                    .build();
        }

        @NonNull
        @Override
        public ListenableFuture<androidx.media3.session.SessionResult> onCustomCommand(
                @NonNull MediaSession mediaSession,
                @NonNull MediaSession.ControllerInfo controllerInfo,
                @NonNull androidx.media3.session.SessionCommand customCommand,
                @NonNull android.os.Bundle args) {
                
            if (MediaIds.ACTION_CYCLE_SPEED.equals(customCommand.customAction)) {
                androidx.media3.common.MediaItem currentItem = mediaSession.getPlayer().getCurrentMediaItem();
                boolean showSpeed = currentItem != null
                        && currentItem.mediaId != null
                        && currentItem.mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX);

                if (showSpeed) {
                    playbackManager.cycleSpeed();
                }

                com.google.common.collect.ImmutableList<androidx.media3.session.CommandButton> layout =
                        showSpeed
                                ? com.google.common.collect.ImmutableList.of(playbackManager.getSpeedCommandButton())
                                : com.google.common.collect.ImmutableList.of();

                // Update for the specific controller that clicked
                mediaSession.setCustomLayout(controllerInfo, layout);
                // ALSO update session-wide to ensure UI refresh on all screens (DHU/Phone)
                mediaSession.setCustomLayout(layout);
                return Futures.immediateFuture(new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_SUCCESS));
            }
            return Futures.immediateFuture(new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_ERROR_NOT_SUPPORTED));
        }

        /**
         * Called when Android Auto requests playback of media items.
         * We return resolved MediaItem objects with URIs.
         *
         * <p>For prayer: synthesizes TTS to audio files and plays as a queue.
         * Radio selection from Android Auto is handled in onSetMediaItems so
         * we can preserve the original queue order and set the start index.
         */
        @NonNull
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(
                @NonNull MediaSession session,
                @NonNull MediaSession.ControllerInfo controllerInfo,
                @NonNull List<MediaItem> mediaItems) {

            for (MediaItem item : mediaItems) {
                String mediaId = item.mediaId;
                if (mediaId == null) continue;

                // Quran resolution can hit the network on first cold deep-link;
                // run it on the fetchExecutor to avoid main-thread ANR.
                if (MediaIds.QURAN_RESUME_ID.equals(mediaId)) {
                    return Futures.submit(() -> {
                        MediaSession.MediaItemsWithStartPosition r = resolveLastQuranPlayback();
                        return r != null ? r.mediaItems : new ArrayList<MediaItem>();
                    }, fetchExecutor);
                }

                if (mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX)) {
                    final String capturedId = mediaId;
                    return Futures.submit(() -> {
                        MediaSession.MediaItemsWithStartPosition r = resolveQuranSurahPlayback(capturedId, 0L);
                        return r != null ? r.mediaItems : new ArrayList<MediaItem>();
                    }, fetchExecutor);
                }

                MediaSession.MediaItemsWithStartPosition result = dispatchPlayback(mediaId);
                if (result != null) {
                    return Futures.immediateFuture(result.mediaItems);
                }
            }
            return Futures.immediateFuture(new ArrayList<>());
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<Void>> onSearch(
                @NonNull MediaLibrarySession session,
                @NonNull MediaSession.ControllerInfo browser,
                @NonNull String query,
                @Nullable LibraryParams params) {

            final String cacheKey = normalizeSearchKey(query);

            return Futures.submit(() -> {
                List<MediaItem> results = performSearch(cacheKey);
                searchResultsCache.put(cacheKey, results);
                // Notify with the original (truncated) query — Android Auto
                // pairs notify+onGetSearchResult by exact string equality on
                // its side, so we must echo back the same value the caller
                // ultimately sees.
                session.notifySearchResultChanged(browser, query, results.size(), params);
                return LibraryResult.ofVoid();
            }, fetchExecutor);
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(
                @NonNull MediaLibrarySession session,
                @NonNull MediaSession.ControllerInfo browser,
                @NonNull String query,
                int page,
                int pageSize,
                @Nullable LibraryParams params) {

            // Use the same normalization as onSearch so case/whitespace/length
            // differences between the two callbacks don't produce a guaranteed
            // cache miss.
            List<MediaItem> results = searchResultsCache.get(normalizeSearchKey(query));
            if (results == null) {
                return Futures.immediateFuture(LibraryResult.ofItemList(ImmutableList.of(), params));
            }
            return Futures.immediateFuture(LibraryResult.ofItemList(paginateList(results, page, pageSize), params));
        }

        /**
         * Normalises a controller-supplied search query so that {@code onSearch}
         * (cache write) and {@code onGetSearchResult} (cache read) always
         * agree on the lookup key, and so that pathological input cannot
         * blow up cache memory.
         */
        private String normalizeSearchKey(String query) {
            if (query == null) return "";
            String trimmed = query.trim().toLowerCase(Locale.ROOT);
            if (trimmed.length() > MAX_SEARCH_QUERY_LENGTH) {
                trimmed = trimmed.substring(0, MAX_SEARCH_QUERY_LENGTH);
            }
            return trimmed;
        }

        private String normalizeForMatch(String input) {
            if (input == null) return "";
            return input.toLowerCase(Locale.ROOT)
                    .replace("\u00ad", "")
                    .replace("-", "")
                    .replace("'", "")
                    .replace("`", "")
                    .replace(" ", "");
        }

        private List<MediaItem> performSearch(String query) {
            String q = query.toLowerCase(Locale.ROOT).trim();
            String qNorm = normalizeForMatch(q);
            List<MediaItem> results = new ArrayList<>();
            byte[] qArt = quranArtworkBytes;

            // 1. Search Reciters
            for (QuranReciter r : quranReciters) {
                String rName = r.getName() != null ? r.getName().toLowerCase(Locale.ROOT) : "";
                String rStyle = r.getStyle() != null ? r.getStyle().toLowerCase(Locale.ROOT) : "";
                if (rName.contains(q) || rStyle.contains(q)) {
                    results.add(r.toBrowsableItem(qArt));
                }
            }

            // 2. Search Radio
            for (RadioStation s : stations) {
                String sName = s.getName() != null ? s.getName().toLowerCase(Locale.ROOT) : "";
                String sLoc = s.getLocation() != null ? s.getLocation().toLowerCase(Locale.ROOT) : "";
                if (sName.contains(q) || sLoc.contains(q)) {
                    results.add(s.toBrowsableItem());
                }
            }

            // 3. Search Surahs (English & Arabic)
            // M-13: Default to QuranDataProvider.DEFAULT_RECITER_ID (AbdulBaset Murattal)
            int lastReciterId = MasjidMediaService.this.getSharedPreferences(MediaIds.PREFS_NAME, android.content.Context.MODE_PRIVATE)
                    .getInt(MediaIds.PREF_LAST_RECITER_ID, QuranDataProvider.DEFAULT_RECITER_ID);
            // Resolve once instead of per-surah (114 iterations otherwise)
            String lastReciterEnglishName = QuranDataProvider.getReciterEnglishNameById(lastReciterId);

            for (int i = 1; i <= 114; i++) {
                String eng = QuranDataProvider.SURAH_NAMES_ENG[i].toLowerCase(Locale.ROOT);
                String engNorm = normalizeForMatch(eng);
                String arb = QuranDataProvider.SURAH_NAMES_ARB[i];
                if (eng.contains(q) || (!qNorm.isEmpty() && engNorm.contains(qNorm)) || arb.contains(q)) {
                    int ayahCount = i < QuranDataProvider.SURAH_AYAH_COUNTS.length ? QuranDataProvider.SURAH_AYAH_COUNTS[i] : 0;
                    String classification = i < QuranDataProvider.SURAH_CLASSIFICATIONS.length ? QuranDataProvider.SURAH_CLASSIFICATIONS[i] : "";

                    QuranSurah s = new QuranSurah(
                            lastReciterId,
                            lastReciterEnglishName,
                            i,
                            QuranDataProvider.SURAH_NAMES_ENG[i],
                            arb,
                            "",
                            ayahCount,
                            classification
                    );
                    results.add(s.toMediaItem(qArt));
                }
            }
            
            return results;
        }

        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(
                @NonNull MediaSession mediaSession,
                @NonNull MediaSession.ControllerInfo controllerInfo,
                @NonNull List<MediaItem> mediaItems,
                int startIndex,
                long startPositionMs) {

            for (MediaItem item : mediaItems) {
                String mediaId = item.mediaId;
                if (mediaId == null) continue;

                // Quran resolution may block on network the first time;
                // submit to fetchExecutor to keep the main thread responsive.
                if (MediaIds.QURAN_RESUME_ID.equals(mediaId)) {
                    final List<MediaItem> capturedItems = mediaItems;
                    final int capturedStartIndex = startIndex;
                    final long capturedStartPos = startPositionMs;
                    return Futures.submit(() -> {
                        MediaSession.MediaItemsWithStartPosition r = resolveLastQuranPlayback();
                        if (r != null) return r;
                        return new MediaSession.MediaItemsWithStartPosition(
                                capturedItems, capturedStartIndex, capturedStartPos);
                    }, fetchExecutor);
                }

                if (mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX)) {
                    final String capturedId = mediaId;
                    final List<MediaItem> capturedItems = mediaItems;
                    final int capturedStartIndex = startIndex;
                    final long capturedStartPos = startPositionMs;
                    return Futures.submit(() -> {
                        MediaSession.MediaItemsWithStartPosition r = resolveQuranSurahPlayback(capturedId, 0L);
                        if (r != null) return r;
                        return new MediaSession.MediaItemsWithStartPosition(
                                capturedItems, capturedStartIndex, capturedStartPos);
                    }, fetchExecutor);
                }

                MediaSession.MediaItemsWithStartPosition result = dispatchPlayback(mediaId);
                if (result != null) {
                    return Futures.immediateFuture(result);
                }
            }

            return Futures.immediateFuture(
                    new MediaSession.MediaItemsWithStartPosition(mediaItems, startIndex, startPositionMs)
            );
        }

        /* ------------------------------------------------------------------ */
        /*  Helpers                                                            */
        /* ------------------------------------------------------------------ */

        /**
         * Central dispatcher that handles both RADIO and PRAYER media IDs.
         *
         * <p>Previously this ~30-line block was duplicated verbatim inside both
         * {@link #onAddMediaItems} and {@link #onSetMediaItems}.  Extracting it
         * here keeps the two callbacks thin and ensures behaviour is always
         * consistent between the two entry points.
         *
         * @param mediaId the ID of the item the controller wants to play.
         * @return a {@link MediaSession.MediaItemsWithStartPosition} describing
         *         the resulting playlist, or {@code null} if the ID is not
         *         recognised (caller should fall through to default handling).
         */
        @Nullable
        private MediaSession.MediaItemsWithStartPosition dispatchPlayback(String mediaId) {
            // ── Radio ──────────────────────────────────────────────────────────
            int radioIdx = MediaIds.parseRadioIndex(mediaId);
            if (radioIdx >= 0 && radioIdx < stations.size()) {
                return new MediaSession.MediaItemsWithStartPosition(
                        playbackManager.buildStationPlaylist(),
                        radioIdx,
                        0
                );
            }

            // ── Prayer ─────────────────────────────────────────────────────────
            if (mediaId.equals(MediaIds.PRAYER_ANNOUNCE_ALL) || mediaId.startsWith(MediaIds.PRAYER_PREFIX)) {
                int startIdx = mediaId.equals(MediaIds.PRAYER_ANNOUNCE_ALL)
                        ? 0
                        : getPrayerStartIndex(mediaId);

                List<MediaPlaybackManager.PrayerTtsEntry> entries = buildPrayerTtsEntries();
                if (!entries.isEmpty()) {
                    playbackManager.playPrayerQueue(entries, startIdx);
                }
                // Return an empty list so the session clears the player;
                // playPrayerQueue sets the synthesized items asynchronously.
                return new MediaSession.MediaItemsWithStartPosition(
                        new ArrayList<>(), C.INDEX_UNSET, C.TIME_UNSET
                );
            }

            // Quran resolution is now done off the main thread by callers via
            // resolveQuranSurahPlayback(...). dispatchPlayback only handles
            // the synchronous (radio + prayer) cases.
            return null;
        }

        /**
         * Media3 Playback Resumption: when Android Auto reconnects or the user taps
         * Play on the car dashboard, resume the last played Quran reciter, surah,
         * and playback position automatically.
         */
        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(
                @NonNull MediaSession mediaSession,
                @NonNull MediaSession.ControllerInfo controller) {
            return Futures.submit(() -> {
                MediaSession.MediaItemsWithStartPosition resumed = resolveLastQuranPlayback();
                if (resumed != null) {
                    return resumed;
                }
                return new MediaSession.MediaItemsWithStartPosition(
                        new ArrayList<>(), C.INDEX_UNSET, C.TIME_UNSET);
            }, fetchExecutor);
        }

        @Nullable
        private MediaItem buildQuranResumeItem() {
            android.content.SharedPreferences prefs = MasjidMediaService.this.getSharedPreferences(
                    MediaIds.PREFS_NAME, MODE_PRIVATE);
            int reciterId = prefs.getInt(MediaIds.PREF_LAST_RECITER_ID, -1);
            int surahIndex = prefs.getInt(MediaIds.PREF_LAST_SURAH_INDEX, -1);
            if (reciterId <= 0 || surahIndex < 1 || surahIndex > 114) {
                return null;
            }

            String eng = QuranDataProvider.SURAH_NAMES_ENG[surahIndex];
            String arb = QuranDataProvider.SURAH_NAMES_ARB[surahIndex];
            String reciterName = QuranDataProvider.getReciterEnglishNameById(reciterId);
            String title = "\u25B6 Continue: " + eng + (arb.isEmpty() ? "" : " - " + arb);
            String subtitle = "Surah " + surahIndex + " \u2022 " + reciterName;

            return new MediaItem.Builder()
                    .setMediaId(MediaIds.QURAN_RESUME_ID)
                    .setMediaMetadata(MediaArtworkUtils.buildMetadata(
                            title,
                            subtitle,
                            false,
                            true,
                            quranArtworkBytes
                    ))
                    .build();
        }

        @Nullable
        private MediaSession.MediaItemsWithStartPosition resolveLastQuranPlayback() {
            android.content.SharedPreferences prefs = MasjidMediaService.this.getSharedPreferences(
                    MediaIds.PREFS_NAME, MODE_PRIVATE);
            int reciterId = prefs.getInt(MediaIds.PREF_LAST_RECITER_ID, -1);
            int surahIndex = prefs.getInt(MediaIds.PREF_LAST_SURAH_INDEX, -1);
            long savedPosMs = Math.max(0L, prefs.getLong(MediaIds.PREF_LAST_SURAH_POS_MS, 0L));
            if (reciterId <= 0 || surahIndex < 1 || surahIndex > 114) {
                return null;
            }
            return resolveQuranSurahPlayback(
                    MediaIds.QURAN_SURAH_PREFIX + reciterId + "_" + surahIndex,
                    savedPosMs
            );
        }

        /**
         * Resolves a Quran surah deep-link to a playable playlist.
         *
         * <p>This MUST be invoked on {@link #fetchExecutor} (or any background
         * thread) because {@link QuranDataProvider#getSurahsForReciterSync} may
         * perform a network request the first time the reciter's surah list is
         * needed. Calling it on the main thread risks an ANR.
         */
        @Nullable
        private MediaSession.MediaItemsWithStartPosition resolveQuranSurahPlayback(String mediaId, long startPositionMs) {
            if (mediaId == null || !mediaId.startsWith(MediaIds.QURAN_SURAH_PREFIX)) return null;

            String[] parts = mediaId.substring(MediaIds.QURAN_SURAH_PREFIX.length()).split("_");
            if (parts.length != 2) return null;

            try {
                int reciterId = Integer.parseInt(parts[0]);
                int surahIndex = Integer.parseInt(parts[1]);

                List<QuranSurah> surahs = QuranDataProvider.getSurahsForReciterSync(MasjidMediaService.this, reciterId);
                if (surahs.isEmpty()) return null;

                MasjidMediaService.this.getSharedPreferences(MediaIds.PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putInt(MediaIds.PREF_LAST_RECITER_ID, reciterId)
                        .putInt(MediaIds.PREF_LAST_SURAH_INDEX, surahIndex)
                        .putLong(MediaIds.PREF_LAST_SURAH_POS_MS, Math.max(0L, startPositionMs))
                        .apply();

                int startIndex = 0;
                for (int i = 0; i < surahs.size(); i++) {
                    if (surahs.get(i).getIndex() == surahIndex) {
                        startIndex = i;
                        break;
                    }
                }

                // Note: we no longer eagerly call session.setCustomLayout(...) here.
                // The speedToggleListener registered in onCreate observes
                // onMediaItemTransition on the player's main looper and will
                // update the layout automatically when the new playlist starts.

                return new MediaSession.MediaItemsWithStartPosition(
                        playbackManager.buildQuranPlaylist(surahs, quranArtworkBytes),
                        startIndex,
                        Math.max(0L, startPositionMs)
                );
            } catch (Exception ignored) {
                return null;
            }
        }

        private MediaItem createCategory(String id, String title, byte[] artworkBytes) {
            return new MediaItem.Builder()
                    .setMediaId(id)
                    .setMediaMetadata(MediaArtworkUtils.buildMetadata(
                            title,
                            null,
                            true,
                            false,
                            artworkBytes
                    ))
                    .build();
        }

        /**
         * Build the prayer time entries with real times as subtitles.
         * Shows: Announce All, Fajr, Sunrise, Zuhr, Asr, Maghrib, Isha
         */
        private List<MediaItem> buildPrayerItems() {
            List<MediaItem> items = new ArrayList<>();

            // "Announce All" entry at the top
            items.add(new MediaItem.Builder()
                    .setMediaId(MediaIds.PRAYER_ANNOUNCE_ALL)
                    .setMediaMetadata(MediaArtworkUtils.buildMetadata(
                            getString(R.string.aa_announce_all),
                            "Plays all prayer times with prev/next",
                            false,
                            true,
                            prayerArtworkBytes
                    ))
                    .build());

            // Individual prayer entries with real times
            ActiveWidgetState state = cachedPrayerState;
            if (state != null && state.schedule != null) {
                PrayerTimeData s = state.schedule;

                items.add(buildPrayerEntry(MediaIds.PRAYER_FAJR,    "\uD83C\uDF19 Fajr",    s.fajr,    s.fajrIqamah,    false));
                items.add(buildSunriseEntry(MediaIds.PRAYER_SUNRISE, "☀\uFE0F Sunrise",      s.sunrise));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ZUHR,    "\uD83D\uDD4C Zuhr",    s.zuhr,    s.zuhrIqamah,    false));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ASR,     "⛅ Asr",               s.asr,     s.asrIqamah,     false));
                items.add(buildPrayerEntry(MediaIds.PRAYER_MAGHRIB, "\uD83C\uDF05 Maghrib", s.maghrib, s.maghribIqamah, false));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ISHA,    "\uD83C\uDF03 Isha",    s.isha,    s.ishaIqamah,    false));
            } else {
                items.add(buildPrayerEntry(MediaIds.PRAYER_FAJR,    "\uD83C\uDF19 Fajr",    null, null, true));
                items.add(buildSunriseEntry(MediaIds.PRAYER_SUNRISE, "☀\uFE0F Sunrise",      null));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ZUHR,    "\uD83D\uDD4C Zuhr",    null, null, true));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ASR,     "⛅ Asr",               null, null, true));
                items.add(buildPrayerEntry(MediaIds.PRAYER_MAGHRIB, "\uD83C\uDF05 Maghrib", null, null, true));
                items.add(buildPrayerEntry(MediaIds.PRAYER_ISHA,    "\uD83C\uDF03 Isha",    null, null, true));

                refreshPrayerData();
            }

            return items;
        }

        /**
         * Build TTS entries for the prayer queue.
         * Each entry becomes a separate audio track in the ExoPlayer playlist.
         */
        private List<MediaPlaybackManager.PrayerTtsEntry> buildPrayerTtsEntries() {
            List<MediaPlaybackManager.PrayerTtsEntry> entries = new ArrayList<>();

            ActiveWidgetState state = cachedPrayerState;
            if (state == null || state.schedule == null) {
                // M-3: Update prayer data once the artwork is ready
                refreshPrayerData();
                return entries;
            }

            PrayerTimeData s = state.schedule;
            String introTtsText = buildPrayerIntroSpeechText(state);
            String introSubtitle = buildPrayerIntroSubtitle(state);

            // Intro/greeting as its own track
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    "TTS_INTRO",
                    "\uD83D\uDD4C Prayer Times",
                    introSubtitle,
                    introTtsText
            ));

            // Fajr
            String fajrText = String.format(getString(R.string.aa_tts_prayer_with_iqamah),
                    "Fajr", playbackManager.formatTimeForSpeech(s.fajr),
                    playbackManager.formatTimeForSpeech(s.fajrIqamah));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_FAJR, "\uD83C\uDF19 Fajr",
                    String.format(getString(R.string.aa_prayer_subtitle_format), s.fajr, s.fajrIqamah),
                    fajrText));

            // Sunrise
            String sunriseText = String.format(getString(R.string.aa_tts_sunrise),
                    playbackManager.formatTimeForSpeech(s.sunrise));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_SUNRISE, "☀\uFE0F Sunrise",
                    String.format(getString(R.string.aa_sunrise_subtitle_format), s.sunrise),
                    sunriseText));

            // Zuhr
            String zuhrText = String.format(getString(R.string.aa_tts_prayer_with_iqamah),
                    "Zuhr", playbackManager.formatTimeForSpeech(s.zuhr),
                    playbackManager.formatTimeForSpeech(s.zuhrIqamah));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_ZUHR, "\uD83D\uDD4C Zuhr",
                    String.format(getString(R.string.aa_prayer_subtitle_format), s.zuhr, s.zuhrIqamah),
                    zuhrText));

            // Asr
            String asrText = String.format(getString(R.string.aa_tts_prayer_with_iqamah),
                    "Asr", playbackManager.formatTimeForSpeech(s.asr),
                    playbackManager.formatTimeForSpeech(s.asrIqamah));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_ASR, "⛅ Asr",
                    String.format(getString(R.string.aa_prayer_subtitle_format), s.asr, s.asrIqamah),
                    asrText));

            // Maghrib
            String maghribText = String.format(getString(R.string.aa_tts_prayer_with_iqamah),
                    "Maghrib", playbackManager.formatTimeForSpeech(s.maghrib),
                    playbackManager.formatTimeForSpeech(s.maghribIqamah));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_MAGHRIB, "\uD83C\uDF05 Maghrib",
                    String.format(getString(R.string.aa_prayer_subtitle_format), s.maghrib, s.maghribIqamah),
                    maghribText));

            // Isha
            String ishaText = String.format(getString(R.string.aa_tts_prayer_with_iqamah),
                    "Isha", playbackManager.formatTimeForSpeech(s.isha),
                    playbackManager.formatTimeForSpeech(s.ishaIqamah));
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    MediaIds.PRAYER_ISHA, "\uD83C\uDF03 Isha",
                    String.format(getString(R.string.aa_prayer_subtitle_format), s.isha, s.ishaIqamah),
                    ishaText));

            // Outro
            entries.add(new MediaPlaybackManager.PrayerTtsEntry(
                    "TTS_OUTRO",
                    "\uD83D\uDE4F Closing",
                    getString(R.string.aa_tts_outro),
                    getString(R.string.aa_tts_outro)
            ));

            return entries;
        }

        private String buildPrayerIntroSpeechText(ActiveWidgetState state) {
            String introTemplate = getString(R.string.aa_tts_intro);
            String introText = introTemplate.contains("%1$s")
                    ? String.format(Locale.US, introTemplate, PrayerDataProvider.getMasjidName(MasjidMediaService.this))
                    : introTemplate;
            StringBuilder text = new StringBuilder(introText);

            String nextPrayerName = state.nextPrayerName;
            String nextPrayerTime = state.nextPrayerTimeStr;
            if (nextPrayerName != null && !nextPrayerName.isEmpty()
                    && nextPrayerTime != null && !nextPrayerTime.isEmpty() && !"-".equals(nextPrayerTime)) {
                text.append(" ").append(String.format(
                        Locale.US,
                        getString(R.string.aa_tts_intro_next_prayer),
                        nextPrayerName,
                        playbackManager.formatTimeForSpeech(nextPrayerTime)
                ));
            }

            String hijriDate = getHijriDateLabel(state.hijriOffsetDays);
            if (!hijriDate.isEmpty()) {
                text.append(" ").append(String.format(
                        Locale.US,
                        getString(R.string.aa_tts_intro_hijri_date),
                        hijriDate
                ));
            }

            return text.toString();
        }

        private String buildPrayerIntroSubtitle(ActiveWidgetState state) {
            String nextPrayerName = state.nextPrayerName != null ? state.nextPrayerName : "-";
            String nextPrayerTime = state.nextPrayerTimeStr != null ? state.nextPrayerTimeStr : "-";
            String hijriDate = getHijriDateLabel(state.hijriOffsetDays);
            if (hijriDate.isEmpty()) {
                hijriDate = "-";
            }

            return String.format(
                    Locale.US,
                    getString(R.string.aa_tts_intro_subtitle_format),
                    nextPrayerName,
                    nextPrayerTime,
                    hijriDate
            );
        }

        private String getHijriDateLabel(int explicitOffsetDays) {
            return PrayerDataProvider.getHijriDateLabel(explicitOffsetDays);
        }

        /**
         * Maps a prayer media ID to its index in the TTS queue.
         * Index 0 = Intro, 1 = Fajr, 2 = Sunrise, ... 7 = Outro
         */
        private int getPrayerStartIndex(String mediaId) {
            switch (mediaId) {
                case MediaIds.PRAYER_FAJR:    return 1;
                case MediaIds.PRAYER_SUNRISE: return 2;
                case MediaIds.PRAYER_ZUHR:    return 3;
                case MediaIds.PRAYER_ASR:     return 4;
                case MediaIds.PRAYER_MAGHRIB: return 5;
                case MediaIds.PRAYER_ISHA:    return 6;
                default:                      return 0;
            }
        }

        private MediaItem buildPrayerEntry(String mediaId, String title,
                                           String beginTime, String iqamahTime,
                                           boolean noData) {
            String subtitle;
            if (noData || beginTime == null || beginTime.equals("-")) {
                subtitle = "Tap to hear prayer time";
            } else {
                subtitle = String.format(getString(R.string.aa_prayer_subtitle_format),
                        beginTime, iqamahTime != null ? iqamahTime : beginTime);
            }

            return new MediaItem.Builder()
                    .setMediaId(mediaId)
                    .setMediaMetadata(MediaArtworkUtils.buildMetadata(
                            title,
                            subtitle,
                            false,
                            true,
                            prayerArtworkBytes
                    ))
                    .build();
        }

        private MediaItem buildSunriseEntry(String mediaId, String title, String sunriseTime) {
            String subtitle;
            if (sunriseTime == null || sunriseTime.equals("-")) {
                subtitle = "Tap to hear sunrise time";
            } else {
                subtitle = String.format(getString(R.string.aa_sunrise_subtitle_format), sunriseTime);
            }

            return new MediaItem.Builder()
                    .setMediaId(mediaId)
                    .setMediaMetadata(MediaArtworkUtils.buildMetadata(
                            title,
                            subtitle,
                            false,
                            true,
                            prayerArtworkBytes
                    ))
                    .build();
        }
    }
}
