package com.renggaaditia.sonara;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "sonara_prefs";
    private static final String KEY_ASKED_BATTERY = "asked_battery_optimization";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Native plugin for the media notification and background playback.
        registerPlugin(SonaraMediaPlugin.class);
        // Saves and shares the lyrics card image (the WebView cannot download files).
        registerPlugin(RMusicSharePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            // Let the YouTube player start the next song without a tap.
            settings.setMediaPlaybackRequiresUserGesture(false);
            // Keep the page's renderer at full priority while the app is in the
            // background, so Android does not throttle or kill the player.
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        // Back button: let the page close what is open (Now Playing, a detail view).
        // If nothing is open, send the app to the background instead of closing it.
        // Closing the activity would destroy the WebView and stop the music.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv == null) {
                    moveTaskToBack(true);
                    return;
                }
                wv.evaluateJavascript(
                    "(function(){try{return !!(window.__rmusicBack && window.__rmusicBack());}catch(e){return false;}})()",
                    handled -> {
                        if (!"true".equals(handled)) moveTaskToBack(true);
                    }
                );
            }
        });

        askNotificationPermission();
        askBatteryOptimizationExemptionOnce();
    }

    /** Android 13+ needs permission to show the media notification. */
    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1001);
        }
    }

    /**
     * Asks once to let RMusic ignore battery optimization, so the phone does not
     * stop playback after a while with the screen off. The user can still say no.
     */
    @SuppressLint("BatteryLife")
    private void askBatteryOptimizationExemptionOnce() {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ASKED_BATTERY, false)) return;
        prefs.edit().putBoolean(KEY_ASKED_BATTERY, true).apply();

        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm == null || pm.isIgnoringBatteryOptimizations(getPackageName())) return;
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception ignored) {
            // Some phones do not have this screen; playback still works.
        }
    }
}
