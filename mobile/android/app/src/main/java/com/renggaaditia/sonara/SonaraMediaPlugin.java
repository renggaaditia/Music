package com.renggaaditia.sonara;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * JavaScript API (window.Capacitor.Plugins.SonaraMedia):
 *   update({ title, artist, album, artwork, playing, position, duration })
 *   stop()
 *   addListener('action', ({ action, position }) => ...)
 *     action: play | pause | toggle | next | previous | seek | stop
 */
@CapacitorPlugin(name = "SonaraMedia")
public class SonaraMediaPlugin extends Plugin {

    private static SonaraMediaPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        PlaybackService.stopIfRunning(getContext());
    }

    /** Called by PlaybackService when a media button is pressed. */
    static void emitAction(String action, Double positionSeconds) {
        SonaraMediaPlugin plugin = instance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        if (positionSeconds != null) data.put("position", positionSeconds);
        plugin.notifyListeners("action", data);
    }

    @PluginMethod
    public void update(PluginCall call) {
        PlaybackService.State state = new PlaybackService.State();
        state.title = call.getString("title", "Sonara");
        state.artist = call.getString("artist", "");
        state.album = call.getString("album", "");
        state.artworkUrl = call.getString("artwork", "");
        state.playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        Double position = call.getDouble("position", 0.0);
        Double duration = call.getDouble("duration", 0.0);
        state.positionMs = position == null ? 0 : (long) (position * 1000);
        state.durationMs = duration == null ? 0 : (long) (duration * 1000);

        PlaybackService.latestState = state;
        PlaybackService running = PlaybackService.getInstance();
        if (running != null) {
            running.applyState(state);
        } else if (state.playing) {
            // Start the foreground service only when music actually plays.
            Intent intent = new Intent(getContext(), PlaybackService.class);
            ContextCompat.startForegroundService(getContext(), intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        PlaybackService.latestState = null;
        PlaybackService.stopIfRunning(getContext());
        call.resolve();
    }
}
