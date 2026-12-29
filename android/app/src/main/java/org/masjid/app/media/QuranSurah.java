package org.masjid.app.media;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;

/**
 * Represents a Surah playable item in the Quran media browser tree.
 */
public class QuranSurah {
    private final int reciterId;
    private final String reciterEnglishName;
    private final int index;
    private final String nameEng;
    private final String nameArb;
    private final String url;
    private final int ayahCount;
    private final String classification;
    public QuranSurah(int reciterId, String reciterEnglishName, int index, String nameEng, String nameArb, String url, int ayahCount, String classification) {
        this.reciterId = reciterId;
        this.reciterEnglishName = reciterEnglishName;
        this.index = index;
        this.nameEng = nameEng;
        this.nameArb = nameArb;
        this.url = url;
        this.ayahCount = ayahCount;
        this.classification = classification;
    }

    public int getReciterId() { return reciterId; }
    public int getIndex() { return index; }
    public String getNameEng() { return nameEng; }
    public String getNameArb() { return nameArb; }
    public String getUrl() { return url; }

    public String getDisplayName() {
        return nameEng + " - " + nameArb;
    }

    public String getDisplaySubtitle() {
        StringBuilder sb = new StringBuilder();
        sb.append("Surah ").append(index);
        
        if (classification != null && !classification.isEmpty()) {
            sb.append(" • ").append(classification);
        }
        
        if (ayahCount > 0) {
            sb.append(" • ").append(ayahCount).append(" Ayat");
        }

        if (reciterEnglishName != null && !reciterEnglishName.isEmpty()) {
            sb.append(" • ").append(reciterEnglishName);
        }
        
        return sb.toString();
    }

    public MediaItem toMediaItem(byte[] artworkBytes) {
        MediaMetadata metadata = MediaArtworkUtils.buildMetadata(
                getDisplayName(),
                getDisplaySubtitle(),
                false,
                true,
                artworkBytes
        );

        return new MediaItem.Builder()
                .setMediaId(MediaIds.QURAN_SURAH_PREFIX + reciterId + "_" + index)
                .setUri(url)
                .setMediaMetadata(metadata)
                .build();
    }

    public MediaItem toBrowsableItem(byte[] artworkBytes) {
        MediaMetadata metadata = MediaArtworkUtils.buildMetadata(
                getDisplayName(),
                getDisplaySubtitle(),
                false,
                true,
                artworkBytes
        );

        return new MediaItem.Builder()
                .setMediaId(MediaIds.QURAN_SURAH_PREFIX + reciterId + "_" + index)
                .setMediaMetadata(metadata)
                .build();
    }
}
