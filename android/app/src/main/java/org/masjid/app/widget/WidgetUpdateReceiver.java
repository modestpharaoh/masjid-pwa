package org.masjid.app.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.util.concurrent.atomic.AtomicBoolean;

public class WidgetUpdateReceiver extends BroadcastReceiver {
    private static final String TAG = "WidgetUpdateReceiver";
    private static final long RECEIVER_TIMEOUT_MS = 8_000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && WidgetUpdater.ACTION_UPDATE_PRAYER_WIDGETS.equals(intent.getAction())) {
            Log.d(TAG, "Received update action");
            // W-2: Hold PendingResult via goAsync() so Android doesn't freeze/kill
            // the process before the background widget update & reschedule finishes.
            final PendingResult pendingResult = goAsync();
            final AtomicBoolean finished = new AtomicBoolean(false);
            final Handler handler = new Handler(Looper.getMainLooper());
            final Runnable finishOnce = () -> {
                if (finished.compareAndSet(false, true)) {
                    handler.removeCallbacksAndMessages(null);
                    pendingResult.finish();
                }
            };
            handler.postDelayed(finishOnce, RECEIVER_TIMEOUT_MS);
            WidgetUpdater.updateAllWidgetsAndReschedule(context.getApplicationContext(), finishOnce);
        }
    }
}
