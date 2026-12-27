# lismumidia 安卓版 产品需求文档（PRD）

> 文档版本：v1.0（新端移植 · 非增量迭代）
> 产品经理：许清楚（Xu）
> 文档语言：简体中文
> 关联项目：桌面版 `music-player`（Electron），安卓版 `lismumidia-android`（新建）

---

## 0. 项目信息

| 项目 | 内容 |
| --- | --- |
| 文档语言 | 简体中文 |
| 项目名称 | `lismumidia_android` |
| 技术形态 | Android 安装包（APK，debug 可安装），** Capacitor + WebView 复用 React 前端 ** |
| 推荐技术栈 | Capacitor + Android SDK + React 18 + TypeScript + MUI + Tailwind CSS + Zustand |
| 构建目标 | `lismumidia-android/app/build/outputs/apk/debug/app-debug.apk` |
| 构建命令 | `./gradlew assembleDebug` |
| 文档版本 | v1.0（新端移植 MVP） |
| 产品经理 | 许清楚（Xu） |

### 0.1 原始需求复述

用户原话：**"除了播放缓存这个功能，其他的生成安卓版本的安装包"**。即：把现有 Electron 桌面版 `lismumidia` 移植为安卓版并产出可安装的 APK，功能上以桌面版为基准，唯一明确剔除的是「播放缓存」。

### 0.2 已确认的关键决策（必须遵守）

1. **构建方式**：由主理人帮忙安装工具链（JDK21 + Android SDK cmdline-tools + Gradle）并尝试真实打包；本机当前无 Java / Gradle / Android SDK，Gradle 镜像可达。
2. **技术方案**：Capacitor + WebView 复用 React 前端；Node 主进程能力改造成 TS 层或 Capacitor 插件。
3. **功能范围**：核心播放 + 在线搜索 + 歌词。保留本地/在线播放、四平台搜索、歌词检索高亮、歌单收藏、迷你窗；去掉播放缓存、桌面歌词、系统托盘、榜单。

### 0.3 可行性依据（主理人技术诊断 · 务必纳入架构设计）

- 桌面版含 **201 个 TS/TSX 文件**、**约 130 处 Electron 专属 API**（`ipcRenderer` / `ipcMain` / `BrowserWindow` / `Tray` / `nativeImage`），重度依赖 Node 原生能力：`better-sqlite3`、`electron-store`、`fast-glob`、`music-metadata`、`node:crypto`，以及本地 HTTP 服务 `StreamProxyService`。**Electron 应用无法直接编译打包成 APK。**
- 因此安卓端**不是编译转换，而是基于现有 React 前端重写一层 Capacitor 适配层**：复用 renderer 的组件/页面/状态层（播放器 UI、搜索页、歌词视图、歌单、迷你播放条），用 Capacitor 插件替换 Electron IPC / 数据库 / 文件访问 / 网络代理。
- 好消息：桌面版 `renderer/src/api/index.ts` 已经是**统一 API 抽象层**（组件只调用 `api.*`，不直接碰 `window.electronAPI`），为替换后端实现提供了天然接缝——只要提供一套同契约的 Capacitor 实现，绝大部分 renderer 组件可零改动复用。

---

## 1. 产品目标

**一句话价值主张**：把桌面版 lismumidia 的「本地曲库 + 四平台在线搜索 + 歌词」核心听歌体验，原汁原味搬到安卓手机，产出可安装的 APK。

**产品目标（正交）**：

1. **核心体验等价**：安卓端具备与桌面版一致的核心播放能力（本地 + 在线）、四平台搜索、歌词检索高亮、歌单收藏、迷你播放条，用户学习成本为零。
2. **最大化复用**：以最小改动复用现有 React 前端资产（组件 / 页面 / store / 纯 TS 工具），仅新增一层 Capacitor 适配层与必要的原生插件，控制移植工作量与回归风险。
3. **可交付可安装**：在本机工具链条件下成功产出可安装的 `app-debug.apk`，满足「生成安卓版本安装包」的原始诉求。

---

## 2. 目标用户与使用场景

**目标用户**：现有桌面版 lismumidia 用户（希望在手机上延续同一套歌单/收藏与听歌习惯），以及安卓端的轻度音乐爱好者。

**典型场景**：

- **场景 A（本地收听）**：用户在手机上授权存储权限，扫描/导入本地音乐文件夹，建立曲库并播放。
- **场景 B（在线搜索）**：本地没有某首歌，用户输入关键词，从网易云 / QQ / 酷狗 / B 站四平台搜索结果中直接点播。
- **场景 C（看歌词）**：播放时打开歌词页，逐句高亮跟随进度；检索到多版本歌词时可手动挑选。
- **场景 D（整理歌单）**：创建歌单、收藏喜欢的歌曲、查看最近播放；通过底部迷你播放条随时控制播放。
- **场景 E（后台听歌）**：切到后台或锁屏，通过通知栏继续播放/切歌（媒体通知栏保留，见 FR-11）。

---

## 3. 用户故事

1. 作为**桌面版老用户**，我希望**在安卓端复用同一套播放器 UI 与歌单/收藏**，以便**无缝延续听歌习惯，不用重新适应**。
2. 作为**音乐爱好者**，我希望**按歌名/歌手在网易云、QQ、酷狗、B 站四平台搜索并直接播放**，以便**听到本地没有的歌曲**。
3. 作为**爱看歌词的用户**，我希望**播放时逐句高亮歌词，并在多版本时手动挑选**，以便**准确跟唱、匹配到我想要的那一版**。
4. 作为**喜欢整理的用户**，我希望**创建歌单、收藏歌曲、查看最近播放**，以便**按场景快速切换一批歌曲**。
5. 作为**边听边操作的用户**，我希望**有一个始终可见的迷你播放条和通知栏控制**，以便**随时播放/暂停/切歌而不必回到播放页**。

---

## 4. 功能范围总览

### 4.1 本期保留（P0/P1）

| 功能域 | 说明 |
| --- | --- |
| 本地曲库与播放 | 扫描/导入本地音频，元数据读取，播放/暂停/切歌/进度/音量/模式 |
| 在线播放 | 四平台音源解析后直接播放（在线 URL 直给 audio，取消本地代理） |
| 四平台搜索 | 网易云、QQ、酷狗、B 站公开搜索接口聚合 |
| 歌词检索与高亮 | 歌词检索、多候选挑选、逐句高亮/滚动、时间轴偏移 |
| 歌单与收藏 | 新建/重命名/删除歌单、收藏、最近播放、播放队列 |
| 迷你播放条 | App 内底部迷你播放条（默认）+ 系统悬浮窗（实验性，见 FR-10） |
| 通知栏播放控制 | 媒体通知栏播放/暂停/切歌（替代桌面托盘，见 FR-11） |
| 设置页 | 音源开关、主题、播放默认值等（裁剪桌面专属项） |

### 4.2 本期明确排除（用户/主理人已确认）

| 排除项 | 原因 |
| --- | --- |
| **播放缓存** | 用户明确要求去掉；安卓端不落盘缓存音频，在线流直接播放 |
| **桌面歌词悬浮窗** | 桌面专属透明置顶窗口，安卓无对应形态；保留 App 内歌词页 |
| **系统托盘** | 桌面专属；由安卓媒体通知栏承担后台控制职责 |
| **榜单 / 抖音热歌** | 本期功能范围外；`RecommendPage` / 榜单服务不进安卓版 |

> 说明：非功能层面的「桌面歌词样式设置」「全局快捷键」「开机自启」「背景天气特效」等桌面专属设置项，本期一并从设置页裁剪或隐藏，避免安卓端出现无效配置。

---

## 5. 需求池（P0/P1/P2）与验收标准

> 优先级：**P0 = 本期必须交付（MVP 核心）**；**P1 = 本期尽量交付**；**P2 = 可延后**。
> 每条含唯一编号与可验证验收标准（AC）。

### 5.1 核心播放（本地 + 在线）

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-01 | 本地曲库扫描与导入 | P0 | `api.library.*` 改由 Capacitor Filesystem/MediaStore 实现，需存储权限；复用 `LibraryScanner` 的文件匹配逻辑为 TS 层 |
| FR-02 | 元数据读取 | P0 | 复用 `music-metadata` 逻辑移植为 TS 层（纯 JS 可在 WebView 运行）或 Capacitor 插件；标签缺失用文件名兜底 |
| FR-03 | 基础播放控制 | P0 | 复用 `useAudioPlayer.ts` + `PlayerBar`；Web Audio 均衡器在 WebView 内保留（若兼容） |
| FR-04 | 播放模式 | P0 | 复用 `playerStore`（sequence/single-loop/list-loop/random） |
| FR-05 | 在线音源解析与播放 | P0 | `api.source.resolve` 改由 Capacitor Http 原生请求解析；**取消 StreamProxyService**，直接把 http(s) URL 交给 `audio.src` |
| FR-06 | 播放队列 | P0 | 复用 `playerStore.queue` 与 `QueuePanel` |

**验收标准**：

- **AC-1.1**：授予存储权限后，扫描指定目录能建立曲库，列表显示标题/歌手/时长；冷启动曲库加载不阻塞 UI。
- **AC-1.2**：本地歌曲点击可播放，播放/暂停/上一曲/下一曲/进度拖动/音量/四种播放模式均生效。
- **AC-1.3**：在线歌曲（四平台任一）解析后能出声；播放 URL 为 http(s) 直链时 WebView 不报混合内容错误；不依赖本地代理服务。
- **AC-1.4**：切歌不出现「搜得到放不出声」或无声但进度走动；解析失败给出中文 Toast 提示，不崩溃。

### 5.2 四平台搜索

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-07 | 网易云搜索 | P0 | 复用 `NeteaseSearchSource` TS 逻辑，HTTP 走 Capacitor Http 绕 CORS |
| FR-08 | QQ 音乐搜索 | P0 | 复用 `QQSource`，同上（只读公开搜索接口） |
| FR-09 | 酷狗音乐搜索 | P0 | 复用 `KugouSource`，同上（只读公开搜索接口） |
| FR-10 | B 站音源搜索/解析 | P0 | 复用 `BilibiliSource`，关键词搜索 + BV 号/链接解析；Cookie 可选、仅本机保存 |

**验收标准**：

- **AC-2.1**：在搜索页输入关键词，四个平台均有结果返回（单平台失败不影响其他平台，静默降级）。
- **AC-2.2**：结果展示标题/歌手/时长/来源，点击可直接播放（在线播放链路见 AC-1.3）。
- **AC-2.3**：所有请求经 Capacitor Http 原生层发出，不因 WebView CORS 策略失败；接口变更/超时给出明确错误提示而非崩溃。
- **AC-2.4**：只读公开接口，不涉及 VIP / 签名破解；B 站 SESSDATA 若需用户提供，仅保存在本机 Preferences。

### 5.3 歌词检索与高亮

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-11 | 歌词获取 | P0 | 复用 `LyricService` 逻辑为 TS 层，HTTP 走 Capacitor Http；本地同名 `.lrc` + 在线公开接口 |
| FR-12 | 多候选挑选 | P1 | 复用 `LyricCandidateDialog` + `useLyrics`；候选检索经 Capacitor Http |
| FR-13 | 逐句高亮/滚动 | P0 | 复用 `LyricView.tsx` + `lrcParser.ts` + `getActiveLyricIndex`（App 内歌词页，非桌面歌词窗） |

**验收标准**：

- **AC-3.1**：播放时歌词页逐句高亮，高亮跟随 `audio.currentTime`；拖动进度后 ≤300ms 内高亮同步到位。
- **AC-3.2**：无本地歌词时按歌名/歌手检索在线歌词；检索到多版本时弹出候选供用户挑选（P1）。
- **AC-3.3**：歌词缓存使用 Preferences（内存/轻量键值），**不落磁盘缓存文件**；无匹配时显示「暂无歌词」占位。
- **AC-3.4**：时间轴偏移（offsetMs）生效；切歌后歌词索引正确重置，不残留上一首高亮。

### 5.4 歌单与收藏

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-14 | 歌单 CRUD | P0 | `api.playlist.*` 改由 Capacitor Preferences 实现（替换 better-sqlite3）；复用 `PlaylistPanel` |
| FR-15 | 收藏（我喜欢） | P0 | 复用 `favorites` 逻辑 + `FavoritesPage`，快照存 Preferences |
| FR-16 | 最近播放 | P1 | 复用 `PlayHistoryItem` 快照逻辑，存 Preferences |
| FR-17 | 播放队列持久化 | P1 | `saveQueue` 存 Preferences，重启恢复 |

**验收标准**：

- **AC-4.1**：可新建/重命名/删除歌单（系统歌单「我喜欢/最近播放」不可删），歌曲可加入/移出歌单。
- **AC-4.2**：收藏/取消收藏即时生效；网络歌曲在歌单/收藏中能完整还原标题/歌手/音源并可重新 resolve 播放（依赖 song 快照，见 §8）。
- **AC-4.3**：应用退出重启后，歌单、收藏、最近播放、队列、音量/模式等设置均从 Preferences 恢复，不丢失。
- **AC-4.4**：数据量在 Preferences 合理范围内（歌单/收藏/设置/历史均为小数据），无 SQLite 依赖。

### 5.5 迷你播放条与通知栏

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-18 | App 内迷你播放条 | P0 | 复用 `MiniControlBar` 控件，改造为 App 内底部常驻条（不依赖多窗口） |
| FR-19 | 系统悬浮窗（迷你窗） | P2 | **实验性**：SYSTEM_ALERT_WINDOW 权限，默认关闭；真机不可测，建议本期不默认启用 |
| FR-20 | 媒体通知栏控制 | P1 | 通知栏常驻播放/暂停/上一曲/下一曲；媒体会话 MediaSession（替代托盘） |

**验收标准**：

- **AC-5.1**：任意页面底部可见迷你播放条，显示封面/歌名/当前状态，点击播放/暂停/切歌生效，点击进入播放页。
- **AC-5.2**（P1）：播放时在安卓通知栏显示歌曲信息与播放控制按钮；点击可唤回 App。
- **AC-5.3**（P2）：系统悬浮窗默认关闭；若开启需引导用户授予悬浮窗权限，权限被拒时优雅降级为 App 内迷你条，不崩溃。

### 5.6 设置与主题

| 编号 | 功能 | 优先级 | 安卓端落地方式 |
| --- | --- | --- | --- |
| FR-21 | 设置页（裁剪版） | P1 | 复用 `SettingsDialog`，保留音源开关/主题/播放默认值；裁剪桌面专属项 |
| FR-22 | 数据导入导出 | P1 | 歌单/收藏 JSON 导入导出（见 §8） |

**验收标准**：

- **AC-6.1**：设置页不出现无效桌面项（桌面歌词样式、全局快捷键、开机自启、托盘、缓存目录等已隐藏）。
- **AC-6.2**：音源开关、主题切换即时生效并持久化。
- **AC-6.3**（P1）：可导出歌单/收藏为 JSON 文件，并可重新导入还原（见 §8）。

---

## 6. 复用策略与受影响代码面

### 6.1 renderer 层：直接复用（无改动或极小改动）

> 这些文件不含 Electron API，纯 UI / store / 工具，Web View 内可直接运行。

| 类别 | 文件（相对 `src/renderer/src/`） | 说明 |
| --- | --- | --- |
| 状态层 | `store/*.ts`（library / lyric / player / playlist / search / settings / weather 七个 store） | Zustand 纯状态逻辑，零改动复用 |
| 工具层 | `utils/*.ts`（format / lrcParser / playback / searchUtils / shuffle / recommendData / defaultSettings 等） | 纯函数，零改动复用 |
| 播放器控件 | `components/player/*`（PlayerBar / ProgressBar / VolumeControl）、`components/nowplaying/*` | 复用 UI |
| 通用组件 | `components/common/*`（ConfirmDialog / EmptyState / ToastHost 等）、`components/library/{SongList,SongRow,SongContextMenu}`、`components/playlist/{PlaylistPanel,QueuePanel}` | 复用 UI |
| 歌词视图 | `components/lyric/LyricView.tsx`、`LyricCandidateDialog.tsx` | **复用 App 内歌词页**，桌面歌词窗不复用 |
| 页面 | `pages/{LibraryPage,FavoritesPage,PlaylistPage,GlobalSearchPage,PlaybackPage,OnlineSourcesPage,NetworkPage,BilibiliPage}.tsx` | 搜索/曲库/播放/歌单页复用；`RecommendPage` 不进安卓版 |
| 主题/样式 | `theme.ts`、`themeTokens.ts`、`index.css` | 复用 MUI + Tailwind 主题 |
| 核心逻辑 | `hooks/useAudioPlayer.ts`、`hooks/useLyrics.ts` | 复用，需小幅适配（去 IPC/缓存回退、URL 直给） |
| 共享层 | `src/shared/**`（types / utils / config 全部，如音源 TS 逻辑、lrc、shuffle、settings 合并、audioLevel） | 大量纯 TS 可直接复用 |

### 6.2 需写 Capacitor 适配层（核心工作量）

| 桌面实现 | 安卓替换方案 | 落点 |
| --- | --- | --- |
| `renderer/src/api/index.ts` 的 `window.electronAPI` 桥 | **保持 `api.*` 契约不变**，新增 Capacitor 实现作为后端；组件零改动 | 新增 `api/capacitor.ts`（或等价模块），按环境切换后端 |
| Electron IPC（约 130 处） | Capacitor 统一 API 适配层（单一 `api.ts` 抽象：桌面走 `ipcRenderer`，安卓走 Capacitor Plugins） | 封装所有 `api.library/source/playlist/lyric/settings/cache/mini` 方法 |
| `better-sqlite3` / `electron-store` | Capacitor Preferences（歌单/收藏/设置/历史/队列，小数据够用） | Preferences 封装 |
| 本地 `StreamProxyService`（HTTP 代理） | **取消**：直接给 `audio.src` 传 http(s) URL；CORS 用 Capacitor Http 绕过 | `useAudioPlayer` 适配 + Http 插件 |
| 音源解析（网易云/QQ/酷狗/B站） | Capacitor Http 原生层请求，复用现有 TS 解析逻辑 | `api.source.*` + Http 插件 |
| 本地曲库扫描 / `fast-glob` / `music-metadata` | Capacitor Filesystem / MediaStore（需存储权限）+ TS 元数据层 | `api.library.*` + Filesystem 插件 |
| 歌词检索 / 缓存 | Capacitor Http + Preferences（去磁盘缓存） | `api.lyric.*` |
| 多窗口（`?window=mini/lyric`） | 单 WebView + App 内迷你条；通知栏承担后台控制 | `App.tsx` 分流逻辑简化 |

### 6.3 桌面专属组件：不进安卓版

| 文件 / 模块 | 原因 |
| --- | --- |
| `components/layout/TitleBar.tsx` | 自绘标题栏（最小化/最大化/关闭），安卓用系统状态栏 |
| `components/lyric/DesktopLyricApp.tsx`、`hooks/useLyricDrag.ts` | 桌面歌词悬浮窗，本期排除 |
| `components/mini/MiniPlayerApp.tsx` | 独立迷你窗口（多窗口形态），改为 App 内迷你条 / 通知栏 |
| `pages/RecommendPage.tsx`、`main/services/{RankingService,DouyinHotPoolService}.ts` | 榜单/抖音热歌，本期排除 |
| `main/ipc/*`、`main/windows/*`、`preload/index.ts` | Electron 主进程与 IPC 桥，安卓端无对应形态 |
| `main/services/{DatabaseService,AudioCacheService,StreamProxyService,TrayService,ShortcutService}.ts` | 分别被 Preferences / 取消缓存 / 直连 URL / 通知栏 / 无全局快捷键替代 |
| `main/utils/http.ts`、`node:crypto` 依赖 | 改由 Capacitor Http + Web Crypto/TS 工具替代 |

> `main/services/{SourceManager,LyricService,LibraryScanner,MetadataService,PlaylistService,SettingsService}.ts` 及其 `main/sources/*`：**业务逻辑移植为 TS 层**（去掉 Node/Electron 依赖，HTTP 改 Capacitor Http，存储改 Preferences），不是直接复用也不是完全丢弃。

### 6.4 受影响代码面汇总

- 新增：`lismumidia-android/` 整个 Capacitor 工程（含 `android/` 原生壳、`capacitor.config.ts`、`src/` 前端适配层）。
- 复用：桌面版 `src/renderer/src/**` 与 `src/shared/**` 的大部分文件（拷贝至新工程）。
- 重写：`api` 层、主进程 services 的 Node 依赖部分。
- 裁剪：桌面专属组件与设置项。

---

## 7. 安卓技术方案

### 7.1 架构分层

```
┌─────────────────────────────────────────────┐
│  React 前端（复用 renderer + shared）        │  ← 组件/页面/store/纯TS工具
├─────────────────────────────────────────────┤
│  api.* 统一抽象层（契约不变）                 │  ← 环境切换：桌面 ipcRenderer / 安卓 Capacitor
├─────────────────────────────────────────────┤
│  Capacitor 适配层 / 插件                     │  ← Preferences / Http / Filesystem / Network / 通知
├─────────────────────────────────────────────┤
│  Android 原生壳（WebView + 权限 + Manifest）  │
└─────────────────────────────────────────────┘
```

### 7.2 Capacitor 插件选型

| 能力 | 插件 / 方案 | 说明 |
| --- | --- | --- |
| 核心运行时 | `@capacitor/core`、`@capacitor/android`、`@capacitor/cli` | 版本以主理人确认/npm 实际可安装版本为准 |
| 键值持久化 | `@capacitor/preferences` | 替代 electron-store + better-sqlite3（歌单/收藏/设置/历史/队列） |
| HTTP 请求 | Capacitor Http（`CapacitorHttp`，随 core 提供） | 原生层请求，绕过 WebView CORS，用于音源解析/歌词/搜索 |
| 文件系统 | `@capacitor/filesystem`（+ MediaStore 读取） | 本地曲库扫描/导入，需存储权限 |
| 网络状态 | `@capacitor/network` | 判断网络可用性，优化离线提示（可选 P1） |
| 通知栏播放控制 | `@capacitor/local-notifications` 或自定义原生 MediaSession 插件 | 替代系统托盘，媒体通知栏常驻控制 |
| 系统悬浮窗（P2） | 自定义原生插件 / `SYSTEM_ALERT_WINDOW` | 实验性，默认关闭 |

### 7.3 权限清单与 AndroidManifest 配置

| 权限 | 用途 | 必要性 |
| --- | --- | --- |
| `android.permission.INTERNET` | 四平台搜索、在线播放、歌词检索 | 必需 |
| `android.permission.ACCESS_NETWORK_STATE` | 网络状态判断 | 建议 |
| `android.permission.READ_MEDIA_AUDIO`（Android 13+）/ `READ_EXTERNAL_STORAGE`（旧版） | 本地曲库扫描 | 必需（本地播放） |
| `android.permission.POST_NOTIFICATIONS`（Android 13+） | 通知栏播放控制 | P1（通知栏功能） |
| `android.permission.FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | 后台媒体播放服务 | P1（后台播放） |
| `android.permission.WAKE_LOCK` | 播放时防止 CPU 休眠（可选） | 可选 |
| `android.permission.SYSTEM_ALERT_WINDOW` | 系统悬浮窗（迷你窗） | P2（实验性，默认关闭） |

**Manifest 配置要点**：

- `application` 内配置 `android:usesCleartextTraffic` 视音源协议而定（优先 https；若含 http 源需评估网络安全策略）。
- WebView 需允许媒体播放：`setMediaPlaybackRequiresUserGesture(false)`（否则无手势自动播放被拦截，见 §10 风险）。
- Capacitor 官方模板已含 `capacitor.config.ts`、`MainActivity.java`、自定义 scheme，基于此扩展。
- 目标 SDK / 最低 SDK 版本以本机 Android SDK 可安装组件为准（建议 targetSdk 兼容 Android 13+ 权限模型）。

### 7.4 APK 构建流程

1. 安装工具链：JDK21、Android SDK cmdline-tools、platform-tools、对应 API level、Gradle（主理人后台进行中）。
2. `npm install` 安装 Capacitor 与前端依赖（复用桌面版 `package.json` 中 React/MUI/Tailwind/Zustand 版本）。
3. `npx cap add android` 生成原生壳，配置权限与 Manifest。
4. `npm run build` 产出 Web 资源 → `npx cap sync android` 同步。
5. `cd android && ./gradlew assembleDebug`。
6. 校验产物：`app/build/outputs/apk/debug/app-debug.apk` 存在且可安装（签名：debug 默认签名）。

---

## 8. 数据迁移策略

**结论**：桌面版用 `better-sqlite3` + `electron-store`（本地文件），安卓端用 Capacitor Preferences，两者格式不同，**不做自动直读迁移**。

**本期方案（P1）**：提供 **JSON 导入导出**作为跨端桥接：

- 导出：把歌单（含 song 快照）、收藏、最近播放、队列导出为结构化 JSON 文件。
- 导入：安卓端读取该文件，写入 Preferences，还原歌单/收藏/播放（网络歌曲依 song 快照重新 resolve）。
- 格式：复用桌面版已有的 song/playlist/history 模型（`src/shared/types/models.ts` 中的 `Song` / `Playlist` / `PlayHistoryItem`），保证两端结构一致。

**若时间不足**：本轮可明确不做数据迁移，仅在设置页说明「安卓端为独立曲库，需重新建立」；歌单/收藏的 JSON 导入导出顺延至 P2。**建议至少保留导出能力**，以降低老用户流失。

> 关键点：`Song` 快照（title/artist/album/source/sourceId + 各平台 id）必须持久化，否则网络歌曲在歌单/收藏中会因 id 变化变成空列表（桌面版已有此教训，见 `models.ts` 注释）。

---

## 9. 非功能需求

### 9.1 性能

- 冷启动 ≤ 5 秒（WebView 加载）；曲库扫描不阻塞 UI，有进度反馈。
- 大曲库列表使用虚拟列表（复用 `react-window`），滚动流畅。
- 播放启动延迟低，切歌无明显卡顿。

### 9.2 兼容性

- 目标产物：debug APK（可安装到 Android 真机/模拟器）。
- 音频格式：mp3/flac/m4a/wav/ogg 等主流格式，取决于系统解码能力。
- 屏幕适配：手机竖屏为主，兼顾平板/横屏；深色主题为主。

### 9.3 稳定性与合规

- 播放/切歌/搜索/歌词高频操作不崩溃；网络异常有中文提示并降级。
- 应用数据（歌单/收藏/设置）持久化，异常退出不丢失。
- **合规红线**：只读公开音源接口，不碰 VIP / 签名破解（沿用桌面版红线）；Cookie 仅本机保存不上传。

---

## 10. 风险与缓解

| 风险 | 影响 | 缓解措施 |
| --- | --- | --- |
| **WebView 音频播放限制**（无手势自动播放被拦截、后台播放被杀） | 在线/自动播放失败 | 配置 `setMediaPlaybackRequiresUserGesture(false)`；播放控制绑定用户手势；后台播放用前台服务 + 媒体会话 |
| **混合内容 / CORS** | 在线音频放不出、搜索失败 | 音源/歌词请求走 Capacitor Http 原生层；音频 URL 直给 `audio.src`（避免 file:// 与 http 混用）；优先 https 源 |
| **原生插件兼容性**（Capacitor 9.x 插件与 Android SDK 版本匹配） | 编译/运行失败 | 固定插件版本组合；`npx cap sync` 后逐插件验证；优先官方插件 |
| **真机无法实测**（主理人仅能构建 APK，无法验证播放/权限/通知栏） | 运行时问题无法当场闭环 | 以「构建成功 + 静态审查 + 桌面版逻辑等价」为验收基线；在文档标注需真机复测项（权限、播放、通知栏、悬浮窗）；交付后由用户真机验证 |
| **首次构建可能失败需迭代** | 交付延期 | 分阶段验证：先跑通 Capacitor 空壳 APK → 再接入前端资源 → 再逐步接插件；每步留存可回滚产物 |
| **Node 原生依赖不可用于 WebView**（better-sqlite3 / music-metadata / node:crypto） | 移植阻塞 | 全部替换为 Preferences / TS 实现 / Web Crypto |
| **工具链安装不确定性**（本机无 JDK/SDK/Gradle） | 无法打包 | 主理人后台下载中；Gradle 镜像可达；必要时用国内镜像加速 SDK |
| **数据不迁移导致老用户体验断层** | 用户流失 | 提供 JSON 导入导出（P1），至少保留导出 |

---

## 11. 待确认问题（Open Questions）

1. **迷你窗默认值（需产品拍板）**：建议默认采用 **App 内迷你播放条**（零权限、稳定、可测），系统悬浮窗作为 P2 实验性功能默认关闭（SYSTEM_ALERT_WINDOW 权限在 Android 10+ 限制严格且需引导用户到设置页开启，真机不可测）。是否认可此默认值？
2. **Capacitor 版本**：主理人给定 9.2.0，请以 npm 实际可安装版本为准；若该主版本不存在或插件不兼容，是否允许回退到最新稳定版？
3. **本地曲库扫描方式**：用 Capacitor Filesystem 遍历，还是接 Android MediaStore（更符合分区存储规范、无需 READ_EXTERNAL_STORAGE）？建议优先 MediaStore + Filesystem 兜底。
4. **后台播放形态**：本期是否做前台服务 + 媒体会话（P1），还是仅 App 内播放（切后台即暂停）？建议做前台服务以支持「后台听歌」。
5. **数据迁移范围**：JSON 导入导出本期做（P1）还是顺延（P2）？至少保留导出？
6. **均衡器 / 律动动画**：Web Audio 在 Android WebView 的兼容性需实测；若不稳定，是否允许本期关闭 EQ 与律动动画（保留基础播放）？
7. **B 站解析 Cookie**：是否需要用户提供 SESSDATA？若公开接口已足够则不强求。
8. **release 签名**：本期仅产出 debug APK 是否满足「安装包」诉求，还是需配置 release 签名产出正式包？

> 说明：以上开放问题不阻断 MVP 主体开发；除第 1、2 项需尽快拍板外，其余可在架构/实现阶段与用户、架构师确认后定稿。

---

## 12. 交付清单（Definition of Done）

- [ ] `lismumidia-android/docs/PRD-ANDROID.md` 已产出（本文档）。
- [ ] Capacitor 工程骨架 + Android 原生壳就绪，权限与 Manifest 配置完成。
- [ ] renderer/shared 复用文件同步至新工程，api 层 Capacitor 实现完成。
- [ ] P0 功能（本地+在线播放、四平台搜索、歌词高亮、歌单收藏、App 内迷你条）可用。
- [ ] `./gradlew assembleDebug` 构建成功，产出 `app/build/outputs/apk/debug/app-debug.apk`。
- [ ] 交付时标注需真机复测项（权限、播放、通知栏、悬浮窗）。
