package org.masjid.app.widget;

public class ActiveWidgetState {
    public PrayerTimeData schedule; // Merged active schedule to show on screen
    public String currentPrayerName;
    public String nextPrayerName;
    public String nextPrayerTimeStr;
    // W-1: volatile ensures the 64-bit long is written/read atomically on 32-bit ARM
    // (where non-volatile long assignments are not guaranteed to be atomic).
    // This field is written on PrayerDataProvider's EXECUTOR thread and read on
    // the main thread inside scheduleNextUpdate().
    public volatile long nextPrayerTimeMs;
    public int hijriOffsetDays;
    public boolean isTomorrow;

    public ActiveWidgetState() {
        schedule = new PrayerTimeData();
        hijriOffsetDays = 0;
        isTomorrow = false;
    }
}
