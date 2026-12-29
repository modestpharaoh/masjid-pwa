package org.masjid.app;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.content.res.Configuration;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import org.masjid.app.azan.AzanNotificationPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AzanNotificationPlugin.class);
        super.onCreate(savedInstanceState);

        // Custom TV Detection and UA injection
        boolean isTV = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_TELEVISION;

        // M-1 (Battery): Only keep screen on for TV/kiosk mode.
        // On phones this flag would prevent the display from ever sleeping.
        if (isTV) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }

        // M-2: FLAG_FULLSCREEN is deprecated from API 30. Use WindowInsetsController
        // on modern devices and fall back to the flag for older APIs.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            android.view.WindowInsetsController insetsController = getWindow().getInsetsController();
            if (insetsController != null) {
                insetsController.hide(android.view.WindowInsets.Type.statusBars()
                        | android.view.WindowInsets.Type.navigationBars());
                insetsController.setSystemBarsBehavior(
                        android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            //noinspection deprecation
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,
                    WindowManager.LayoutParams.FLAG_FULLSCREEN);
        }

        if (isTV) {
            WebView webView = this.getBridge().getWebView();
            String currentUA = webView.getSettings().getUserAgentString();
            // Avoid unbounded UA growth on activity recreations (rotation, config changes):
            // only append the marker if it's not already present.
            if (currentUA != null && !currentUA.contains("masjid-tv")) {
                webView.getSettings().setUserAgentString(currentUA + " masjid-tv");
            }
        }
    }
}
