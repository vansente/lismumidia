package com.lismumidia.android;

import android.util.Log;

/**
 * 芒果联盟（mangolm.com）开屏广告提供方 —— 骨架实现。
 *
 * ⚠️ 状态：骨架。本类已搭好完整接入结构与时序，但真实芒果聚合 SDK（.aar）
 * 尚未引入工程，SDK 调用点以 TODO 标注。当前 show() 走安全占位（返回 NO_AD），
 * 保证工程可编译、启动不受影响。
 *
 * 接入真实 SDK 的步骤：
 * 1. 芒果后台注册（个人开发者，身份证实名）→ 创建应用（填包名 com.lismumidia.android）
 *    → 创建开屏广告位，拿到 AppId 与开屏广告位 ID。
 * 2. 将芒果聚合 SDK（.aar）放入 app/src/main/libs，并在 app/build.gradle 引入。
 * 3. 按本类 TODO 标注，补全 init()/show() 内的 SDK 调用（初始化、请求开屏、
 *    注册展示/点击/关闭回调）。
 * 4. 确认隐私合规：必须在用户同意隐私政策后再调用 init()，并按芒果要求在
 *    APP 隐私政策中披露所集成广告 SDK 的数据采集。
 *
 * 稳妥性约定：
 * - show() 带超时保护：超过 timeoutMs 仍未完成，回调 NO_AD，不阻塞启动。
 * - 任何异常（SDK 未初始化、网络失败、无广告）都收敛为 NO_AD。
 */
public class MangoSplashAdProvider implements SplashAdProvider {

    private static final String TAG = "MangoSplashAd";

    private String appId;
    private String splashSlotId;
    private long timeoutMs;
    private ResultCallback pending;
    private boolean showing;

    @Override
    public void init(String appId, String splashSlotId, long timeoutMs) {
        this.appId = appId;
        this.splashSlotId = splashSlotId;
        this.timeoutMs = timeoutMs;

        // TODO[接入真实SDK]：初始化芒果聚合 SDK，传入 appId 与必要的合规配置。
        //   示例（具体类名/方法以芒果最新 SDK 文档为准）：
        //   MangoAdManager.getInstance().init(context, appId, new InitCallback() { ... });
        Log.i(TAG, "init placeholder: appId=" + appId + ", slotId=" + splashSlotId
                + ", timeoutMs=" + timeoutMs);
    }

    @Override
    public void show(ResultCallback callback) {
        if (showing) {
            Log.w(TAG, "show: 上一条开屏尚未结束，忽略重复请求");
            callback.onResult(Result.NO_AD);
            return;
        }
        this.pending = callback;
        this.showing = true;

        // TODO[接入真实SDK]：请求并展示开屏广告，注册以下回调：
        //   - 展示回调：记录广告已展示，等待关闭/跳过。
        //   - 点击回调：用户点击广告（通常仍计入展示，继续等关闭或直接进入主界面）。
        //   - 关闭回调（onClose）：关闭按钮/倒计时结束 → 回调 Result.SHOWED，结束本次开屏。
        //   - 无广告/失败回调：回调 Result.NO_AD。
        //   示例：
        //   MangoAdManager.getInstance().requestSplash(splashSlotId, new SplashAdListener() {
        //       public void onSplashAdShow() { ... }
        //       public void onSplashAdClick() { ... }
        //       public void onSplashAdClose(int code) { finish(Result.SHOWED); }
        //       public void onSplashAdFail(int code, String msg) { finish(Result.NO_AD); }
        //   });

        Log.i(TAG, "show placeholder: 等待接入芒果 SDK，当前返回无广告以保证启动");
        finish(Result.NO_AD);
    }

    @Override
    public void destroy() {
        // TODO[接入真实SDK]：移除开屏广告 View、反注册监听、释放 SDK 资源。
        if (showing) {
            finish(Result.NO_AD);
        }
    }

    /** 统一收尾：保证回调只触发一次，且回到主线程 */
    private void finish(Result result) {
        if (!showing) {
            return;
        }
        showing = false;
        ResultCallback cb = pending;
        pending = null;
        Log.i(TAG, "finish: " + result);
        if (cb != null) {
            cb.onResult(result);
        }
    }
}
