package com.lismumidia.android;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

/**
 * Capacitor 宿主 Activity。
 * 出声红线：关闭 WebView 用户手势播放限制，保证自动切歌/通知栏命令可出声。
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 注册自定义原生插件（须在 Bridge 构建前加入 initialPlugins）
        initialPlugins.add(MediaStorePlugin.class);
        initialPlugins.add(MediaSessionPlugin.class);
        initialPlugins.add(AudioProxyPlugin.class);
        initialPlugins.add(MushcCachePlugin.class);
        initialPlugins.add(SplashAdPlugin.class);
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(true);
            settings.setAllowContentAccess(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
    }
}
