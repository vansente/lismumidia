package com.lismumidia.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import com.getcapacitor.JSObject;

/** 前台媒体播放服务：媒体通知栏显示歌曲信息与播放控制，替代桌面托盘（P1） */
public class MediaPlaybackService extends Service {

    public static final String ACTION_PLAY_PAUSE = "com.lismumidia.android.action.PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.lismumidia.android.action.NEXT";
    public static final String ACTION_PREV = "com.lismumidia.android.action.PREV";
    public static final String ACTION_STOP = "com.lismumidia.android.action.STOP";

    private static final String CHANNEL_ID = "lismumidia_playback";
    private static final int NOTIFICATION_ID = 1001;

    /** 通知栏命令回调：由 MediaSessionPlugin 注册，最终通知 JS audioController */
    public interface CommandListener {
        void onCommand(String type, Double value);
    }

    private static CommandListener commandListener;
    private static JSObject lastSnapshot;

    public static void setCommandListener(CommandListener listener) {
        commandListener = listener;
    }

    private MediaSessionCompat mediaSession;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        mediaSession = new MediaSessionCompat(this, "lismumidia");
        mediaSession.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                emit("toggle", null);
            }

            @Override
            public void onPause() {
                emit("toggle", null);
            }

            @Override
            public void onSkipToNext() {
                emit("next", null);
            }

            @Override
            public void onSkipToPrevious() {
                emit("prev", null);
            }

            @Override
            public void onStop() {
                emit("stop", null);
            }
        });
        mediaSession.setActive(true);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "lismumidia 播放控制", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("后台音乐播放控制");
        manager.createNotificationChannel(channel);
    }

    /** JS → Native 同步播放器状态，并刷新通知栏 */
    public static void updateSnapshot(JSObject snapshot) {
        lastSnapshot = snapshot;
        MediaPlaybackService instance = InstanceHolder.instance;
        if (instance != null && instance.mediaSession != null) {
            instance.refreshNotification();
        }
    }

    private static final class InstanceHolder {
        private static MediaPlaybackService instance;

        static void set(MediaPlaybackService service) {
            instance = service;
        }

        static void clear(MediaPlaybackService service) {
            if (instance == service) {
                instance = null;
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        InstanceHolder.set(this);
        if (intent != null && intent.getAction() != null) {
            switch (intent.getAction()) {
                case ACTION_PLAY_PAUSE: emit("toggle", null); break;
                case ACTION_NEXT: emit("next", null); break;
                case ACTION_PREV: emit("prev", null); break;
                case ACTION_STOP: emit("stop", null); break;
                default: break;
            }
        }
        startForeground(NOTIFICATION_ID, buildNotification());
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        InstanceHolder.clear(this);
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static void emit(String type, Double value) {
        if (commandListener != null) {
            commandListener.onCommand(type, value);
        }
    }

    private void refreshNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private String snapshotString(String key, String fallback) {
        if (lastSnapshot == null) {
            return fallback;
        }
        String value = lastSnapshot.optString(key, fallback);
        return value == null || value.isEmpty() ? fallback : value;
    }

    private boolean isPlaying() {
        return lastSnapshot != null && lastSnapshot.optBoolean("playing", false);
    }

    private long numberValue(String key, long fallback) {
        if (lastSnapshot == null) {
            return fallback;
        }
        Object value = lastSnapshot.opt(key);
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        return fallback;
    }

    private Notification buildNotification() {
        String title = snapshotString("title", "lismumidia");
        String artist = snapshotString("artist", "准备播放");
        long duration = numberValue("duration", 0L);
        long position = numberValue("progress", 0L);
        boolean playing = isPlaying();

        MediaMetadataCompat metadata = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration)
                .build();
        if (mediaSession != null) {
            mediaSession.setMetadata(metadata);
            long actions = PlaybackStateCompat.ACTION_PLAY_PAUSE
                    | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                    | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackStateCompat.ACTION_STOP;
            PlaybackStateCompat state = new PlaybackStateCompat.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                            position, 1.0f)
                    .build();
            mediaSession.setPlaybackState(state);
        }

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openApp, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title)
                .setContentText(artist)
                .setOnlyAlertOnce(true)
                .setOngoing(playing)
                .setContentIntent(contentIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession == null ? null : mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        builder.addAction(R.drawable.ic_prev, "上一曲", actionIntent(ACTION_PREV, 2));
        builder.addAction(playing ? R.drawable.ic_pause : R.drawable.ic_play,
                playing ? "暂停" : "播放", actionIntent(ACTION_PLAY_PAUSE, 3));
        builder.addAction(R.drawable.ic_next, "下一曲", actionIntent(ACTION_NEXT, 4));
        return builder.build();
    }

    private PendingIntent actionIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, requestCode, intent, flags);
    }
}
