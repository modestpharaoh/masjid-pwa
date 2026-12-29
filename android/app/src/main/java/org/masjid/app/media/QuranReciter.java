package org.masjid.app.media;

import java.util.List;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;

/**
 * Represents a Quran reciter and their list of 114 Surahs.
 */
public class QuranReciter {
    private final int id;
    private final String name;
    private final String style;
    private final String serverUrl;
    private final List<QuranSurah> surahs;

    public QuranReciter(int id, String name, String style, String serverUrl, List<QuranSurah> surahs) {
        this.id = id;
        this.name = name;
        this.style = style;
        this.serverUrl = serverUrl;
        this.surahs = surahs;
    }

    public int getId() { return id; }
    public String getName() { return name; }
    public String getStyle() { return style; }
    public String getServerUrl() { return serverUrl; }
    public List<QuranSurah> getSurahs() { return surahs; }

    public String getDisplayName() {
        if (style != null && !style.isEmpty() && !style.equals("null")) {
            return name + " (" + style + ")";
        }
        return name;
    }

    public MediaItem toBrowsableItem(byte[] artworkBytes) {
        MediaMetadata metadata = MediaArtworkUtils.buildMetadata(
                getDisplayName(),
                "114 Surahs",
                true,
                false,
                artworkBytes
        );

        return new MediaItem.Builder()
                .setMediaId(MediaIds.QURAN_RECITER_PREFIX + id)
                .setMediaMetadata(metadata)
                .build();
    }
}
