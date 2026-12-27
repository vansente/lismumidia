# lismumidia

Lismumidia 音乐播放器源代码仓库。

## 目录结构

- `music-player/` — PC 版（Electron + Vite + React）源代码
- `lismumidia-android/` — Android 版（Capacitor + React + TypeScript）源代码

## 说明

- 仓库仅包含源代码，构建产物（node_modules、dist、APK、Gradle/Electron 构建缓存）已通过 .gitignore 排除。
- Android 版原生插件（MushcCachePlugin、AudioProxyPlugin、MediaStorePlugin 等）位于 `lismumidia-android/android/app/src/main/java/com/lismumidia/android/`。
