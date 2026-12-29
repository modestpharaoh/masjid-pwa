package org.masjid.app.media;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;

/**
 * Immutable value object representing a radio station loaded from
 * {@code radio-channels.json}.
 *
 * <p>All fields are {@code private final}.  {@code logoBytes} is defensively
 * copied on construction so that the caller cannot mutate the in-memory
 * artwork after the object is created.
 */
public final class RadioStation {

    private final String name;
    private final String location;
    private final String url;
    private final String logo;       // relative asset path (kept for reference)
    private final byte[] logoBytes;  // defensive copy — raw image bytes for metadata
    private final int index;

    public RadioStation(String name, String location, String url, String logo,
                        byte[] logoBytes, int index) {
        this.name     = name;
        this.location = location;
        this.url      = url;
        this.logo     = logo;
        // Defensive copy: prevents callers from mutating artwork after construction.
        this.logoBytes = (logoBytes != null) ? logoBytes.clone() : null;
        this.index    = index;
    }

    public String getName()     { return name; }
    public String getLocation() { return location; }
    public String getUrl()      { return url; }
    public String getLogo()     { return logo; }
    public int    getIndex()    { return index; }

    /**
     * Creates a fully resolved {@link MediaItem} with a URI set, suitable for
     * ExoPlayer playback.  Artwork is embedded as byte data so Android Auto
     * can display it (file:// URIs from private cache are not readable by the
     * Auto process).
     */
    public MediaItem toMediaItem() {
        return new MediaItem.Builder()
                .setMediaId(MediaIds.RADIO_PREFIX + index)
                .setUri(url)
                .setMediaMetadata(buildStationMetadata())
                .build();
    }

    /**
     * Creates a browsable {@link MediaItem} (no URI) for the media-tree
     * listing.  Artwork is embedded as byte data for Android Auto visibility.
     */
    public MediaItem toBrowsableItem() {
        return new MediaItem.Builder()
                .setMediaId(MediaIds.RADIO_PREFIX + index)
                .setMediaMetadata(buildStationMetadata())
                .build();
    }

    /**
     * Shared {@link MediaMetadata} builder used by both {@link #toMediaItem()}
     * and {@link #toBrowsableItem()}.  Eliminates the duplicate builder block
     * that previously existed in each method.
     */
    private MediaMetadata buildStationMetadata() {
        MediaMetadata.Builder builder = new MediaMetadata.Builder()
                .setTitle(name)
                .setArtist(location)
                .setSubtitle(location)
                .setIsBrowsable(false)
                .setIsPlayable(true);

        if (logoBytes != null && logoBytes.length > 0) {
            builder.setArtworkData(logoBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        }

        return builder.build();
    }
}
