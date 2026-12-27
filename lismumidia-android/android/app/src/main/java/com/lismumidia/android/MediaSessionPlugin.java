package com.lismumidia.android;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** JS ↔ Native 媒体会话桥：JS 更新状态，Native 通知栏按钮命令回传 JS */
@CapacitorPlugin(name = "MediaSessionPlugin")
public class MediaSessionPlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        MediaPlaybackService.setCommandListener((type, value) -> {
            JSObject payload = new JSObject();
            payload.put("type", type == null ? "toggle" : type);
            if (value != null) {
                payload.put("value", value);
            }
            notifyListeners("command", payload);
        });
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        JSObject snapshot = call.getObject("snapshot");
        if (snapshot == null) {
            call.reject("缺少播放状态快照");
            return;
        }
        MediaPlaybackService.updateSnapshot(snapshot);
        boolean playing = snapshot.optBoolean("playing", false);
        if (playing) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    // 首次播放时请求通知权限；拒绝时仍保持 App 内播放，不阻断出声
                    androidx.core.app.ActivityCompat.requestPermissions(getActivity(),
                            new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1005);
                    call.resolve();
                    return;
                }
                ContextCompat.startForegroundService(getContext(),
                        new android.content.Intent(getContext(), MediaPlaybackService.class));
            } catch (Exception ignored) {
                // 后台限制/权限拒绝时仍保持 App 内播放
            }
        }
        call.resolve();
    }
}
