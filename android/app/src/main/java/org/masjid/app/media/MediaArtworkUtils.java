package org.masjid.app.media;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;

import androidx.annotation.Nullable;
import androidx.core.content.res.ResourcesCompat;
import androidx.media3.common.MediaMetadata;

import java.io.ByteArrayOutputStream;

final class MediaArtworkUtils {
    private static final int DEFAULT_ARTWORK_SIZE_PX = 256;

    private MediaArtworkUtils() {
    }

    /**
     * Renders a vector/mipmap drawable into a PNG byte array.
     *
     * <p><b>Memory (M-5):</b> The intermediate {@link Bitmap} is recycled in a
     * {@code finally} block immediately after compression so that its native
     * backing memory is released promptly rather than waiting for the next GC
     * cycle — important on memory-constrained Auto head units.
     */
    @Nullable
    static byte[] loadDrawableArtworkBytes(Context context, int resourceId) {
        Drawable drawable = ResourcesCompat.getDrawable(
                context.getResources(),
                resourceId,
                context.getTheme()
        );
        if (drawable == null) {
            return null;
        }

        int width = drawable.getIntrinsicWidth();
        int height = drawable.getIntrinsicHeight();

        if (width <= 0 || height <= 0) {
            width = DEFAULT_ARTWORK_SIZE_PX;
            height = DEFAULT_ARTWORK_SIZE_PX;
        } else {
            // Cap to DEFAULT_ARTWORK_SIZE_PX to save memory (M-6)
            if (width > DEFAULT_ARTWORK_SIZE_PX || height > DEFAULT_ARTWORK_SIZE_PX) {
                float ratio = (float) width / height;
                if (width > height) {
                    width = DEFAULT_ARTWORK_SIZE_PX;
                    height = (int) (DEFAULT_ARTWORK_SIZE_PX / ratio);
                } else {
                    height = DEFAULT_ARTWORK_SIZE_PX;
                    width = (int) (DEFAULT_ARTWORK_SIZE_PX * ratio);
                }
            }
        }

        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
            drawable.draw(canvas);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
            return out.toByteArray();
        } finally {
            // Release native memory immediately; the encoded bytes live in `out`.
            bitmap.recycle();
        }
    }

    static MediaMetadata buildMetadata(
            String title,
            @Nullable String subtitle,
            boolean isBrowsable,
            boolean isPlayable,
            @Nullable byte[] artworkBytes
    ) {
        MediaMetadata.Builder builder = new MediaMetadata.Builder()
                .setTitle(title)
                .setIsBrowsable(isBrowsable)
                .setIsPlayable(isPlayable);

        if (subtitle != null && !subtitle.isEmpty()) {
            builder.setSubtitle(subtitle);
            // Android Auto's Now Playing template commonly renders the second line
            // from artist metadata; mirror subtitle here so Quran/Prayer matches Radio.
            builder.setArtist(subtitle);
        }

        if (artworkBytes != null && artworkBytes.length > 0) {
            builder.setArtworkData(artworkBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        }

        return builder.build();
    }
}
