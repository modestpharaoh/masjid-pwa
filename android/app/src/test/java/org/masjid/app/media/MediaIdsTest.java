package org.masjid.app.media;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/**
 * JVM unit tests for white-label media identifiers and ID parsing helpers.
 */
public class MediaIdsTest {

    @Test
    public void constants_areWhiteLabelNeutral() {
        assertEquals("MASJID_ROOT", MediaIds.ROOT_ID);
        assertEquals("RADIO_CHANNELS", MediaIds.RADIO_CAT_ID);
        assertEquals("PRAYER_TIMES", MediaIds.PRAYER_CAT_ID);
        assertEquals("QURAN_RECITERS", MediaIds.QURAN_CAT_ID);
        assertEquals("QURAN_RESUME", MediaIds.QURAN_RESUME_ID);
    }

    @Test
    public void parseRadioIndex_validIds() {
        assertEquals(0, MediaIds.parseRadioIndex("RADIO_0"));
        assertEquals(4, MediaIds.parseRadioIndex("RADIO_4"));
        assertEquals(12, MediaIds.parseRadioIndex("RADIO_12"));
    }

    @Test
    public void parseRadioIndex_invalidIdsReturnMinusOne() {
        assertEquals(-1, MediaIds.parseRadioIndex(null));
        assertEquals(-1, MediaIds.parseRadioIndex(""));
        assertEquals(-1, MediaIds.parseRadioIndex("RADIO_"));
        assertEquals(-1, MediaIds.parseRadioIndex("RADIO_-1"));
        assertEquals(-1, MediaIds.parseRadioIndex("RADIO_abc"));
        assertEquals(-1, MediaIds.parseRadioIndex("SURAH_1_1"));
    }
}
