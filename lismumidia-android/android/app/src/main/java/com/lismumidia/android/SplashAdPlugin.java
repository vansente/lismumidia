package com.lismumidia.android;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 开屏广告 Capacitor 插件。
 *
 * 职责：
 * - 向前端暴露 init / show / destroy 三个方法。
 * - 持有 SplashAdProvider（默认 DefaultSplashAdProvider，可切换为 MangoSplashAdProvider）。
 * - 稳妥性核心：show() 永远 resolve，不 reject、不抛异常。无论真实广告展示、
 *   无广告、加载失败还是超时，都以 { result: "showed" | "no_ad" } 返回，
 *   保证前端主界面一定能继续启动，不被广告卡死。
 *
 * 前端典型用法：
 *   const r = await SplashAd.show();   // r.result === "showed" | "no_ad"
 *   // 无论结果，直接渲染主界面
 *
 * 接入真实芒果 SDK 时，把 init 的 provider 传 "mango"，并先完成 MangoSplashAdProvider
 * 内标注的 TODO 即可，本插件逻辑无需改动。
 */
@CapacitorPlugin(name = "SplashAdPlugin")
public class SplashAdPlugin extends Plugin {

    private static final String TAG = "SplashAdPlugin";

    /** 单次开屏展示最大等待时长，超时按无广告放行，避免卡启动 */
    private static final long DEFAULT_TIMEOUT_MS = 3000L;

    private SplashAdProvider provider;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean initCalled;
    private boolean timeoutArmed;

    @PluginMethod
    public void init(PluginCall call) {
        String providerName = call.getString("provider", "default");
        String appId = call.getString("appId", "");
        String slotId = call.getString("slotId", "");
        long timeoutMs = call.getLong("timeoutMs", DEFAULT_TIMEOUT_MS);

        SplashAdProvider p = createProvider(providerName);
        p.init(appId, slotId, timeoutMs);
        this.provider = p;
        this.initCalled = true;
        Log.i(TAG, "init: provider=" + providerName + ", appId=" + appId
                + ", slotId=" + slotId + ", timeoutMs=" + timeoutMs);
    }

    @PluginMethod
    public void show(PluginCall call) {
        if (!initCalled || provider == null) {
            Log.w(TAG, "show: 未调用 init，按无广告放行");
            resolveResult(call, "no_ad");
            return;
        }
        if (timeoutArmed) {
            Log.w(TAG, "show: 上一次开屏尚未结束，按无广告放行");
            resolveResult(call, "no_ad");
            return;
        }

        this.timeoutArmed = true;
        final long timeoutMs = resolveTimeoutMs(call);

        // 超时兜底：到期仍无结果，强制按无广告放行，绝不卡启动
        mainHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                Log.w(TAG, "show: 超时(" + timeoutMs + "ms)未完成，按无广告放行");
                resolveResult(call, "no_ad");
            }
        }, timeoutMs);

        provider.show(new SplashAdProvider.ResultCallback() {
            @Override
            public void onResult(SplashAdProvider.Result result) {
                // 先撤掉超时，再据结果返回
                mainHandler.removeCallbacksAndMessages(null);
                timeoutArmed = false;
                boolean showed = result == SplashAdProvider.Result.SHOWED;
                Log.i(TAG, "show 完成: " + (showed ? "showed" : "no_ad"));
                resolveResult(call, showed ? "showed" : "no_ad");
            }
        });
    }

    @PluginMethod
    public void destroy(PluginCall call) {
        if (provider != null) {
            provider.destroy();
            provider = null;
        }
        initCalled = false;
        timeoutArmed = false;
        mainHandler.removeCallbacksAndMessages(null);
    }

    /** 资源释放由前端显式调用 destroy() 完成（当前 Capacitor 版本无 onPluginDestroy） */

    private SplashAdProvider createProvider(String name) {
        if ("mango".equalsIgnoreCase(name)) {
            return new MangoSplashAdProvider();
        }
        return new DefaultSplashAdProvider();
    }

    private long resolveTimeoutMs(PluginCall call) {
        try {
            long t = call.getLong("timeoutMs", DEFAULT_TIMEOUT_MS);
            return t > 0 ? t : DEFAULT_TIMEOUT_MS;
        } catch (Exception e) {
            return DEFAULT_TIMEOUT_MS;
        }
    }

    /** 统一 resolve（Capacitor 的 call.resolve 内部幂等，重复调用安全） */
    private void resolveResult(PluginCall call, String result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        ret.put("result", result);
        call.resolve(ret);
    }
}
