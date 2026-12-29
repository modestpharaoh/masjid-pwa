package org.masjid.app.media;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

public class QuranDataProvider {

    private static final String TAG = "QuranDataProvider";
    // M-13: Single default reciter matching the first entry in APPROVED_RECITERS
    public static final int DEFAULT_RECITER_ID = 2;

    // M-4: Track active HTTP connection so shutdown() can actually abort socket reads
    private static final AtomicReference<HttpURLConnection> activeConnection = new AtomicReference<>();

    // Mappings from local ID -> mp3quran Moshaf ID
    private static final Map<Integer, Integer> QURAN_ID_MAP = new HashMap<>();
    static {
        QURAN_ID_MAP.put(1, 51); // AbdulBaset Mujawwad
        QURAN_ID_MAP.put(2, 53); // AbdulBaset Murattal
        QURAN_ID_MAP.put(3, 54); // Sudais
        QURAN_ID_MAP.put(4, 4); // Shatri
        QURAN_ID_MAP.put(5, 89); // Hani ar-Rifai
        QURAN_ID_MAP.put(6, 118); // Husary Murattal
        QURAN_ID_MAP.put(7, 123); // Afasy
        // QURAN_ID_MAP.put(8, 113); // Minshawi Mujawwad
        QURAN_ID_MAP.put(9, 112); // Minshawi Murattal
        QURAN_ID_MAP.put(10, 31); // Shuraym
        QURAN_ID_MAP.put(11, 106); // Tablawi
        QURAN_ID_MAP.put(12, 332); // Husary Muallim (Almusshaf Al Mo'lim)
        QURAN_ID_MAP.put(13, 125); // Mustafa Ismail
        QURAN_ID_MAP.put(14, 30); // Saad Al-Ghamdi
        QURAN_ID_MAP.put(15, 102); // Maher Al Meaqli
        QURAN_ID_MAP.put(16, 74); // Ali Alhuthaifi
        QURAN_ID_MAP.put(17, 5); // Ahmad Al-Ajmy
    }

    private static final List<QuranReciter> APPROVED_RECITERS = new ArrayList<>();
    static {
        APPROVED_RECITERS.add(new QuranReciter(2, "AbdulBaset AbdulSamad - عبدالباسط عبدالصمد", "Murattal", null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(1, "AbdulBaset AbdulSamad - عبدالباسط عبدالصمد", "Mujawwad", null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(3, "Abdur-Rahman as-Sudais - عبدالرحمن السديس", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(4, "Abu Bakr al-Shatri - أبو بكر الشاطري", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(17, "Ahmad Al-Ajmy - أحمد العجمي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(16, "Ali Alhuthaifi - علي الحذيفي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(5, "Hani ar-Rifai - هاني الرفاعي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(15, "Maher Al Meaqli - ماهر المعيقلي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(6, "Mahmoud Khalil Al-Husary - محمود خليل الحصري", "Murattal", null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(12, "Mahmoud Khalil Al-Husary - محمود خليل الحصري", "Muallim", null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(7, "Mishari Rashid al-`Afasy - مشاري راشد العفاسي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(11, "Mohamed al-Tablawi - محمد الطبلاوي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(9, "Mohamed Siddiq al-Minshawi - محمد صديق المنشاوي", "Murattal", null, new ArrayList<>()));
        // APPROVED_RECITERS.add(new QuranReciter(8, "Mohamed Siddiq al-Minshawi - محمد صديق المنشاوي", "Mujawwad", null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(13, "Mustafa Ismail - مصطفى اسماعيل", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(14, "Saad Al-Ghamdi - سعد الغامدي", null, null, new ArrayList<>()));
        APPROVED_RECITERS.add(new QuranReciter(10, "Sa`ud ash-Shuraym - سعود الشريم", null, null, new ArrayList<>()));
    }

    public static final String[] SURAH_NAMES_ENG = {
        "", "Al-Fatihah", "Al-Baqarah", "Aal Imran", "An-Nisa'", "Al-Ma'idah", "Al-An'am", 
        "Al-A'raf", "Al-Anfal", "At-Taubah", "Yunus", "Hood", "Yusuf", "Ar-Ra'd", "Ibrahim", 
        "Al-Hijr", "An-Nahl", "Al-Isra", "Al-Kahf", "Maryam", "Ta-Ha", "Al-Anbiya'", "Al-Hajj", 
        "Al-Mu'minun", "An-Nur", "Al-Furqan", "Ash-Shu'ara'", "An-Naml", "Al-Qasas", "Al-'Ankabut", 
        "Ar-Room", "Luqman", "As-Sajdah", "Al-Ahzab", "Saba'", "Fatir", "Ya-Sin", "As-Saffat", "Sad", 
        "Az-Zumar", "Ghafir", "Fussilat", "Ash-Shura", "Az-Zukhruf", "Ad-Dukhan", "Al-Jathiya", 
        "Al-Ahqaf", "Muhammad", "Al-Fath", "Al-Hujurat", "Qaf", "Az-Zariyat", "At-Tur", "An-Najm", 
        "Al-Qamar", "Ar-Rahman", "Al-Waqi'ah", "Al-Hadid", "Al-Mujadilah", "Al-Hashr", "Al-Mumtahinah", 
        "As-Saff", "Al-Jumu'ah", "Al-Munafiqun", "At-Taghabun", "At-Talaq", "At-Tahrim", "Al-Mulk", 
        "Al-Qalam", "Al-Haqqah", "Al-Ma'arij", "Nooh", "Al-Jinn", "Al-Muzzammil", "Al-Muddaththir", 
        "Al-Qiyamah", "Al-Insan", "Al-Mursalat", "An-Naba'", "An-Nazi'at", "Abasa", "At-Takwir", 
        "Al-Infitar", "Al-Mutaffifin", "Al-Inshiqaq", "Al-Buruj", "At-Tariq", "Al-A'la", "Al-Ghashiyah", 
        "Al-Fajr", "Al-Balad", "Ash-Shams", "Al-Lail", "Ad-Duha", "Ash-Sharh", "At-Tin", "Al-'Alaq", 
        "Al-Qadr", "Al-Baiyinah", "Az-Zalzalah", "Al-'Adiyat", "Al-Qari'ah", "At-Takathur", "Al-'Asr", 
        "Al-Humazah", "Al-Fil", "Quraish", "Al-Ma'un", "Al-Kauthar", "Al-Kafirun", "An-Nasr", 
        "Al-Masad", "Al-Ikhlas", "Al-Falaq", "An-Nas"
    };

    public static final String[] SURAH_NAMES_ARB = {
        "", "الفاتحة", "البقرة", "آل عمران", "النساء", "المائدة", "الأنعام", "الأعراف", "الأنفال", 
        "التوبة", "يونس", "هود", "يوسف", "الرعد", "إبراهيم", "الحجر", "النحل", "الإسراء", "الكهف", 
        "مريم", "طه", "الأنبياء", "الحج", "المؤمنون", "النور", "الفرقان", "الشعراء", "النمل", 
        "القصص", "العنكبوت", "الروم", "لقمان", "السجدة", "الأحزاب", "سبأ", "فاطر", "يس", "الصافات", 
        "ص", "الزمر", "غافر", "فصلت", "الشورى", "الزخرف", "الدّخان", "الجاثية", "الأحقاف", "محمد", 
        "الفتح", "الحجرات", "ق", "الذاريات", "الطور", "النجم", "القمر", "الرحمن", "الواقعة", "الحديد", 
        "المجادلة", "الحشر", "الممتحنة", "الصف", "الجمعة", "المنافقون", "التغابن", "الطلاق", "التحريم", 
        "الملك", "القلم", "الحاقة", "المعارج", "نوح", "الجن", "المزمل", "المدثر", "القيامة", "الإنسان", 
        "المرسلات", "النبأ", "النازعات", "عبس", "التكوير", "الإنفطار", "المطففين", "الإنشقاق", "البروج", 
        "الطارق", "الأعلى", "الغاشية", "الفجر", "البلد", "الشمس", "الليل", "الضحى", "الشرح", "التين", 
        "العلق", "القدر", "البينة", "الزلزلة", "العاديات", "القارعة", "التكاثر", "العصر", "الهمزة", 
        "الفيل", "قريش", "الماعون", "الكوثر", "الكافرون", "النصر", "المسد", "الإخلاص", "الفلق", "الناس"
    };

    public static final int[] SURAH_AYAH_COUNTS = {
        0, 7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
        112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
        59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
        52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
        21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6
    };

    public static final String[] SURAH_CLASSIFICATIONS = {
        "", "Makkah", "Madinah", "Madinah", "Madinah", "Madinah", "Makkah", "Makkah", "Madinah", "Madinah",
        "Makkah", "Makkah", "Makkah", "Madinah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Madinah", "Makkah", "Madinah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Makkah", "Madinah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Madinah", "Madinah", "Madinah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Madinah", "Makkah", "Madinah", "Madinah", "Madinah",
        "Madinah", "Madinah", "Madinah", "Madinah", "Madinah", "Madinah", "Madinah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Madinah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Madinah", "Madinah",
        "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah", "Makkah",
        "Madinah", "Makkah", "Makkah", "Makkah", "Makkah"
    };

    private static final long CACHE_EXPIRY_MS = 24L * 60L * 60L * 1000L; // 1 day
    private static String cachedApiJson = null;

    public interface DataCallback {
        void onResult(List<QuranReciter> reciters);
    }

    /**
     * Returns the hardcoded list of approved reciters immediately.
     */
    public static void fetchQuranData(Context context, DataCallback callback) {
        if (callback != null) callback.onResult(new ArrayList<>(APPROVED_RECITERS));
    }

    /**
     * Synchronously resolves the surah links for a specific reciter.
     * Fetches from mp3quran API only if the links are not already loaded.
     * Uses SharedPreferences for persistent caching with 1-day expiry.
     * Fallbacks to cached data if network fetch fails.
     */
    public static synchronized List<QuranSurah> getSurahsForReciterSync(Context context, int reciterId) {
        QuranReciter reciter = null;
        for (QuranReciter r : APPROVED_RECITERS) {
            if (r.getId() == reciterId) {
                reciter = r;
                break;
            }
        }

        if (reciter == null) return new ArrayList<>();

        // If already loaded in memory and cache is not stale, return defensive copy immediately
        android.content.SharedPreferences prefs = context.getSharedPreferences(MediaIds.PREFS_NAME, Context.MODE_PRIVATE);
        long lastFetch = prefs.getLong(MediaIds.PREF_API_TIMESTAMP, 0);
        boolean isStale = (System.currentTimeMillis() - lastFetch) > CACHE_EXPIRY_MS;

        if (!reciter.getSurahs().isEmpty() && !isStale) {
            return new ArrayList<>(reciter.getSurahs());
        }

        // Try to load from persistent cache if memory cache is null
        if (cachedApiJson == null) {
            cachedApiJson = prefs.getString(MediaIds.PREF_API_JSON, null);
        }

        // Fetch from network if we have no cache or it is stale
        if (cachedApiJson == null || isStale) {
            try {
                Log.d(TAG, "Fetching Quran API (stale=" + isStale + ")...");
                String freshJson = fetchUrlContent("https://www.mp3quran.net/api/v3/reciters?language=eng");
                if (freshJson != null) {
                    cachedApiJson = freshJson;
                    // M-11: Clear stale in-memory surah lists when fresh API JSON arrives
                    clearAllReciterSurahs();
                    prefs.edit()
                         .putString(MediaIds.PREF_API_JSON, freshJson)
                         .putLong(MediaIds.PREF_API_TIMESTAMP, System.currentTimeMillis())
                         .apply();
                }
            } catch (Exception e) {
                Log.w(TAG, "Network fetch failed, will fallback to cache if available", e);
            }
        }

        if (!reciter.getSurahs().isEmpty()) {
            return new ArrayList<>(reciter.getSurahs());
        }

        if (cachedApiJson == null) return new ArrayList<>();

        try {
            Integer targetMoshafId = QURAN_ID_MAP.get(reciterId);
            if (targetMoshafId == null) return new ArrayList<>();

            JSONObject root = new JSONObject(cachedApiJson);
            JSONArray apiReciters = root.getJSONArray("reciters");

            for (int i = 0; i < apiReciters.length(); i++) {
                JSONObject apiReciter = apiReciters.getJSONObject(i);
                JSONArray moshafs = apiReciter.optJSONArray("moshaf");
                if (moshafs != null) {
                    for (int j = 0; j < moshafs.length(); j++) {
                        JSONObject m = moshafs.getJSONObject(j);
                        if (m.getInt("id") == targetMoshafId) {
                            String server = m.getString("server");
                            String surahList = m.getString("surah_list");
                            
                            List<QuranSurah> surahs = buildSurahList(reciterId, server, surahList);
                            reciter.getSurahs().clear();
                            reciter.getSurahs().addAll(surahs);
                            return new ArrayList<>(surahs);
                        }
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error resolving surah links for reciter " + reciterId, e);
        }

        return new ArrayList<>();
    }

    private static List<QuranSurah> buildSurahList(int reciterId, String server, String surahList) {
        List<QuranSurah> list = new ArrayList<>();
        if (server == null || server.trim().isEmpty()) return list;

        // M-6: Normalize API server URL to HTTPS with a trailing slash
        String normalizedServer = server.trim();
        if (normalizedServer.startsWith("http://")) {
            normalizedServer = "https://" + normalizedServer.substring("http://".length());
        }
        if (!normalizedServer.startsWith("https://")) {
            Log.w(TAG, "Rejected non-HTTPS Quran server URL: " + normalizedServer);
            return list;
        }
        if (!normalizedServer.endsWith("/")) {
            normalizedServer = normalizedServer + "/";
        }

        String reciterEnglishName = getReciterEnglishNameById(reciterId);
        String[] indices = surahList.split(",");
        for (String idxStr : indices) {
            try {
                int idx = Integer.parseInt(idxStr.trim());
                if (idx >= 1 && idx <= 114) {
                    String url = normalizedServer + String.format(Locale.US, "%03d", idx) + ".mp3";
                    String eng = SURAH_NAMES_ENG[idx] != null && !SURAH_NAMES_ENG[idx].isEmpty() ? SURAH_NAMES_ENG[idx] : "Surah " + idx;
                    String arb = SURAH_NAMES_ARB[idx] != null && !SURAH_NAMES_ARB[idx].isEmpty() ? SURAH_NAMES_ARB[idx] : "";
                    int ayahCount = idx < SURAH_AYAH_COUNTS.length ? SURAH_AYAH_COUNTS[idx] : 0;
                    String classification = idx < SURAH_CLASSIFICATIONS.length ? SURAH_CLASSIFICATIONS[idx] : "";
                    
                    list.add(new QuranSurah(reciterId, reciterEnglishName, idx, eng, arb, url, ayahCount, classification));
                }
            } catch (Exception ignored) {}
        }
        return list;
    }

    public static String getReciterEnglishNameById(int reciterId) {
        for (QuranReciter reciter : APPROVED_RECITERS) {
            if (reciter.getId() == reciterId) {
                String englishName = extractEnglishName(reciter.getName());
                String style = reciter.getStyle();
                if (style != null && !style.isEmpty() && !"null".equals(style)) {
                    return englishName + " (" + style + ")";
                }
                return englishName;
            }
        }
        return "Unknown Reciter";
    }

    private static String extractEnglishName(String mixedName) {
        if (mixedName == null || mixedName.isEmpty()) {
            return "Unknown Reciter";
        }
        int splitIndex = mixedName.indexOf(" - ");
        if (splitIndex > 0) {
            return mixedName.substring(0, splitIndex).trim();
        }
        return mixedName.trim();
    }

    /**
     * M-3: Raised cap to 4 MB so mp3quran's full reciters catalog JSON never
     * silently aborts on fresh installs while still guarding against runaway responses.
     */
    private static final int MAX_API_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB

    private static String fetchUrlContent(String urlStr) throws Exception {
        // Q-1: Reject any non-HTTPS URL before opening a connection.
        if (urlStr == null || !urlStr.startsWith("https://")) {
            Log.w(TAG, "fetchUrlContent: rejected non-HTTPS URL");
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            activeConnection.set(conn);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestMethod("GET");
            // Q-1: Prevent redirect to http:// or file:// schemes.
            conn.setInstanceFollowRedirects(false);

            if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) return null;

            // Q-2: Count raw bytes (not line chars) for an accurate size cap.
            byte[] buffer = new byte[4096];
            int bytesRead;
            int totalBytes = 0;
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            try (InputStream inputStream = conn.getInputStream()) {
                while ((bytesRead = inputStream.read(buffer)) != -1) {
                    totalBytes += bytesRead;
                    if (totalBytes > MAX_API_RESPONSE_BYTES) {
                        Log.w(TAG, "Quran API response exceeded size cap, aborting");
                        return null;
                    }
                    baos.write(buffer, 0, bytesRead);
                }
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        } finally {
            activeConnection.compareAndSet(conn, null);
            if (conn != null) conn.disconnect();
        }
    }

    private static void clearAllReciterSurahs() {
        for (QuranReciter r : APPROVED_RECITERS) {
            r.getSurahs().clear();
        }
    }

    static void shutdown() {
        // M-4: Actually disconnect any in-flight HTTP request so fetchExecutor unblocks promptly
        HttpURLConnection conn = activeConnection.getAndSet(null);
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {}
        }
        synchronized (QuranDataProvider.class) {
            cachedApiJson = null;
            // M-11: Clear static reciter surah lists so stale links aren't retained across restarts
            clearAllReciterSurahs();
        }
    }
}
