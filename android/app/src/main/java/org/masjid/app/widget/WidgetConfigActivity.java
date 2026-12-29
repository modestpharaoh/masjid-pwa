package org.masjid.app.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.SeekBar;

import org.masjid.app.R;

public class WidgetConfigActivity extends Activity {

    private static final String PREFS_NAME = "MasjidWidgetPrefs";
    private static final String PREF_PREFIX_SHOW_IQAMAH = "widget_show_iqamah_";
    private static final String PREF_PREFIX_GLASS_OPACITY = "widget_opacity_";
    private static final int MIN_GLASS_OPACITY = 35;
    private static final int MAX_GLASS_OPACITY = 92;
    private static final int DEFAULT_GLASS_OPACITY = 76;

    private int mAppWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Set the result to CANCELED. This will cause the widget host to cancel
        // out of the widget placement if the user presses the back button.
        setResult(RESULT_CANCELED);

        setContentView(R.layout.activity_widget_config);

        // Find the widget id from the intent.
        Intent intent = getIntent();
        Bundle extras = intent.getExtras();
        if (extras != null) {
            mAppWidgetId = extras.getInt(
                    AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }

        // If this activity was started with an invalid widget ID, finish with an error.
        if (mAppWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        final CheckBox cbIqamah = findViewById(R.id.cb_show_iqamah);
        final SeekBar sbOpacity = findViewById(R.id.sb_glass_opacity);
        final Button btnSave = findViewById(R.id.btn_save_widget_config);

        // W-9: Map SeekBar [0..57] -> [35..92] so min opacity works on API 24-37
        sbOpacity.setMax(MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);

        // Load existing settings
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        cbIqamah.setChecked(prefs.getBoolean(PREF_PREFIX_SHOW_IQAMAH + mAppWidgetId, true));
        int savedOpacity = prefs.getInt(PREF_PREFIX_GLASS_OPACITY + mAppWidgetId, DEFAULT_GLASS_OPACITY);
        int clampedOpacity = Math.max(MIN_GLASS_OPACITY, Math.min(MAX_GLASS_OPACITY, savedOpacity));
        sbOpacity.setProgress(clampedOpacity - MIN_GLASS_OPACITY);

        btnSave.setOnClickListener(v -> {
            final Context context = WidgetConfigActivity.this;
            int selectedOpacity = Math.max(
                    MIN_GLASS_OPACITY,
                    Math.min(MAX_GLASS_OPACITY, MIN_GLASS_OPACITY + sbOpacity.getProgress()));

            // Save preferences
            prefs.edit()
                .putBoolean(PREF_PREFIX_SHOW_IQAMAH + mAppWidgetId, cbIqamah.isChecked())
                .putInt(PREF_PREFIX_GLASS_OPACITY + mAppWidgetId, selectedOpacity)
                .apply();

            // W-9: Single coordinated update & reschedule (reads cache immediately, syncs stale in background)
            WidgetUpdater.updateAllWidgetsAndReschedule(context);

            // Make sure we pass back the original appWidgetId
            Intent resultValue = new Intent();
            resultValue.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
            setResult(RESULT_OK, resultValue);
            finish();
        });
    }
}
