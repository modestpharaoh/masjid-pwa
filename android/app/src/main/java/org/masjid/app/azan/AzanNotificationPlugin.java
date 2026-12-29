package org.masjid.app.azan;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Local Capacitor plugin bridging JS prayer scheduling to native AlarmManager +
 * Foreground Service MediaPlayer playback ({@link AzanPlaybackService}).
 */
@CapacitorPlugin(name = "AzanNotification")
public class AzanNotificationPlugin extends Plugin {

    @PluginMethod
    public void scheduleAll(PluginCall call) {
        JSArray arr = call.getArray("notifications");
        List<AzanAlarmStore.AlarmItem> items = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                int id = obj.optInt("id", -1);
                long triggerAtMs = obj.optLong("triggerAtMs", 0L);
                if (id <= 0 || triggerAtMs <= 0L) continue;
                items.add(new AzanAlarmStore.AlarmItem(
                        id,
                        obj.optString("key", ""),
                        obj.optString("name", "Prayer"),
                        triggerAtMs,
                        obj.optString("type", "azan")
                ));
            }
        }

        int scheduled = AzanAlarmStore.scheduleAll(getContext(), items);
        JSObject result = new JSObject();
        result.put("scheduled", scheduled);
        call.resolve(result);
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        AzanAlarmStore.cancelAll(getContext());
        AzanPlaybackService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void stopAzan(PluginCall call) {
        AzanPlaybackService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        List<AzanAlarmStore.AlarmItem> pending = AzanAlarmStore.getPending(getContext());
        JSArray out = new JSArray();
        for (AzanAlarmStore.AlarmItem item : pending) {
            out.put(item.toJson());
        }
        JSObject result = new JSObject();
        result.put("notifications", out);
        call.resolve(result);
    }
}
