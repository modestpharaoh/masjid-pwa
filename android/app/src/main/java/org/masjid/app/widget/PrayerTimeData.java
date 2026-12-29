package org.masjid.app.widget;

/**
 * Holds prayer begin times for a single day in HH:MM format.
 * ishaIqamah is stored separately because the widget rollover
 * logic needs it (switch to tomorrow after Isha Iqamah) but
 * we never display Iqamah times on the widgets.
 */
public class PrayerTimeData {
    public String dateStr;
    public String fajr;
    public String fajrIqamah;
    public String sunrise;
    public String zuhr;
    public String zuhrIqamah;
    public String asr;
    public String asrIqamah;
    public String maghrib;
    public String maghribIqamah;
    public String isha;        // Isha Begin time (displayed)
    public String ishaIqamah;  // Isha Iqamah time

    public boolean isFriday;
    public boolean isFallback;

    public PrayerTimeData() {}
}
