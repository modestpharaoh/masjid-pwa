package org.masjid.app.media;

/**
 * Central repository for all media-layer identifier constants and ID-parsing
 * helpers.  Keeping every magic string in one place prevents silent divergence
 * when the browse tree is expanded or reorganised.
 */
final class MediaIds {

    // ── Browse tree ──────────────────────────────────────────────────────────

    static final String ROOT_ID       = "MASJID_ROOT";
    static final String RADIO_CAT_ID  = "RADIO_CHANNELS";
    static final String PRAYER_CAT_ID = "PRAYER_TIMES";
    static final String QURAN_CAT_ID  = "QURAN_RECITERS";

    // ── Media Item Prefixes ──────────────────────────────────────────────────

    /** All radio station media-IDs are of the form {@code "RADIO_<index>"}. */
    static final String RADIO_PREFIX = "RADIO_";
    /** All Quran reciter folder media-IDs are of the form {@code "RECITER_<id>"}. */
    static final String QURAN_RECITER_PREFIX = "RECITER_";
    /** All Quran surah playback media-IDs are of the form {@code "SURAH_<reciterId>_<index>"}. */
    static final String QURAN_SURAH_PREFIX = "SURAH_";
    /** Playable shortcut at the top of Quran tab to resume the last reciter & surah. */
    static final String QURAN_RESUME_ID = "QURAN_RESUME";

    // ── Custom Actions ─────────────────────────────────────────────────────

    static final String ACTION_CYCLE_SPEED = "ACTION_CYCLE_SPEED";


    // ── Prayer item IDs ──────────────────────────────────────────────────────

    /** All prayer media-IDs start with this prefix. */
    static final String PRAYER_PREFIX = "PRAYER_";
    static final String PRAYER_ANNOUNCE_ALL = "PRAYER_ANNOUNCE_ALL";
    static final String PRAYER_FAJR         = "PRAYER_FAJR";
    static final String PRAYER_SUNRISE      = "PRAYER_SUNRISE";
    static final String PRAYER_ZUHR         = "PRAYER_ZUHR";
    static final String PRAYER_ASR          = "PRAYER_ASR";
    static final String PRAYER_MAGHRIB      = "PRAYER_MAGHRIB";
    static final String PRAYER_ISHA         = "PRAYER_ISHA";

    // ── TTS cache directory ──────────────────────────────────────────────────

    /** Sub-directory name inside {@code getCacheDir()} used for TTS WAV files. */
    static final String TTS_DIR_NAME = "tts_audio";

    // ── Persistence Keys ─────────────────────────────────────────────────────

    static final String PREFS_NAME = "QuranMediaPrefs";
    static final String PREF_LAST_RECITER_ID = "LAST_RECITER_ID";
    static final String PREF_LAST_SURAH_INDEX = "LAST_SURAH_INDEX";
    static final String PREF_LAST_SURAH_POS_MS = "LAST_SURAH_POS_MS";
    static final String PREF_API_JSON = "cached_api_json";
    static final String PREF_API_TIMESTAMP = "cached_api_timestamp";

    // ── Helpers ──────────────────────────────────────────────────────────────

    /**
     * Extracts the station index encoded in a {@code "RADIO_N"} media-ID.
     *
     * @return the non-negative parsed index, or {@code -1} if {@code mediaId}
     *         is {@code null}, does not start with {@link #RADIO_PREFIX}, or
     *         does not contain a valid integer suffix.
     */
    static int parseRadioIndex(String mediaId) {
        if (mediaId == null || !mediaId.startsWith(RADIO_PREFIX)) return -1;
        try {
            int idx = Integer.parseInt(mediaId.substring(RADIO_PREFIX.length()));
            return idx >= 0 ? idx : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private MediaIds() {
        // utility class — no instances
    }
}
