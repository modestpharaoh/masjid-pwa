package org.masjid.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class CurrentPrayerWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        WidgetUpdater.updateAllWidgetsAndReschedule(context);
    }

    @Override
    public void onEnabled(Context context) {
        WidgetUpdater.refreshOrStop(context);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        WidgetUpdater.cleanupDeletedWidgetPrefs(context, appWidgetIds);
    }

    @Override
    public void onDisabled(Context context) {
        WidgetUpdater.refreshOrStop(context);
    }
}
