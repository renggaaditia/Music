package com.renggaaditia.sonara;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground service that keeps Sonara alive while music plays in the background.
 *
 * It owns:
 *  - a MediaSession, so the lock screen, headset and Bluetooth buttons work;
 *  - the media notification with previous / play-pause / next buttons;
 *  - a partial wake lock and a Wi-Fi lock while playing, so the phone does not
 *    put the CPU or Wi-Fi to sleep in the middle of a song.
 *
 * The music itself still plays inside the WebView (YouTube player); this
 * service only keeps the app running and relays button presses to the page.
 */
public class PlaybackService extends Service {

    /** Track info and play state sent from the page. */
    public static class State {
        public String title = "Sonara";
        public String artist = "";
        public String album = "";
        public String artworkUrl = "";
        public boolean playing = false;
        public long positionMs = 0;
        public long durationMs = 0;
    }

    private static final String CHANNEL_ID = "sonara_playback";
    private static final int NOTIFICATION_ID = 7301;

    private static final String ACTION_TOGGLE = "com.renggaaditia.sonara.TOGGLE";
    private static final String ACTION_NEXT = "com.renggaaditia.sonara.NEXT";
    private static final String ACTION_PREVIOUS = "com.renggaaditia.sonara.PREVIOUS";
    private static final String ACTION_CLOSE = "com.renggaaditia.sonara.CLOSE";

    static volatile State latestState;
    private static volatile PlaybackService instance;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

    private MediaSessionCompat mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private State state = new State();
    private String artworkUrlLoaded = null;
    private Bitmap artwork = null;
    private boolean inForeground = false;

    static PlaybackService getInstance() {
        return instance;
    }

    static void stopIfRunning(Context context) {
        PlaybackService service = instance;
        if (service != null) {
            service.shutdown();
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createChannel();

        mediaSession = new MediaSessionCompat(this, "SonaraSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                SonaraMediaPlugin.emitAction("play", null);
            }

            @Override
            public void onPause() {
                SonaraMediaPlugin.emitAction("pause", null);
            }

            @Override
            public void onSkipToNext() {
                SonaraMediaPlugin.emitAction("next", null);
            }

            @Override
            public void onSkipToPrevious() {
                SonaraMediaPlugin.emitAction("previous", null);
            }

            @Override
            public void onSeekTo(long pos) {
                SonaraMediaPlugin.emitAction("seek", pos / 1000.0);
            }

            @Override
            public void onStop() {
                SonaraMediaPlugin.emitAction("stop", null);
            }
        });
        mediaSession.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sonara::Playback");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (wm != null) {
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "Sonara::Stream");
            wifiLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_TOGGLE.equals(action)) {
            SonaraMediaPlugin.emitAction("toggle", null);
        } else if (ACTION_NEXT.equals(action)) {
            SonaraMediaPlugin.emitAction("next", null);
        } else if (ACTION_PREVIOUS.equals(action)) {
            SonaraMediaPlugin.emitAction("previous", null);
        } else if (ACTION_CLOSE.equals(action)) {
            SonaraMediaPlugin.emitAction("pause", null);
            shutdown();
            return START_NOT_STICKY;
        }

        State pending = latestState;
        applyState(pending != null ? pending : state);
        return START_NOT_STICKY;
    }

    /** Updates the media session and notification. Safe to call from any thread. */
    void applyState(State next) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post(() -> applyState(next));
            return;
        }
        state = next;

        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, state.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, state.artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, state.album)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, state.durationMs > 0 ? state.durationMs : -1);
        boolean artworkMatches = state.artworkUrl != null && state.artworkUrl.equals(artworkUrlLoaded);
        if (artworkMatches && artwork != null) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork);
        }
        mediaSession.setMetadata(meta.build());

        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_STOP;
        mediaSession.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(
                state.playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                state.positionMs,
                state.playing ? 1f : 0f
            )
            .build());

        Notification notification = buildNotification();
        if (!inForeground) {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                : 0;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
            inForeground = true;
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIFICATION_ID, notification);
        }

        updateLocks(state.playing);

        if (!artworkMatches) {
            loadArtwork(state.artworkUrl);
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sonara)
            .setContentTitle(state.title)
            .setContentText(state.artist)
            .setSubText(state.album != null && !state.album.isEmpty() ? state.album : null)
            .setContentIntent(contentIntent)
            .setDeleteIntent(serviceIntent(ACTION_CLOSE, 4))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(state.playing)
            .addAction(R.drawable.ic_skip_previous, "Previous", serviceIntent(ACTION_PREVIOUS, 1))
            .addAction(
                state.playing ? R.drawable.ic_pause : R.drawable.ic_play,
                state.playing ? "Pause" : "Play",
                serviceIntent(ACTION_TOGGLE, 2))
            .addAction(R.drawable.ic_skip_next, "Next", serviceIntent(ACTION_NEXT, 3))
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));

        if (artwork != null && state.artworkUrl != null && state.artworkUrl.equals(artworkUrlLoaded)) {
            builder.setLargeIcon(artwork);
        }
        return builder.build();
    }

    private PendingIntent serviceIntent(String action, int requestCode) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getService(
            this, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Pemutaran musik", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Kontrol musik Sonara di notifikasi dan layar kunci");
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private void updateLocks(boolean playing) {
        try {
            if (playing) {
                if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
                if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            } else {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            }
        } catch (RuntimeException ignored) {
            // Lock state can change under us; nothing else to do.
        }
    }

    private void loadArtwork(String url) {
        if (url == null || url.isEmpty()) return;
        artworkExecutor.execute(() -> {
            Bitmap bitmap = null;
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                try (InputStream in = conn.getInputStream()) {
                    bitmap = BitmapFactory.decodeStream(in);
                }
            } catch (Exception ignored) {
                // No artwork: the notification still shows title and buttons.
            } finally {
                if (conn != null) conn.disconnect();
            }
            final Bitmap loaded = bitmap;
            mainHandler.post(() -> {
                if (instance != this) return;
                if (!url.equals(state.artworkUrl)) return;
                artworkUrlLoaded = url;
                artwork = loaded;
                applyState(state);
            });
        });
    }

    void shutdown() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post(this::shutdown);
            return;
        }
        updateLocks(false);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        inForeground = false;
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App swiped away from recents: the page is gone, so stop the service.
        shutdown();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        updateLocks(false);
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        artworkExecutor.shutdownNow();
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
