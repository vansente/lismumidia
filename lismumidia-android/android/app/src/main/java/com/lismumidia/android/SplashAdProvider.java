package com.lismumidia.android;

/**
 * 开屏广告平台抽象接口。
 *
 * 把"具体接哪家广告联盟"与 Capacitor 插件解耦：插件只依赖本接口，
 * 将来切换/增加平台（如芒果联盟、ADmobile/Suyi）只需新增实现，不动插件逻辑。
 *
 * 设计约定（稳妥性核心）：
 * - show() 必须保证"不抛异常阻塞启动"。无论内部是真实 SDK 还是兜底，
 *   最终都要通过回调把结果交给插件；无广告/加载失败/超时一律回调 noAd。
 * - 实现类内部可同步或异步调用，但回调线程由实现负责切到主线程。
 */
public interface SplashAdProvider {

    /** 结果码 */
    enum Result {
        /** 正常展示并完成（用户点击或倒计时结束） */
        SHOWED,
        /** 无广告 / 加载失败 / 超时，应直接进入主界面 */
        NO_AD
    }

    /**
     * 初始化广告 SDK。
     *
     * @param appId       平台分配的 App ID
     * @param splashSlotId 开屏广告位 ID
     * @param timeoutMs   单次展示最大等待时长，超时按 NO_AD 处理
     */
    void init(String appId, String splashSlotId, long timeoutMs);

    /**
     * 请求并展示开屏广告。结果通过回调返回。
     * 实现必须保证：无论成功失败，最终都会调用一次回调，不会悬挂。
     */
    void show(ResultCallback callback);

    /** 释放资源（如移除广告 View、反注册监听） */
    void destroy();

    /** 开屏广告完成/无广告的结果回调，在主线程触发 */
    interface ResultCallback {
        void onResult(Result result);
    }
}
