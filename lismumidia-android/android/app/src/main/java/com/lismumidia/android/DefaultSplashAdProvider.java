package com.lismumidia.android;

import android.util.Log;

/**
 * 默认开屏广告兜底实现：不做任何真实广告展示，直接返回 NO_AD。
 *
 * 用途：
 * - 未配置真实广告平台 / 未申请到 AppId 与广告位时，作为安全默认值，
 *   保证 App 启动流程不受影响（开屏阶段直接放行到主界面）。
 * - 接入真实平台 SDK 前，作为可运行的基线。
 */
public class DefaultSplashAdProvider implements SplashAdProvider {

    private static final String TAG = "DefaultSplashAd";

    private ResultCallback pending;

    @Override
    public void init(String appId, String splashSlotId, long timeoutMs) {
        // 兜底实现无需初始化任何 SDK
    }

    @Override
    public void show(ResultCallback callback) {
        this.pending = callback;
        // 直接回调"无广告"，主界面正常启动
        postResult(Result.NO_AD);
    }

    @Override
    public void destroy() {
        if (pending != null) {
            Log.d(TAG, "destroy: pending callback cleared");
            pending = null;
        }
    }

    private void postResult(Result result) {
        ResultCallback cb = pending;
        pending = null;
        if (cb != null) {
            cb.onResult(result);
        }
    }
}
