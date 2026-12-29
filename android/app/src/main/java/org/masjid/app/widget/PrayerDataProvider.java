package org.masjid.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Calendar;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.icu.util.IslamicCalendar;

public class PrayerDataProvider {

    private static final String PREFS_NAME = "MasjidWidgetPrefs";
    private static final String PREF_IQAMAH_CACHE_JSON = "masjid_iqamah_settings_cache";
    private static final String PREF_IQAMAH_CACHE_TIME = "masjid_iqamah_settings_cache_time";
    private static final long CACHE_DURATION_MS = 5 * 60 * 60 * 1000L; // 5 hours
    private static final int MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB


    private static final String TAG = "PrayerDataProvider";
    private static volatile boolean isFetching = false;
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "PrayerWidgetData");
        // W-2: Use NORM_PRIORITY so BroadcastReceiver goAsync() updates complete promptly
        thread.setPriority(Thread.NORM_PRIORITY);
        return thread;
    });

    private static volatile String fallbackScheduleJson;
    private static volatile JSONObject cachedAppConfig;
    private static volatile boolean appConfigLoaded = false;

    public interface DataCallback {
        void onResult(ActiveWidgetState state);
    }

    public static void getActiveState(Context context, boolean skipNetwork, DataCallback callback) {
        final Context appContext = context.getApplicationContext();
        EXECUTOR.execute(() -> {
            ActiveWidgetState state = fetchAndCompute(appContext, skipNetwork);
            if (callback != null) callback.onResult(state);
        });
    }

    public static ActiveWidgetState fetchAndComputeSync(Context context) {
        return fetchAndCompute(context, false);
    }

    private static ActiveWidgetState fetchAndCompute(Context context, boolean skipNetwork) {
        Calendar now = Calendar.getInstance();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        String cacheJson = prefs.getString(PREF_IQAMAH_CACHE_JSON, null);
        String iqamahJsonStr;
        long lastFetch = prefs.getLong(PREF_IQAMAH_CACHE_TIME, 0);
        boolean isStale = (System.currentTimeMillis() - lastFetch > CACHE_DURATION_MS);

        if (cacheJson != null) {
            // Cache wins even if stale
            iqamahJsonStr = cacheJson;
        } else {
            // No cache, try bundled asset
            try {
                iqamahJsonStr = getAssetJson(context, "public/assets/data/iqamah-settings.json");
            } catch (Exception e) {
                Log.w(TAG, "Failed to load bundled iqamah settings", e);
                iqamahJsonStr = null;
            }
        }

        if (!skipNetwork && (iqamahJsonStr == null || isStale)) {
            if (iqamahJsonStr != null) {
                // Return what we have (stale cache or asset), fetch in background
                triggerBackgroundFetch(context);
            } else {
                // Nothing found, fetch synchronously
                try {
                    String dynamicUrl = resolveIqamahUrl(context);
                    if (dynamicUrl != null) {
                        String fresh = fetchUrl(dynamicUrl);
                        if (fresh != null) {
                            iqamahJsonStr = fresh;
                            prefs.edit()
                                 .putString(PREF_IQAMAH_CACHE_JSON, fresh)
                                 .putLong(PREF_IQAMAH_CACHE_TIME, System.currentTimeMillis())
                                 .apply();
                        }
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Initial sync fetch failed", e);
                }
            }
        }

        if (iqamahJsonStr == null) {
            iqamahJsonStr = "[]";
        }

        Calendar tmrCal = (Calendar) now.clone();
        tmrCal.add(Calendar.DAY_OF_YEAR, 1);

        JSONObject todaySettings = getActiveSettings(iqamahJsonStr, now);
        JSONObject tmrSettings = getActiveSettings(iqamahJsonStr, tmrCal);

        PrayerTimeData todayData = getLocalData(context, now, todaySettings);
        PrayerTimeData tomorrowData = getLocalData(context, tmrCal, tmrSettings);

        ActiveWidgetState state = computeActiveState(todayData, tomorrowData, now);
        state.hijriOffsetDays = clampHijriOffset(todaySettings.optInt("hijriOffset", 0));
        return state;
    }

    private static PrayerTimeData getLocalData(Context context, Calendar cal, JSONObject settings) {
        PrayerTimeData d = new PrayerTimeData();
        d.isFallback = true;
        try {
            JSONObject root = new JSONObject(getFallbackScheduleJson(context));
            int year = cal.get(Calendar.YEAR);
            boolean isLeap = ((year % 4 == 0) && (year % 100 != 0)) || (year % 400 == 0);
            JSONObject sched = root.getJSONObject(isLeap ? "leap" : "standard");

            String month = String.valueOf(cal.get(Calendar.MONTH) + 1);
            String day   = String.valueOf(cal.get(Calendar.DAY_OF_MONTH));
            JSONArray dayArr = sched.getJSONObject(month).getJSONArray(day);

            int dstOffset = isDST(context, cal) ? 1 : 0;
            int maghribOffset = getMaghribToIshaOffset(context);

            String fBase = arrToHHMM(dayArr.getJSONArray(0), dstOffset);
            String zBase = arrToHHMM(dayArr.getJSONArray(2), dstOffset);
            String aBase = arrToHHMM(dayArr.getJSONArray(3), dstOffset);
            String mBase = arrToHHMM(dayArr.getJSONArray(4), dstOffset);
            String iBase = arrToHHMM(dayArr.getJSONArray(5), dstOffset);

            d.fajr          = fBase;
            d.fajrIqamah    = applyIqamahRule(fBase, settings.optJSONObject("fajr"), null, maghribOffset);
            d.sunrise       = arrToHHMM(dayArr.getJSONArray(1), dstOffset);
            d.zuhr          = zBase;
            d.zuhrIqamah    = applyIqamahRule(zBase, settings.optJSONObject("zuhr"), null, maghribOffset);
            d.asr           = aBase;
            d.asrIqamah     = applyIqamahRule(aBase, settings.optJSONObject("asr"), null, maghribOffset);
            d.maghrib       = mBase;
            d.maghribIqamah = applyIqamahRule(mBase, settings.optJSONObject("maghrib"), null, maghribOffset);
            d.isha          = iBase;
            d.ishaIqamah    = applyIqamahRule(iBase, settings.optJSONObject("isha"), d.maghribIqamah, maghribOffset);

            // W-11: Use Friday Jumuah time when available in iqamah-settings.json
            d.isFriday = (cal.get(Calendar.DAY_OF_WEEK) == Calendar.FRIDAY);
            if (d.isFriday) {
                JSONArray jumuahArr = settings.optJSONArray("jumuah");
                if (jumuahArr != null && jumuahArr.length() > 0) {
                    JSONObject firstJumuah = jumuahArr.optJSONObject(0);
                    String jumuahTime = firstJumuah != null ? firstJumuah.optString("time", "").trim() : "";
                    if (jumuahTime.contains(":")) {
                        d.zuhrIqamah = jumuahTime;
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Local data parsing failed", e);
        }
        return d;
    }

    private static String applyIqamahRule(String base, JSONObject rule, String maghribIqamah, int defaultMaghribOffset) {
        if (rule == null) return base;
        String type = rule.optString("type");
        if ("fixed".equals(type)) {
            String val = rule.optString("value");
            if (!val.contains(":")) return base;
            return val;
        } else if ("maghrib".equals(type)) {
            if (maghribIqamah != null) {
                int extraMins = rule.optInt("value", defaultMaghribOffset);
                String[] parts = maghribIqamah.split(":");
                try {
                    int h = Integer.parseInt(parts[0]);
                    int m = Integer.parseInt(parts[1]) + extraMins;
                    if (m < 0) { h -= 1; m += 60; }
                    h = ((h + m / 60) % 24 + 24) % 24;
                    m = ((m % 60) + 60) % 60;
                    return String.format(Locale.US, "%02d:%02d", h, m);
                } catch (Exception e) {}
            }
            return maghribIqamah != null ? maghribIqamah : base;
        } else if ("offset".equals(type)) {
            int offset = rule.optInt("value", 0);
            String[] parts = base.split(":");
            try {
                // A-3: Same — direct integer arithmetic, no Calendar allocation.
                int h = Integer.parseInt(parts[0]);
                int m = Integer.parseInt(parts[1]) + offset;
                // Handle negative offset wrapping
                if (m < 0) { h -= 1; m += 60; }
                h = ((h + m / 60) % 24 + 24) % 24;
                m = ((m % 60) + 60) % 60;
                return String.format(Locale.US, "%02d:%02d", h, m);
            } catch (Exception e) {}
        }
        return base;
    }

    private static JSONObject getActiveSettings(String jsonArrayStr, Calendar cal) {
        try {
            JSONArray arr = new JSONArray(jsonArrayStr);
            String calStr = calendarToDateString(cal);
            JSONObject active = null;
            String bestDate = "";
            for (int i=0; i<arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String startDate = obj.optString("startDate", "");
                if (startDate.compareTo(calStr) <= 0) {
                    if (bestDate.isEmpty() || startDate.compareTo(bestDate) > 0) {
                        bestDate = startDate;
                        active = obj;
                    }
                }
            }
            if (active != null) return active;
            if (arr.length() > 0) return arr.getJSONObject(arr.length() - 1);
        } catch (Exception e) {}
        return new JSONObject();
    }

    private static ActiveWidgetState computeActiveState(
            PrayerTimeData today, PrayerTimeData tomorrow, Calendar now) {

        ActiveWidgetState state = new ActiveWidgetState();

        // W-3: Only flip to tomorrow's schedule after BOTH today's Isha Azan
        // and Isha Iqamah have passed (avoids premature flip during combined
        // Maghrib+Isha summer schedules or early fixed Isha Iqamah).
        Calendar ishaIqamahCal = timeStringToCalendar(
                today.ishaIqamah != null ? today.ishaIqamah : "22:00", now);
        Calendar ishaAzanCal = timeStringToCalendar(
                today.isha != null ? today.isha : "22:00", now);
        long rolloverMs = Math.max(ishaIqamahCal.getTimeInMillis(), ishaAzanCal.getTimeInMillis());

        boolean useTomorrow = now.getTimeInMillis() > rolloverMs;
        state.isTomorrow = useTomorrow;

        if (useTomorrow) {
            state.schedule.fajr          = tomorrow.fajr;
            state.schedule.fajrIqamah    = tomorrow.fajrIqamah;
            state.schedule.sunrise       = tomorrow.sunrise;
            state.schedule.zuhr          = tomorrow.zuhr;
            state.schedule.zuhrIqamah    = tomorrow.zuhrIqamah;
            state.schedule.asr           = tomorrow.asr;
            state.schedule.asrIqamah     = tomorrow.asrIqamah;
            state.schedule.maghrib       = tomorrow.maghrib;
            state.schedule.maghribIqamah = tomorrow.maghribIqamah;
            state.schedule.isha          = tomorrow.isha;
            state.schedule.ishaIqamah    = tomorrow.ishaIqamah;
            state.schedule.isFriday      = tomorrow.isFriday;
        } else {
            state.schedule.fajr          = today.fajr;
            state.schedule.fajrIqamah    = today.fajrIqamah;
            state.schedule.sunrise       = today.sunrise;
            state.schedule.zuhr          = today.zuhr;
            state.schedule.zuhrIqamah    = today.zuhrIqamah;
            state.schedule.asr           = today.asr;
            state.schedule.asrIqamah     = today.asrIqamah;
            state.schedule.maghrib       = today.maghrib;
            state.schedule.maghribIqamah = today.maghribIqamah;
            state.schedule.isha          = today.isha;
            state.schedule.ishaIqamah    = today.ishaIqamah;
            state.schedule.isFriday      = today.isFriday;
        }

        String[] names = {"Fajr", "Sunrise", "Zuhr", "Asr", "Maghrib", "Isha"};
        String[] times = {
            state.schedule.fajr,   state.schedule.sunrise,
            state.schedule.zuhr,   state.schedule.asr,
            state.schedule.maghrib, state.schedule.isha
        };

        state.currentPrayerName = "Isha";
        state.nextPrayerName    = "Fajr";
        state.nextPrayerTimeStr = tomorrow.fajr;

        long nearestDiff = Long.MAX_VALUE;

        for (int i = 0; i < names.length; i++) {
            if (times[i] == null || times[i].equals("-")) continue;

            Calendar pCal = timeStringToCalendar(times[i], now);

            // W-3: Shift all 6 prayers consistently when displaying tomorrow's schedule.
            if (useTomorrow) {
                pCal.add(Calendar.DAY_OF_YEAR, 1);
            }

            long diff = pCal.getTimeInMillis() - now.getTimeInMillis();
            // W-4: Require > 1000 ms remaining so waking 1-2 ms early never re-selects
            // the same boundary prayer and loops.
            if (diff > 1000L && diff < nearestDiff) {
                nearestDiff             = diff;
                state.nextPrayerName    = names[i];
                state.nextPrayerTimeStr = times[i];
                state.nextPrayerTimeMs  = pCal.getTimeInMillis();

                int prev = (i == 0) ? names.length - 1 : i - 1;
                state.currentPrayerName = names[prev];
            }
        }

        if (nearestDiff == Long.MAX_VALUE) {
            state.currentPrayerName = "Isha";
            state.nextPrayerName    = "Fajr";
            state.nextPrayerTimeStr = tomorrow.fajr;

            Calendar fajrTmr = timeStringToCalendar(tomorrow.fajr, now);
            fajrTmr.add(Calendar.DAY_OF_YEAR, 1);
            state.nextPrayerTimeMs = fajrTmr.getTimeInMillis();
        }

        return state;
    }

    private static String arrToHHMM(JSONArray arr, int offset) throws Exception {
        int h = (arr.getInt(0) + offset) % 24;
        int m = arr.getInt(1);
        return String.format(Locale.US, "%02d:%02d", h, m);
    }

    /**
     * Resolve the masjid display name dynamically from bundled {@code app-config.json},
     * falling back to {@code @string/widget_masjid_label}.
     */
    public static String getMasjidName(Context context) {
        JSONObject appConfig = loadBundledAppConfig(context);
        if (appConfig != null) {
            String configured = appConfig.optString("masjidName", "").trim();
            if (!configured.isEmpty()) {
                return configured;
            }
        }
        try {
            String fallback = context.getString(org.masjid.app.R.string.widget_masjid_label).trim();
            if (!fallback.isEmpty()) return fallback;
        } catch (Exception ignored) {}
        return "Masjid";
    }

    /**
     * W-5: Compute Daylight Saving Time dynamically from the masjid's configured
     * IANA timezone ({@code masjidTimeZone} in {@code app-config.json}), defaulting
     * to the device timezone.
     */
    private static boolean isDST(Context context, Calendar cal) {
        String tzId = java.util.TimeZone.getDefault().getID();
        JSONObject appConfig = loadBundledAppConfig(context);
        if (appConfig != null) {
            String configured = appConfig.optString("masjidTimeZone", "").trim();
            if (!configured.isEmpty()) {
                tzId = configured;
            }
        }
        java.util.TimeZone tz = java.util.TimeZone.getTimeZone(tzId);
        return tz.inDaylightTime(cal.getTime());
    }

    /**
     * W-6: Read {@code ishaIqamahOffsetFromMaghrib} from bundled {@code app-config.json}
     * (defaulting to 10 minutes).
     */
    private static int getMaghribToIshaOffset(Context context) {
        JSONObject appConfig = loadBundledAppConfig(context);
        if (appConfig != null && appConfig.has("ishaIqamahOffsetFromMaghrib")) {
            double val = appConfig.optDouble("ishaIqamahOffsetFromMaghrib", 10.0);
            if (!Double.isNaN(val) && !Double.isInfinite(val)) {
                return (int) Math.round(val);
            }
        }
        return 10;
    }

    private static Calendar timeStringToCalendar(String hhmm, Calendar base) {
        Calendar c = (Calendar) base.clone();
        try {
            String[] p = hhmm.split(":");
            c.set(Calendar.HOUR_OF_DAY, Integer.parseInt(p[0]));
            c.set(Calendar.MINUTE,      Integer.parseInt(p[1]));
            c.set(Calendar.SECOND,      0);
            c.set(Calendar.MILLISECOND, 0);
        } catch (Exception ignored) {}
        return c;
    }

    private static String calendarToDateString(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d",
                c.get(Calendar.YEAR),
                c.get(Calendar.MONTH) + 1,
                c.get(Calendar.DAY_OF_MONTH));
    }

    private static int clampHijriOffset(int offset) {
        return Math.max(-3, Math.min(3, offset));
    }




    private static void triggerBackgroundFetch(final Context context) {
        if (isFetching) return;
        isFetching = true;
        EXECUTOR.execute(() -> {
            try {
                String dynamicUrl = resolveIqamahUrl(context);
                if (dynamicUrl != null) {
                    String fresh = fetchUrl(dynamicUrl);
                    if (fresh != null) {
                        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                        prefs.edit()
                             .putString(PREF_IQAMAH_CACHE_JSON, fresh)
                             .putLong(PREF_IQAMAH_CACHE_TIME, System.currentTimeMillis())
                             .apply();
                        Log.i(TAG, "Background fetch succeeded, cache updated for next load");
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Background iqamah fetch failed", e);
            } finally {
                isFetching = false;
            }
        });
    }

    private static final String DEFAULT_IQAMAH_SETTINGS_PATH = "/wp-content/app-config/iqamah-settings.json";

    /**
     * Loads the resolved app configuration JSON generated by the PWA Builder.
     * Falls back to parsing {@code _LOADED_CONFIG} JSON in {@code config.js}
     * if {@code app-config.json} is not present.
     */
    private static JSONObject loadBundledAppConfig(Context context) {
        if (appConfigLoaded) {
            return cachedAppConfig;
        }
        synchronized (PrayerDataProvider.class) {
            if (appConfigLoaded) {
                return cachedAppConfig;
            }
            JSONObject parsed = null;
            try {
                String json = getAssetJson(context, "public/assets/data/app-config.json");
                parsed = new JSONObject(json);
            } catch (Exception e) {
                Log.d(TAG, "app-config.json unavailable, falling back to _LOADED_CONFIG in config.js");
            }

            if (parsed == null) {
                try {
                    String configJs = getAssetJson(context, "public/assets/js/config.js");
                    java.util.regex.Pattern p = java.util.regex.Pattern.compile(
                            "const\\s+_LOADED_CONFIG\\s*=\\s*(\\{.*?\\})\\s*;");
                    java.util.regex.Matcher m = p.matcher(configJs);
                    if (m.find()) {
                        parsed = new JSONObject(m.group(1));
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Failed to parse _LOADED_CONFIG JSON from config.js", e);
                }
            }

            cachedAppConfig = parsed;
            appConfigLoaded = true;
            return cachedAppConfig;
        }
    }

    /**
     * A-1 (Security): Resolves the iqamah settings URL from the bundled
     * {@code app-config.json} (or {@code _LOADED_CONFIG} JSON fallback).
     * Enforces HTTPS and validates the relative settings path.
     */
    private static String resolveIqamahUrl(Context context) {
        try {
            JSONObject appConfig = loadBundledAppConfig(context);
            if (appConfig == null) return null;

            String baseUrl = appConfig.optString("masjidBaseUrl", "").trim();
            if (baseUrl.isEmpty()) return null;
            // A-1: Enforce HTTPS — never allow http://, file://, or other schemes.
            if (!baseUrl.startsWith("https://")) {
                Log.w(TAG, "Rejected non-HTTPS iqamah base URL: " + baseUrl);
                return null;
            }
            while (baseUrl.endsWith("/")) {
                baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
            }

            String settingsPath = appConfig.optString("alternativeIqamahSettingsPath", "").trim();
            if (settingsPath.isEmpty()) {
                settingsPath = DEFAULT_IQAMAH_SETTINGS_PATH;
            }
            if (!settingsPath.startsWith("/")) {
                settingsPath = "/" + settingsPath;
            }
            if (settingsPath.contains("..") || settingsPath.contains("://")) {
                Log.w(TAG, "Rejected unsafe iqamah settings path: " + settingsPath);
                return null;
            }

            String resolved = baseUrl + settingsPath;
            if (!resolved.startsWith("https://")) return null;
            return resolved;
        } catch (Exception e) {
            Log.w(TAG, "Failed to resolve iqamah URL from bundled app config", e);
        }
        return null;
    }

    /**
     * A-4 (Security+Battery): Fetches a URL with HTTPS enforcement and a
     * corrected byte-accurate response size cap.
     * {@code line.length()} previously undercounted multi-byte UTF-8 characters;
     * now we count the raw bytes decoded from the stream.
     */
    private static String fetchUrl(String urlStr) throws Exception {
        // A-1/A-4: Reject any non-HTTPS URL before opening a connection.
        if (urlStr == null || !urlStr.startsWith("https://")) {
            Log.w(TAG, "fetchUrl: rejected non-HTTPS URL");
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setRequestMethod("GET");
            conn.setUseCaches(false);
            // A-4: Disable automatic redirect following to prevent redirect to file:// etc.
            conn.setInstanceFollowRedirects(false);

            int responseCode = conn.getResponseCode();
            if (responseCode != HttpURLConnection.HTTP_OK) {
                return null;
            }

            // A-4: Count raw bytes from the stream, not line.length() which
            // undercounts multi-byte UTF-8 characters.
            byte[] buffer = new byte[4096];
            int bytesRead;
            int totalBytes = 0;
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            try (InputStream inputStream = conn.getInputStream()) {
                while ((bytesRead = inputStream.read(buffer)) != -1) {
                    totalBytes += bytesRead;
                    if (totalBytes > MAX_RESPONSE_BYTES) {
                        Log.w(TAG, "Response exceeded max size, aborting fetch");
                        return null;
                    }
                    baos.write(buffer, 0, bytesRead);
                }
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String getAssetJson(Context context, String path) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (InputStream is = context.getAssets().open(path);
             BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private static String getFallbackScheduleJson(Context context) throws Exception {
        if (fallbackScheduleJson != null) {
            return fallbackScheduleJson;
        }

        synchronized (PrayerDataProvider.class) {
            if (fallbackScheduleJson != null) {
                return fallbackScheduleJson;
            }
            fallbackScheduleJson = getAssetJson(context, "public/assets/data/prayers-schedule.json");
            return fallbackScheduleJson;
        }
    }

    public static String getHijriDateLabel(int explicitOffsetDays) {
        return getHijriDateLabel(explicitOffsetDays, false);
    }

    public static String getHijriDateLabel(int explicitOffsetDays, boolean useTomorrow) {
        try {
            int clampedOffset = Math.max(-3, Math.min(3, explicitOffsetDays)) + (useTomorrow ? 1 : 0);
            long nowMs = System.currentTimeMillis();
            if (clampedOffset != 0) {
                nowMs += (long) clampedOffset * 24L * 60L * 60L * 1000L;
            }

            android.icu.util.IslamicCalendar hijriCalendar;
            try {
                hijriCalendar = new android.icu.util.IslamicCalendar();
                hijriCalendar.setCalculationType(
                        android.icu.util.IslamicCalendar.CalculationType.ISLAMIC_UMALQURA);
            } catch (Throwable ignored) {
                hijriCalendar = new android.icu.util.IslamicCalendar();
            }
            hijriCalendar.setTimeInMillis(nowMs);

            int day = hijriCalendar.get(android.icu.util.Calendar.DAY_OF_MONTH);
            int monthIndex = hijriCalendar.get(android.icu.util.Calendar.MONTH);
            int year = hijriCalendar.get(android.icu.util.Calendar.YEAR);

            String[] hijriMonths = {
                    "Muharram", "Safar", "Rabi' al-Awwal", "Rabi' al-Thani",
                    "Jumada al-Awwal", "Jumada al-Akhirah", "Rajab", "Sha'ban",
                    "Ramadan", "Shawwal", "Dhu al-Qi'dah", "Dhu al-Hijjah"
            };

            String monthName = (monthIndex >= 0 && monthIndex < hijriMonths.length)
                    ? hijriMonths[monthIndex]
                    : "";
            if (monthName.isEmpty()) {
                return "";
            }

            return String.format(Locale.US, "%d %s %d", day, monthName, year);
        } catch (Throwable t) {
            return "";
        }
    }
}
