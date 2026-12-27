# lismumidia 安卓版 系统架构设计 + 任务分解

> 文档版本：v1.0（新端移植 · 架构定稿）
> 架构师：高见远（Gao）
> 上游文档：`docs/PRD-ANDROID.md`（许清楚 / Xu，v1.0，13 章）
> 参考工程：`music-player`（Electron 桌面版，201 个 TS/TSX 文件）
> 目标工程：`lismumidia-android`（新建，Capacitor + WebView）
> 目标产物：`lismumidia-android/app/build/outputs/apk/debug/app-debug.apk`
> 文档语言：简体中文

---

## 阅读指引

本文分两部分：**Part A 系统设计**（实现方案、文件清单、数据结构与接口、调用流程、待明确事项）与 **Part B 任务分解**（依赖包、任务列表、共享知识、任务依赖图）。配套 Mermaid 源文件：`docs/class-diagram.mermaid`、`docs/sequence-diagram.mermaid`。

架构设计严格遵守主理人裁决：

- **迷你窗**：默认 App 内迷你播放条（零权限、可测）；系统悬浮窗 `SYSTEM_ALERT_WINDOW` 列 P2，**不进 MVP**、**不写入 Manifest**。
- **Capacitor 版本**：以 npm 实际可安装版本为准，必要时回退最新稳定版；PRD 的 `9.2.0` 仅参考。
- **存储**：MediaStore + Filesystem 兜底扫描；Preferences 替代 SQLite/electron-store。
- **后台**：前台服务 + 媒体会话（P1）；debug 签名先出可装 APK。
- **数据**：P1 提供 JSON 导入导出，**必须保留 song 快照**。
- **出声红线**：安卓端不接入 Web Audio EQ；取消本地 StreamProxy，audio.src 直连 http(s) 直链；Capacitor Http 绕过 WebView CORS；频谱动画降级为静态/简化条。
- **合规**：只读公开音源接口，不碰 VIP / 签名破解；Cookie 仅本机保存。

---

# Part A · 系统设计

## 1. 实现方案与框架选型

### 1.1 核心判断：这是"同一产品的新端"，不是"编译转换"

必须先厘清一个根本问题：**Electron 应用无法被编译/打包成 APK**。桌面版的运行时是「Chromium + Node 主进程」，其能力由一批 Node 原生模块与 Electron API 提供：

| 桌面版依赖 | 形态 | 为何无法在 Android WebView 运行 |
| --- | --- | --- |
| `better-sqlite3` | C++ 原生插件 | 需 Node ABI 编译，WebView 无 Node 运行时 |
| `electron-store` / `fast-glob` / `music-metadata` | Node fs 模块 | 依赖 `node:fs` / `node:path` |
| `node:crypto`（`randomUUID`） | Node 内置 | WebView 无 `node:` 命名空间 |
| `BrowserWindow` / `Tray` / `nativeImage` / `ipcMain` / `ipcRenderer` | Electron 主进程 API | Android 无对应形态 |
| `StreamProxyService`（本地 HTTP 服务） | Node `http` 服务 | WebView 内不能起本地服务器 |

桌面版约 **130 处** Electron 专属 API 调用，遍布 40+ 文件。因此不存在"换一个构建目标"的路径。

**正确路径**：把桌面版拆解为「**React 表现层**」与「**宿主能力层**」。前者（组件/页面/store/纯 TS 工具/类型）与宿主无关，可原样复用；后者（IPC / 数据库 / 文件 / 网络代理 / 窗口 / 托盘）必须在安卓端重写。安卓端以 **Capacitor** 作为新宿主：WebView 承载复用后的 React 前端，Capacitor 插件 + 少量原生代码提供宿主能力。

> 因此产物是**同一产品的第二个端**——与桌面版共享 UI、状态、类型、纯业务逻辑；仅替换宿主能力层。这不是"转换"，是"复用 + 重写适配层 + 新增原生壳"。

### 1.2 技术选型与理由

| 层次 | 选型 | 理由 |
| --- | --- | --- |
| 前端框架 | React 18 + TypeScript 5 | 与桌面版完全一致，组件零改动复用 |
| UI | MUI 5 + Emotion + Tailwind CSS 3 | 沿用桌面版 `theme.ts` / `themeTokens.ts` / `index.css`，主题一致 |
| 状态 | Zustand 4 | 7 个 store 纯状态逻辑，零改动复用 |
| 构建 | Vite 5 | 替代 electron-vite；用 `@shared` alias 保持导入路径不变 |
| 运行时 | Capacitor（版本以 npm 实测为准） | WebView 宿主 + 官方插件（Preferences/Http/Filesystem/Network）+ 原生桥 |
| 原生语言 | Java（Android） | Capacitor 官方模板默认；`MainActivity` + 自定义插件 + 前台服务 |
| 持久化 | `@capacitor/preferences` | 替代 electron-store + better-sqlite3；歌单/收藏/设置/历史/队列均为小数据 |
| 网络 | Capacitor Http（`CapacitorHttp`） | 原生层发请求，绕过 WebView CORS；用于搜索/音源解析/歌词 |
| 文件/媒体 | `@capacitor/filesystem` + Android MediaStore | 本地曲库扫描（MediaStore 为主、Filesystem 兜底） |
| 后台播放 | 自定义原生插件（ForegroundService + MediaSession） | 媒体通知栏播放/暂停/切歌，替代系统托盘（P1） |

### 1.3 架构分层

```
┌──────────────────────────────────────────────────────────┐
│ React 前端（复用 renderer + shared）                      │
│  pages / components / store / hooks / utils / theme       │
├──────────────────────────────────────────────────────────┤
│ api.* 统一契约层（src/api/index.ts，签名不变）             │  ← 组件零改动的接缝
│  unwrap(IpcResult) + platform 检测                        │
├──────────────────────────────────────────────────────────┤
│ Capacitor 适配层（src/api/capacitor/*）                    │
│  PreferencesStore / HttpGateway / LibraryScanner /         │
│  SourceManager / LyricService / MediaSessionBridge         │
├──────────────────────────────────────────────────────────┤
│ Capacitor 插件 + 自定义原生插件                            │
│  Preferences / Http / Filesystem / Network / MediaSession  │
├──────────────────────────────────────────────────────────┤
│ Android 原生壳（WebView + Manifest 权限 + 前台服务）        │
└──────────────────────────────────────────────────────────┘
```

### 1.4 复用 / 适配 / 裁剪：三层边界

这是本设计的核心。所有桌面文件被明确归入其中一层，工程落地时按此执行。

**① 复用层（零或极小改动，直接复制）**

- `src/shared/**` 全部：`types/models.ts`、`types/ipc.ts`、`types/source.ts`、`config/rankings.ts`、`utils/{lrc, shuffle, settings, libraryIdentity, lyricCandidates, lyricTitle, miniState, history, playlist, weather, equalizer, audioLevel, audioCache, douyinHot}.ts`
- `src/renderer/src/store/*.ts`：library / lyric / player / playlist / search / settings / weather（7 个 Zustand store）
- `src/renderer/src/utils/*.ts`：format / playback / searchUtils / searchContextMenu / layout / lrcParser / recommendData / defaultSettings 等纯函数
- `src/renderer/src/components/`：**player / nowplaying / common / library / playlist / lyric（LyricView、LyricCandidateDialog）/ sources / settings（裁剪后的）**；mini 仅保留 `MiniControlBar`
- `src/renderer/src/pages/`：LibraryPage / FavoritesPage / PlaylistPage / GlobalSearchPage / PlaybackPage / OnlineSourcesPage / NetworkPage / BilibiliPage
- `src/renderer/src/theme.ts`、`themeTokens.ts`、`index.css`

**② 适配层（重写 Node 依赖部分，保留业务语义）**

- `api/index.ts`：换成 Capacitor 实现，**导出对象与方法签名保持不变**（见 §3.1）
- `hooks/useAudioPlayer.ts`：**去 Web Audio EQ / 去缓存兜底 / audio.src 直连 http(s) / 文件路径改 Capacitor URI**（见 §1.6）
- `hooks/useLyrics.ts`、`hooks/useMiniPlayer.ts`：小幅适配（沿用 api 契约）
- `App.tsx`：去掉 `?window=` 多窗口分流，改为单 WebView + App 内迷你条
- `main/services/{SourceManager, LyricService, LibraryScanner, MetadataService, PlaylistService, SettingsService}.ts` + `main/sources/*`：业务逻辑移植为 TS 层（去掉 `node:fs`/`node:path`、HTTP 改 Capacitor Http、存储改 Preferences、代理注册改为返回直链）
- 新建 `src/api/capacitor/*` 与自定义原生插件

**③ 裁剪层（不复制、不实现）**

- `main/ipc/*`、`main/windows/*`、`preload/index.ts`、`main/index.ts`：Electron 主进程与 IPC 桥
- `components/layout/TitleBar.tsx`：自绘标题栏（安卓用系统状态栏）
- `components/lyric/DesktopLyricApp.tsx`、`hooks/useLyricDrag.ts`：桌面歌词悬浮窗
- `components/mini/MiniPlayerApp.tsx`：独立迷你窗口（改为 App 内 `MiniControlBar`）
- `pages/RecommendPage.tsx`、`main/services/{RankingService, DouyinHotPoolService}.ts`：榜单 / 抖音热歌
- `main/services/{DatabaseService, AudioCacheService, StreamProxyService, TrayService, ShortcutService}.ts`：分别被 Preferences / 取消缓存 / URL 直连 / 媒体通知栏 / 无全局快捷键替代
- `main/utils/{http, path, logger}.ts`：改由 Capacitor Http / TS 工具 / console 封装替代
- `hooks/useEqualizer.ts` + `components/settings/EqualizerSettings.tsx`：安卓端不接 Web Audio EQ
- `components/common/WeatherEffects.tsx`、`hooks/useWeather.ts`、`store/weatherStore.ts`、`utils/recommendData.ts`：天气特效 / 榜单数据，桌面专属（裁剪；如时间充裕再评估）
- 设置页中的桌面专属项：桌面歌词样式、全局快捷键、开机自启、最小化到托盘、缓存目录、律动动画开关

### 1.5 出声设计（红线，务必遵守）

桌面版 `useAudioPlayer.ts` 经历了多轮 `AudioContext suspended / attach 时序` 修复：`equalizerEngine.ensureAttached()` 必须在真实用户手势栈内 `resume()`，否则 `play()` 虽 resolve、时长可读，但媒体时钟冻结且无声。**Android WebView 的 AudioContext 兼容性更差**，故本端采取最保守策略：

1. **不接入 Web Audio EQ**：删除 `useEqualizer` 引用、`ensureAttached` / `resume` / `getAnalyser` / `destroy` 全部调用。audio 元素直连 `audio.src`，`audio.play()` 为唯一出声路径。
2. **audio.src 直连 http(s) 直链**：桌面版 `setAudioSource()` 的注释明确"禁止把 http CDN 直链赋给 audio.src（混合内容）"——安卓端**反转**这一约束：在线歌曲 `api.source.resolve()` 直接返回 http(s) 直链，赋给 `audio.src`；不设 `crossOrigin`（设了反而可能触发 CORS 校验失败）。
3. **CORS 由原生层解决**：搜索 / 音源解析 / 歌词请求一律走 Capacitor Http 插件（原生层不受 WebView CORS 限制）；音频流由 `<audio>` 直接拉取，不经过 WebView fetch。
4. **明文流量**：在 `AndroidManifest.xml` 设 `android:usesCleartextTraffic="true"`，并配置 `network_security_config.xml` 允许所需域名的 http（PRD 允许；优先 https 源）。
5. **自动播放**：`MainActivity.onCreate()` 中配置 WebView `setMediaPlaybackRequiresUserGesture(false)`；播放控制仍尽量绑定用户手势。
6. **频谱降级**：律动采样 `useEffect` 整体移除；`MiniControlBar` 的频谱条改为静态/简化占位（P2 系统悬浮窗默认关，无跨窗口频谱上行）。
7. **无缓存兜底**：`tryPlayCachedAudio()` 直接返回 `false`；`api.cache.*` 空实现。解析失败给中文 Toast，不崩溃。

> 该策略牺牲 EQ / 频谱，换取"切歌必出声"的最高优先级——这是桌面版反复踩坑后收敛出的红线。

### 1.6 文件 URI 适配

桌面版 `toFileAudioUrl()` 把 Windows 路径转 `file:///C:/...`。安卓端文件路径来自 MediaStore 的 `content://media/external/audio/media/<id>` 或 Capacitor Filesystem 的 `file:///...`：

- 本地歌曲 `Song.filePath` 存储 MediaStore URI（`content://...`）或 Filesystem 绝对路径；
- 播放时 `src = song.filePath`（`content://` 可直接赋给 `<audio>`）；若为纯路径则用 `Filesystem.getUri({ directory, path })` 转换；
- 歌词同名 `.lrc` 读取：用 `Filesystem.readFile()` 替代 `node:fs.readFile()`。

---

## 2. 文件清单（相对路径 · 新增/修改/职责）

约定：新工程根目录 `lismumidia-android/`。`[复制]` 表示从桌面版原样/极小改动拷贝；`[新建]` 表示新写；`[修改]` 表示复制后改写；`[不复制]` 列入裁剪说明。

### 2.1 工程配置与入口（T01）

| 文件 | 状态 | 职责 |
| --- | --- | --- |
| `package.json` | [新建] | 前端复用依赖 + Capacitor 依赖；scripts: `dev` / `build` / `cap:sync` / `apk:debug` |
| `vite.config.ts` | [新建] | 配 `@shared` → `src/shared`、`@` → `src` alias；`base: './'`（WebView 相对路径） |
| `tsconfig.json` / `tsconfig.node.json` | [新建] | 复用桌面版编译选项，paths 增加 `@shared/*` |
| `index.html` | [新建] | Web 入口（替代 electron renderer 的 index.html），挂载 `#root` |
| `postcss.config.js` / `tailwind.config.js` | [复制] | 沿用桌面版 |
| `capacitor.config.ts` | [新建] | `appId` / `appName` / `webDir: 'dist'` / `android.allowMixedContent: true` / server 配置 |
| `.gitignore` | [新建] | 忽略 node_modules / dist / android/.gradle / android/app/build / local.properties |
| `src/main.tsx` | [修改] | 由桌面版复制，去掉多窗口参数，仅挂载 `<App/>` + theme provider |
| `src/App.tsx` | [修改] | 去掉 `?window=` 分流，渲染 `MainLayout` + `ToastHost` + App 内 `MiniControlBar` |

> `vite.config.ts` 的 alias 是关键：桌面版各文件用 `@shared/types/models` 导入，新工程保持 `src/shared/` 目录与 alias 后，**所有复用文件导入路径零改动**。组件里 `../api`、`../store` 的相对层级也保持一致（组件仍在 `src/components/`，api 在 `src/api/`）。

### 2.2 复用层（T02，直接复制）

| 文件 / 目录 | 状态 | 职责 |
| --- | --- | --- |
| `src/shared/**` | [复制] | 类型（models/ipc/source）、配置（rankings）、工具（lrc/shuffle/settings/libraryIdentity/lyricCandidates/lyricTitle/miniState/history/playlist/weather/equalizer/audioLevel/audioCache/douyinHot） |
| `src/store/*.ts`（7 个） | [复制] | library / lyric / player / playlist / search / settings / weather store |
| `src/utils/*.ts` | [复制] | format / playback / searchUtils / searchContextMenu / layout / lrcParser / recommendData / defaultSettings |
| `src/theme.ts` / `themeTokens.ts` / `index.css` | [复制] | MUI + Tailwind 主题、深色为主 |
| `src/components/player/*` | [复制] | PlayerBar / ProgressBar / VolumeControl |
| `src/components/nowplaying/*` | [复制] | CoverPanel / TrackInfo |
| `src/components/common/*` | [复制] | ConfirmDialog / EmptyState / ToastHost（DateTimeWeather 视裁剪决定） |
| `src/components/library/*` | [复制] | SongList / SongRow / SongContextMenu / ScanImportBar（扫描逻辑走新 api） |
| `src/components/playlist/*` | [复制] | PlaylistPanel / QueuePanel |
| `src/components/lyric/{LyricView,LyricCandidateDialog}.tsx` | [复制] | App 内歌词页与候选弹窗 |
| `src/components/sources/*` | [复制] | BilibiliSourceView / NetworkSourceView / LyricInputDialog 等 |
| `src/components/mini/MiniControlBar.tsx` | [复制后适配] | App 内底部常驻迷你条；频谱改静态 |
| `src/components/settings/*` | [复制后裁剪] | SettingsDialog / SourceSettings / AppearanceSettings 保留；ShortcutSettings / EqualizerSettings / 桌面歌词项删除；新增导入导出入口 |
| `src/components/layout/{MainLayout,Sidebar}.tsx` | [复制] | 主布局（去掉 TitleBar） |
| `src/pages/{LibraryPage,FavoritesPage,PlaylistPage,GlobalSearchPage,PlaybackPage,OnlineSourcesPage,NetworkPage,BilibiliPage}.tsx` | [复制] | 各业务页 |

### 2.3 Capacitor 适配层（T03，核心工作量）

| 文件 | 状态 | 职责 |
| --- | --- | --- |
| `src/api/index.ts` | [修改] | **统一契约层**：导出 `api` 对象（方法签名不变），内部委托 capacitor 后端；保留 `unwrap` / `IpcResult` 解包约定 |
| `src/platform.ts` | [新建] | 平台检测：`capacitor` / `electron` / `web`；导出 `IS_ANDROID`、`USE_WEB_AUDIO=false`、`USE_SPECTRUM=false` |
| `src/api/capacitor/index.ts` | [新建] | Capacitor 后端装配：组合下列子模块，实现完整 `api.*` |
| `src/api/capacitor/preferences.ts` | [新建] | Preferences 键值封装：playlists / favorites / recent / queue / settings / lyricCache；小数据读写与版本号 |
| `src/api/capacitor/http.ts` | [新建] | `CapacitorHttp` 封装：GET/POST + headers + timeout；替代 `main/utils/http.ts`，供音源/歌词复用 |
| `src/api/capacitor/library.ts` | [新建] | MediaStore 扫描（主）+ Filesystem 兜底 + 元数据解析（TS/Filesystem）；曲库存 Preferences |
| `src/api/capacitor/source.ts` | [新建] | 音源注册表与搜索聚合；移植 `SourceManager` + `main/sources/*`；`resolve()` 返回 http(s) 直链（**不注册代理**） |
| `src/api/capacitor/sources/{netease,qq,kugou,bilibili,publicApi}.ts` | [新建] | 四平台 + 公开源 TS 逻辑（由 `main/sources/*` 移植，HTTP 换 HttpGateway） |
| `src/api/capacitor/lyric.ts` | [新建] | `LyricService` 移植：本地 lrc（Filesystem）→ 在线（HttpGateway）→ Preferences 缓存；候选会话内存态 |
| `src/api/capacitor/compat.ts` | [新建] | 裁剪项的契约兼容空实现：`cache.*`（null/0/空）、`recommend.*`（预置/空）、`window.*`（no-op）、`mini.*`（本地状态/本地事件）、`on.*`（EventTarget） |

### 2.4 原生壳（T01 骨架 + T05 增强）

| 文件 | 状态 | 职责 |
| --- | --- | --- |
| `android/app/src/main/AndroidManifest.xml` | [新建/修改] | 权限声明（见 §3.4）；`usesCleartextTraffic=true`；前台服务声明（T05） |
| `android/app/src/main/res/xml/network_security_config.xml` | [新建] | 允许 http 明文域名与 cleartext；被 Manifest `android:networkSecurityConfig` 引用 |
| `android/app/src/main/res/values/styles.xml` | [新建] | Capacitor 默认主题 + 深色适配 |
| `android/app/src/main/java/<pkg>/MainActivity.java` | [新建/修改] | `BridgeActivity` 子类；`onCreate` 配置 WebView `setMediaPlaybackRequiresUserGesture(false)`、音量/媒体播放；注册自定义插件 |
| `android/app/src/main/java/<pkg>/MediaPlaybackService.java` | [新建·P1] | 前台服务 + `MediaSessionCompat` + MediaStyle 通知；播放/暂停/上下曲；接收 JS 状态更新 |
| `android/app/src/main/java/<pkg>/MediaSessionPlugin.java` | [新建·P1] | 自定义 Capacitor 插件：JS→Native `updateState()`；Native→JS 通知按钮 command 事件 |
| `android/app/src/main/java/<pkg>/MediaStorePlugin.java` | [新建] | 自定义插件：查询音频 MediaStore、打开 SAF 文件/目录（导入、目录选择） |
| `android/variables.gradle` / `build.gradle` | [Capacitor 生成] | `compileSdkVersion` / `targetSdkVersion` 以本机 SDK（android-35）为准 |

> `SYSTEM_ALERT_WINDOW` **不写入** Manifest；系统悬浮窗为 P2 实验项，本期不实现。

### 2.5 数据导入导出（T05）

| 文件 | 状态 | 职责 |
| --- | --- | --- |
| `src/api/capacitor/importExport.ts` | [新建] | JSON schema 定义、导出（Preferences→JSON→Filesystem 写文件）、导入（读文件→校验→写回 Preferences→reload stores） |
| `src/components/settings/DataTransferSettings.tsx` | [新建] | 设置页导入导出 UI 入口 |

### 2.6 明确不复制的桌面文件（裁剪清单）

`src/main/ipc/*`、`src/main/windows/*`、`src/main/index.ts`、`src/preload/index.ts`、
`components/layout/TitleBar.tsx`、`components/lyric/DesktopLyricApp.tsx`、`hooks/useLyricDrag.ts`、
`components/mini/MiniPlayerApp.tsx`、`pages/RecommendPage.tsx`、
`main/services/{RankingService,DouyinHotPoolService,DatabaseService,AudioCacheService,StreamProxyService,TrayService,ShortcutService}.ts`、
`main/utils/{http,path,logger}.ts`、`hooks/useEqualizer.ts`、`components/settings/EqualizerSettings.tsx`、
`components/common/WeatherEffects.tsx`、`hooks/useWeather.ts`、`store/weatherStore.ts`、
以及 `renderer/src/__tests__/**` 中依赖 IPC/代理/缓存的用例（可保留纯工具/store 用例回归）；
Node 依赖 `better-sqlite3` / `electron-store` / `fast-glob` / `music-metadata` / `electron` 相关全部移除。

---

## 3. 数据结构与接口

复用桌面版 `src/shared/types/models.ts` 与 `types/ipc.ts` 的类型定义（见 `docs/class-diagram.mermaid`）。关键契约如下。

### 3.1 统一 API 契约（组件零改动的关键）

**约束**：`src/api/index.ts` 必须导出与原桌面版**同名同签名**的 `api` 对象；`unwrap()` 约定保留。Capacitor 后端内部方法同样返回 `IpcResult<T> = { code, data?, message? }`（`code=0` 成功），由 `unwrap` 统一解包，非 0 抛中文错误交给 `ToastHost`。这样所有复用组件/store/hook 的 `api.*` 调用无需修改一行。

```ts
// src/api/index.ts（签名契约，实现委托 capacitor 后端）
export interface UnifiedApi {
  library: {
    scan(folders: string[]): Promise<ScanResult>;              // MediaStore + Filesystem 兜底
    importFiles(paths: string[]): Promise<Song[]>;
    pickFiles(): Promise<string[]>;                            // SAF ACTION_OPEN_DOCUMENT
    pathForFile(file: File): string;
    list(filter?: string): Promise<Song[]>;
    remove(id: string): Promise<void>;
    clear(): Promise<void>;
  };
  playlist: {
    create(name: string): Promise<Playlist>;
    rename(id: string, name: string): Promise<void>;
    remove(id: string): Promise<void>;
    addSong(playlistId: string, song: Song | string): Promise<void>;
    removeSong(playlistId: string, songId: string): Promise<void>;
    list(): Promise<PlaylistSnapshot>;                         // {playlists, favorites, recent}
    toggleFavorite(song: Song | string): Promise<boolean>;
    addHistory(song: Song | string): Promise<void>;
    historyList(): Promise<PlayHistoryItem[]>;
    clearHistory(): Promise<void>;
    saveQueue(songIds: string[]): Promise<void>;
  };
  source: {
    list(): Promise<SourceDescriptor[]>;
    search(keyword: string, sourceId?: string): Promise<Song[]>;
    resolve(song: Song): Promise<string>;                      // 返回 http(s) 直链或 content://
    parseUrl(input: string): Promise<Song | null>;
    toggle(id: string, enabled: boolean): Promise<void>;
  };
  lyric: {
    get(song: Song): Promise<Lyric>;
    search(song: Song): Promise<Lyric>;
    searchCandidates(song: Song): Promise<LyricCandidate[]>;
    select(song: Song, candidateId: string): Promise<Lyric>;
    pushState(payload: LyricUpdatePayload): Promise<void>;     // 安卓端 no-op（无桌面歌词窗）
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: SettingsPatch): Promise<Settings>;
    pickFolder(): Promise<string | null>;                      // SAF 目录授权
    pickImage(): Promise<string | null>;
  };
  // 裁剪项保留方法签名、返回安全空值，组件无需分支判断
  cache: { get(s: Song): Promise<null>; clear(): Promise<0>; stats(): Promise<AudioCacheStats> };
  recommend: { getRankings(): Promise<RecommendSection[]>; getDouyinHot(): Promise<Song[]> };
  mini: { open(): Promise<void>; close(): Promise<void>; command(c: MiniCommand): Promise<void>;
          getState(): Promise<PlayerStateSnapshot | null>; pushState(s: PlayerStateSnapshot): Promise<void>;
          pushAudioLevel(l: number | number[]): Promise<void> };
  window: { minimize(): void; maximize(): void; close(): void };
  on: { scanProgress(cb): () => void; playerControl(cb): () => void; /* 其余事件返回 noop unsubscribe */ };
}
export const api: UnifiedApi;
export function unwrap<T>(request: Promise<IpcResult<T>>): Promise<T>;
```

### 3.2 IPC 方法 → Capacitor 实现逐项映射

| 桌面 api 方法（IPC 通道） | 安卓实现 | Capacitor 插件 / 方案 |
| --- | --- | --- |
| `library.scan`（LIB_SCAN） | 扫描媒体库建曲库 | `MediaStorePlugin`（查询 `MediaStore.Audio.Media`）+ `Filesystem` 兜底；写 Preferences |
| `library.importFiles`（LIB_IMPORT） | 导入选中音频 | `MediaStorePlugin`（SAF）→ `Filesystem.readFile` + TS 元数据 → Song |
| `library.pickFiles`（LIB_PICK_FILES） | 选音频文件 | `MediaStorePlugin.openDocuments()`（Intent `ACTION_OPEN_DOCUMENT`） |
| `library.pathForFile` | 文件 URI | `Filesystem.getUri()` → `content://` / `file://` |
| `library.list / remove / clear` | 曲库增删查 | `PreferencesStore`（key `library.songs`）+ `merge` 去重（复用 `libraryIdentity`） |
| `playlist.*`（PLAYLIST_*） | 歌单/收藏/历史 CRUD | `PreferencesStore`（`playlists` / `favorites` / `recent` / `queue`），song 快照完整存 |
| `source.list`（SOURCE_LIST） | 音源列表 | TS 注册表 + `settings.enabledSources` |
| `source.search`（SOURCE_SEARCH） | 四平台搜索聚合 | `HttpGateway`（CapacitorHttp）+ 移植的 TS 源；`Promise.allSettled` 静默降级 |
| `source.resolve`（SOURCE_RESOLVE） | 音源解析 | `HttpGateway` → **返回 http(s) 直链**（不注册 StreamProxy） |
| `source.parseUrl`（SOURCE_PARSE_URL） | BV 号/链接解析 | 同上（Bilibili 支持 BV/链接） |
| `source.toggle`（SOURCE_TOGGLE） | 音源开关 | `PreferencesStore.settings.enabledSources` |
| `lyric.get/search/*`（LYRIC_*） | 歌词检索/候选 | `HttpGateway` + `PreferencesStore.lyricCache`（按 `songIdentityKey` 缓存，**不落磁盘文件**） |
| `settings.get/set`（SETTINGS_*） | 设置持久化 | `PreferencesStore` + 复用 `mergeSettingsWithDefaults` |
| `settings.pickFolder/pickImage` | 选目录/封面 | `MediaStorePlugin`（SAF `ACTION_OPEN_DOCUMENT_TREE` / image） |
| `cache.get/clear/stats`（CACHE_*） | 裁剪 | 固定返回 `null / 0 / {dir:'',fileCount:0,totalBytes:0}`，`useAudioPlayer` 去兜底 |
| `recommend.*`（RECOMMEND_*） | 裁剪 | `getRankings`→`PRESET_SECTIONS`，`getDouyinHot`→`[]` |
| `mini.*`（MINI_*） | 裁剪跨窗口 | `MiniControlBar` 直接读 store；`pushState/pushAudioLevel` no-op；状态走本地内存 |
| `window.*`（WINDOW_*） | 裁剪 | no-op（Android 无对应语义） |
| `on.*`（各事件） | 事件订阅 | 本地 `EventTarget` / `CustomEvent` 替代主进程广播；`scanProgress` 用回调 |

### 3.3 Capacitor 插件封装接口

```ts
// src/api/capacitor/http.ts
export interface HttpGateway {
  get<T>(url: string, opts?: { headers?: Record<string,string>; timeoutMs?: number }): Promise<T>;
  post<T>(url: string, body: unknown, opts?: { headers?: Record<string,string>; timeoutMs?: number }): Promise<T>;
}
// 底层：import { CapacitorHttp } from '@capacitor/core'; CapacitorHttp.get/post → 原生层请求

// src/api/capacitor/preferences.ts
export interface PreferencesStore {
  get<T>(key: string): Promise<T | null>;          // Preferences.get({ key }) → JSON.parse
  set<T>(key: string, value: T): Promise<void>;    // Preferences.set
  remove(key: string): Promise<void>;
  getSettings(): Promise<Settings>;
  setSettings(patch: SettingsPatch): Promise<Settings>;
}

// 自定义原生插件（Java 实现，TS 侧声明）
export interface MediaStorePlugin {
  queryAudio(): Promise<Song[]>;                    // 扫描 MediaStore.Audio.Media
  openDocuments(): Promise<string[]>;               // SAF 选文件
  openDirectory(): Promise<string>;                 // SAF 选目录（持久化 URI 权限）
  readLrc(uri: string): Promise<string>;            // 同名 .lrc
}
export interface MediaSessionPlugin {
  updateState(snapshot: PlayerStateSnapshot): Promise<void>;       // JS → Native 更新通知栏
  addListener(event: 'command', cb: (c: MiniCommand) => void): void; // Native → JS 通知按钮
}
```

### 3.4 平台检测

```ts
// src/platform.ts
export type AppPlatform = 'electron' | 'capacitor' | 'web';
export function detectPlatform(): AppPlatform {
  if (typeof window !== 'undefined' && (window as any).electronAPI) return 'electron';
  if (typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'web';
}
export const PLATFORM = detectPlatform();
export const IS_ANDROID = PLATFORM === 'capacitor';
export const USE_WEB_AUDIO = false;   // 安卓端强制关闭 EQ（出声红线）
export const USE_SPECTRUM = false;    // 频谱降级
```

### 3.5 AndroidManifest 权限清单

| 权限 | 用途 | 本期 |
| --- | --- | --- |
| `INTERNET` | 搜索/在线播放/歌词 | 必需 |
| `ACCESS_NETWORK_STATE` | 网络状态（`Network` 插件，离线提示） | 建议 |
| `READ_MEDIA_AUDIO`（API 33+）/ `READ_EXTERNAL_STORAGE`（旧版，`maxSdkVersion=32`） | 本地曲库扫描 | 必需 |
| `POST_NOTIFICATIONS`（API 33+） | 媒体通知栏 | P1 |
| `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | 后台媒体播放服务 | P1 |
| `WAKE_LOCK` | 播放防休眠 | 可选 |
| `SYSTEM_ALERT_WINDOW` | 系统悬浮窗 | **不写入（P2，默认关）** |

Manifest 其他要点：`android:usesCleartextTraffic="true"`、`android:networkSecurityConfig="@xml/network_security_config"`、`application` 内声明 `MediaPlaybackService`（`foregroundServiceType="mediaPlayback"`）。

### 3.6 JSON 导入导出 schema（保留 song 快照）

```ts
interface LismumidiaBackup {
  schemaVersion: 1;
  exportedAt: string;              // ISO 8601 UTC
  app: 'lismumidia-android';
  data: {
    playlists: Playlist[];         // 每条含 songs?/songMap? 快照（song 快照必留）
    favorites: Song[];             // 完整 Song 快照
    recent: PlayHistoryItem[];     // 每条含 song? 快照
    queue: Song[];                 // 播放队列快照
    settings: Pick<Settings,
      'theme'|'volume'|'playMode'|'enabledSources'|'bilibiliCookie'>; // 桌面专属项不导出
  };
}
```

- **导出**：`PreferencesStore` 读取 → 组装 `LismumidiaBackup` → `Filesystem.writeFile({ path, data: JSON.stringify, directory: Documents })`，并可选系统分享。
- **导入**：`Filesystem.readFile` / SAF 选文件 → 校验 `schemaVersion === 1` 与结构 → 写回 Preferences → 触发 7 个 store `reload()`。
- **红线**：`Song` 快照字段（`id/title/artist/album/source/sourceId` + `neteaseSearchId/qqSongId/kugouFileHash/bvid/rawUrl`）必须完整保留，否则网络歌曲在歌单/收藏中因 id 变化变成空列表（桌面版已有此教训，见 `models.ts` 注释）。

---

## 4. 程序调用流程（Mermaid 时序图）

三张时序图分别覆盖主理人要求的核心链路。合并版见 `docs/sequence-diagram.mermaid`。

### 4.1 四平台搜索 → Capacitor Http → 解析 → 结果列表

```mermaid
sequenceDiagram
    participant U as 用户
    participant G as GlobalSearchPage
    participant S as searchStore
    participant A as api (index.ts)
    participant SM as SourceManager (TS)
    participant H as HttpGateway
    participant CH as CapacitorHttp (Native)
    participant P as 平台接口(公开)
    U->>G: 输入关键词并搜索
    G->>S: search(keyword)
    S->>A: api.source.search(keyword)
    A->>SM: search(keyword, enabledSources)
    par 网易云
        SM->>H: get(searchApi, {headers, timeout})
        H->>CH: CapacitorHttp.get()
        CH->>P: HTTPS 请求(原生层,无CORS)
        P-->>CH: JSON
        CH-->>H: HttpResponse
        H-->>SM: 解析 JSON → Song[]
    and QQ/酷狗/B站
        SM->>H: get(...)
        H->>CH: CapacitorHttp.get()
        CH->>P: HTTPS 请求
        P-->>CH: JSON
        CH-->>H: HttpResponse
        H-->>SM: 解析 → Song[]
    end
    SM-->>A: Promise.allSettled 聚合(单源失败静默降级)
    A-->>S: unwrap(IpcResult) → Song[]
    S-->>G: setState(results)
    G-->>U: 结果列表(标题/歌手/时长/来源)
```

### 4.2 点播放 → 音源解析 → audio.src 直连 → 媒体通知栏

```mermaid
sequenceDiagram
    participant U as 用户
    participant ROW as SongRow/结果项
    participant PS as playerStore
    participant AP as useAudioPlayer
    participant A as api (index.ts)
    participant SRC as SourceManager (TS)
    participant H as HttpGateway
    participant AU as HTMLAudioElement
    participant MS as MediaSessionPlugin (Native)
    participant NS as 媒体通知栏
    U->>ROW: 点击播放
    ROW->>PS: playSong(song) → current/queue
    PS->>AP: currentId 变化触发切歌 effect
    alt source=local
        AP->>AP: src = song.filePath (content:// 或 Filesystem URI)
    else 在线
        AP->>A: api.source.resolve(song)
        A->>SRC: resolve(song)
        SRC->>H: get(真实地址接口)
        H->>H: CapacitorHttp.get() → 提取 http(s) 直链
        SRC-->>A: 直链 URL (不注册 StreamProxy)
        A-->>AP: unwrap → url
        AP->>AP: src = url (不设 crossOrigin)
    end
    AP->>AU: audio.src = src; audio.load()
    AP->>AU: audio.play() (唯一出声路径, 无 Web Audio)
    AU-->>AP: timeupdate / loadedmetadata → store
    AP->>A: api.mini.pushState(snapshot) (App 内迷你条)
    AP->>MS: updateState(snapshot) [P1] 同步通知栏
    MS->>NS: MediaSession 更新(封面/标题/控制按钮)
    NS-->>MS: 用户点通知栏「下一曲」(command)
    MS-->>AP: addListener('command') → handleCommand()
    AP->>PS: next() → 切歌 effect (回到顶部循环)
```

### 4.3 歌词检索 → Capacitor Http → Preferences 缓存 → 高亮

```mermaid
sequenceDiagram
    participant U as 用户
    participant LY as useLyrics / LyricView
    participant A as api (index.ts)
    participant LS as LyricService (TS)
    participant FS as Filesystem
    participant PF as PreferencesStore
    participant H as HttpGateway
    participant NET as 网易云/LRCLIB(公开)
    participant AP as useAudioPlayer
    U->>LY: 打开歌词页 / 切歌
    LY->>A: api.lyric.get(song)
    A->>LS: getForSong(song)
    LS->>PF: getLyric(song.id) / 身份键缓存
    alt 缓存命中
        PF-->>LS: Lyric
    else 本地同名 .lrc
        LS->>FS: readFile(同目录同名.lrc)
        FS-->>LS: lrc 文本 → parseLrc → Lyric
        LS->>PF: saveLyric(双写 songId+身份键)
    else 联网检索
        LS->>H: get(网易云公开歌词 API, {Referer, timeout})
        H->>NET: CapacitorHttp.get()
        NET-->>H: lrc.lyric
        alt 无结果/失败
            LS->>H: get(LRCLIB 兜底)
            H->>NET: CapacitorHttp.get()
            NET-->>H: syncedLyrics
        end
        H-->>LS: 文本 → parseLrc → Lyric
        LS->>PF: saveLyric(内存/轻量KV, 不落磁盘文件)
    end
    LS-->>A: Lyric
    A-->>LY: unwrap → setLyric(lines, offsetMs)
    LY->>AP: lyricStore.lyric 变化 → pushLyricState(force)
    AP->>AP: getActiveLyricIndex(lines, audio.currentTime, offsetMs) → currentIndex
    AP->>LY: setCurrentIndex → 逐句高亮 (seek 后 ≤300ms)
```

---

## 5. 待明确事项（默认决策不阻塞实现）

| # | 事项 | 默认决策（不阻塞） | 需真机验证 |
| --- | --- | --- | --- |
| 1 | 系统悬浮窗 | P2 默认关闭，不进 MVP，Manifest 不声明 `SYSTEM_ALERT_WINDOW` | 是（若未来开启） |
| 2 | Capacitor 版本 | T01 用 `npm view @capacitor/core version` 探测并锁定**同一主版本**的 `@capacitor/*`；9.2.0 不存在则回退 latest 稳定版 | 否（构建期确定） |
| 3 | Web Audio EQ | 安卓端**不接入**，audio 直连；`USE_WEB_AUDIO=false`；EQ/频谱设置项裁剪 | 否（设计规避） |
| 4 | 频谱/律动动画 | 降级为静态/简化条；无跨窗口频谱上行 | 否 |
| 5 | 混合内容 / CORS | `usesCleartextTraffic=true` + network_security_config；优先 https 源 | 是（在线出声） |
| 6 | 自动播放 | `setMediaPlaybackRequiresUserGesture(false)` + 用户手势绑定 | 是 |
| 7 | B 站 Cookie | 公开接口足够则不要求 SESSDATA；如需，保存到 Preferences 仅本机 | 是（B 站解析） |
| 8 | 本地曲库扫描 | MediaStore 为主、Filesystem 兜底；`READ_MEDIA_AUDIO`（33+）/ `READ_EXTERNAL_STORAGE`（≤32） | 是（权限+扫描） |
| 9 | 元数据读取 | TS/Filesystem 解析；标签缺失用文件名兜底（PRD FR-02 允许） | 是 |
| 10 | 前台服务 / 媒体通知栏 | P1 实现自定义插件 + MediaSession | 是（通知栏/后台） |
| 11 | 签名 | 本期仅 debug 签名，产出 `app-debug.apk`；release 签名顺延 | 否 |
| 12 | JSON 导入导出 | P1 实现，song 快照必留；时间不足至少保留导出 | 否（文件读写可静态验证） |
| 13 | 目标/最低 SDK | 以本机 SDK（platforms;android-35）为准；minSdk 取 Capacitor 官方模板默认 | 否（构建期确定） |
| 14 | 真机不可测项 | 播放出声、权限弹窗、通知栏、后台保活、B 站解析、蓝牙/耳机——以「构建成功 + 静态审查 + 桌面版逻辑等价」为验收基线，交付后用户真机复测 | 是 |

> 以上默认决策均已纳入本设计，不阻塞 MVP 开发；带"需真机验证=是"的项在交付清单中标注为待用户复测。

---

# Part B · 任务分解

## 6. 依赖包清单

### 6.1 新增依赖（Capacitor 相关，版本以 npm 实测为准）

```
- @capacitor/core@<npm 实测版本>       : Capacitor 运行时核心（含 CapacitorHttp）
- @capacitor/android@<同上主版本>      : Android 平台运行时
- @capacitor/cli@<同上主版本>          : cap 命令（add/sync/copy）
- @capacitor/preferences@<匹配版本>    : 键值持久化（替代 electron-store / SQLite）
- @capacitor/filesystem@<匹配版本>     : 文件读写 / URI 转换
- @capacitor/network@<匹配版本>        : 网络状态（P1，离线提示）
```

> **版本策略**：T01 先执行 `npm view @capacitor/core version` 与 `npm view @capacitor/preferences version` 获取实际可安装版本，锁定**同一主版本**组合；若 PRD 的 `9.2.0` 不存在或插件不兼容，回退 latest 稳定版。所有 `@capacitor/*` 必须同主版本，避免 `cap sync` 后出现桥接不匹配。前台服务/MediaStore 用**自定义原生插件**（不引入第三方 Capacitor 社区插件，降低兼容风险）。

### 6.2 保留（从桌面版 package.json 迁移）

```
react@^18.2.0, react-dom@^18.2.0
@mui/material@^5.15.15, @mui/icons-material@^5.15.15
@emotion/react@^11.11.4, @emotion/styled@^11.11.5
zustand@^4.5.2, react-window@^1.8.10
tailwindcss@^3.4.1, postcss@^8.4.35, autoprefixer@^10.4.18
typescript@^5.4.2, vite@^5.1.4, @vitejs/plugin-react@^4.2.1
vitest@^1.3.1（可选，回归纯工具/store）+ jsdom / @testing-library/*（可选）
@types/react, @types/react-dom, @types/react-window
```

### 6.3 从桌面版移除（Node/Electron 专属）

```
better-sqlite3, electron-store, fast-glob, music-metadata,
electron, electron-builder, electron-vite, @electron/rebuild, electron-log,
@types/better-sqlite3, @types/node（仅 vite.config 需要时保留 devDependency）
```

---

## 7. 任务列表（按依赖有序，共 5 个任务）

> 硬性约束：≤5 任务、首任务为项目基础设施、每任务 ≥3 文件、按模块分组。
> 可并行标注：**T02 的 UI 组件/页面复制与 T03 适配层可并行**（都只依赖 T01 的配置与 T02 内的契约类型）；T04 的组件复制同理。为控制风险，实际执行建议按 T01→T02→T03→T04→T05 串行推进，T05 的原生插件与导入导出内部可并行。

### T01 · 项目基础设施 + Capacitor 原生壳 + 空壳构建验证（P0）

- **依赖**：无（起始任务）
- **涉及文件**：`package.json`、`vite.config.ts`、`tsconfig.json`/`tsconfig.node.json`、`index.html`、`postcss.config.js`、`tailwind.config.js`、`capacitor.config.ts`、`src/main.tsx`、`src/App.tsx`、`android/app/src/main/AndroidManifest.xml`、`android/app/src/main/res/values/styles.xml`、`android/app/src/main/res/xml/network_security_config.xml`、`android/app/src/main/java/<pkg>/MainActivity.java`、`.gitignore`（≥3 文件 ✓）
- **需求对应**：FR-01 权限基础、AC-1.3 混合内容、§7.4 构建流程、风险缓解"先跑通空壳 APK"
- **要点**：
  1. `npm view` 探测并锁定 Capacitor 版本组合；写 scripts（`dev`/`build`/`cap:sync`/`apk:debug`）。
  2. Vite 配 `@shared`/`@` alias、`base:'./'`。
  3. `npx cap add android` 生成原生壳后改 Manifest 权限（§3.5，**不含 SYSTEM_ALERT_WINDOW**）、`usesCleartextTraffic`、network_security_config；`MainActivity` 配 `setMediaPlaybackRequiresUserGesture(false)`。
  4. 空壳 `npm run build && npx cap sync android && cd android && ./gradlew assembleDebug` 跑通，留存可回滚产物。
- **验收点**：`app/build/outputs/apk/debug/app-debug.apk` 生成且非空；Manifest 权限齐全且无悬浮窗权限；Vite alias 可被 `@shared` 导入解析。

### T02 · 复用层同步 + 类型契约 + 平台检测（P0）

- **依赖**：T01
- **涉及文件**：`src/shared/**`（18 文件）、`src/store/*.ts`（7）、`src/utils/*.ts`、`src/theme.ts`/`themeTokens.ts`/`index.css`、`src/platform.ts`、`src/components/**`（player/nowplaying/common/library/playlist/lyric/sources/settings/layout/mini 的 MiniControlBar）、`src/pages/**`（8 页）（≥3 文件 ✓）
- **需求对应**：FR-03/04/06/13/14/15/16、§6.1 复用策略
- **要点**：
  1. 按 §2.2 复制复用层；保持目录层级使相对导入不变。
  2. 裁剪：`TitleBar`/`DesktopLyricApp`/`MiniPlayerApp`/`RecommendPage`/`useEqualizer`/`EqualizerSettings`/天气组件不复制；设置页去桌面专属项。
  3. 新建 `src/platform.ts`（平台检测 + `USE_WEB_AUDIO=false` / `USE_SPECTRUM=false`）。
  4. `MiniControlBar` 频谱改静态/简化条。
- **验收点**：`npm run build`（或 `tsc --noEmit`）通过；复用组件无 `node:` / `electron` / `ipcRenderer` 残留导入；平台检测导出常量正确。
- **可并行**：本任务的 UI 组件/页面复制可与 T03 并行（契约类型已在本任务内先行落地）。

### T03 · Capacitor 适配层核心：api.* 契约实现 + 业务服务移植（P0）

- **依赖**：T01、T02（契约类型）
- **涉及文件**：`src/api/index.ts`、`src/api/capacitor/{index,preferences,http,library,source,lyric,compat}.ts`、`src/api/capacitor/sources/{netease,qq,kugou,bilibili,publicApi}.ts`（≥3 文件 ✓）
- **需求对应**：FR-01/02/05/07/08/09/10/11/12/14/15/16/17、AC-1.1~1.4/2.1~2.4/3.1~3.4/4.1~4.4、§6.2 映射表
- **要点**：
  1. `src/api/index.ts` 保持 `api.*` 签名与 `unwrap`，内部委托 capacitor 后端；返回 `IpcResult` 契约。
  2. `HttpGateway` 用 `CapacitorHttp` 实现 GET/POST + headers + timeout；替代 `main/utils/http.ts`。
  3. `PreferencesStore` 封装 Preferences；key 规划 `library.songs`/`playlists`/`favorites`/`recent`/`queue`/`settings`/`lyric:*`；song 快照完整存。
  4. `library` 用 MediaStore（自定义插件 T05 提供，先用 Filesystem + 预留接口）+ 元数据 TS 层；`source` 移植四平台 TS 逻辑、`resolve` 返回 http(s) 直链；`lyric` 移植 LyricService（本地 lrc→在线→Preferences 缓存）。
  5. `compat.ts` 空实现 `cache`/`recommend`/`window`/`mini`/`on`。
  6. 移植时删除所有 `node:fs`/`node:path`/`StreamProxyService.register()` 调用；单源失败 `Promise.allSettled` 静默降级。
- **验收点**：`tsc --noEmit` 通过；`api.*` 全部方法有 Capacitor 实现（无 `bridge()` / `window.electronAPI`）；`source.resolve` 不再出现代理地址；歌词缓存不写磁盘文件；四平台搜索单源失败不影响其他源（可写纯逻辑单测）。

### T04 · 播放链路适配 + UI 集成（P0）

- **依赖**：T02、T03
- **涉及文件**：`src/hooks/useAudioPlayer.ts`、`src/hooks/useLyrics.ts`、`src/hooks/useMiniPlayer.ts`、`src/App.tsx`、`src/main.tsx`、`src/components/player/PlayerBar.tsx`、`src/components/mini/MiniControlBar.tsx`、`src/components/lyric/LyricView.tsx`、`src/pages/PlaybackPage.tsx`（≥3 文件 ✓）
- **需求对应**：FR-03/05/13/18、AC-1.2/1.3/1.4/3.1/3.4/5.1
- **要点**：
  1. **改写 `useAudioPlayer.ts`**：删 Web Audio（equalizerEngine 全部调用）、删 `tryPlayCachedAudio` 兜底、删频谱采样 effect；`setAudioSource` 简化为 `audio.src=src; audio.load()`（不设 crossOrigin）；`toFileAudioUrl` 改 Capacitor URI；保留 play/pause/prev/seek/volume/mode/歌词高亮推送。
  2. 切歌 effect：local 用 `song.filePath`（content://）；在线用 `api.source.resolve` 直链；解析失败中文 Toast 不崩溃。
  3. `App.tsx` 单 WebView 挂载 `MainLayout`+`ToastHost`+App 内 `MiniControlBar`；`useMiniPlayer` 改读本地 store。
  4. 歌词高亮：`useLyrics` 沿用 api 契约；`pushLyricState` 用 `audio.currentTime` + `getActiveLyricIndex`，seek 后 force 推送 ≤300ms。
- **验收点**：构建通过；`useAudioPlayer` 无 `equalizerEngine` / `AudioContext` / `createMediaElementSource` 残留；在线 URL 直给 `audio.src`；App 内迷你条全页可见并可控制播放；歌词随进度高亮、切歌重置索引。

### T05 · 原生插件（媒体通知栏/MediaStore）+ 数据导入导出 + 构建集成交付（P1）

- **依赖**：T03、T04
- **涉及文件**：`android/app/src/main/java/<pkg>/MediaPlaybackService.java`、`MediaSessionPlugin.java`、`MediaStorePlugin.java`、`android/app/src/main/AndroidManifest.xml`（补服务声明）、`src/api/capacitor/importExport.ts`、`src/components/settings/DataTransferSettings.tsx`、`src/components/settings/SettingsDialog.tsx`、构建说明（≥3 文件 ✓）
- **需求对应**：FR-19/20/22、AC-4.2/4.3/5.2/6.3、§8 数据迁移、交付清单
- **要点**：
  1. `MediaStorePlugin`：查询音频、SAF 选文件/目录、读 lrc；接入 T03 的 `library.*`。
  2. `MediaPlaybackService` + `MediaSessionPlugin`（P1）：前台服务 + MediaStyle 通知，JS `updateState` 同步状态、Native `command` 事件回传播放控制；Manifest 补 `FOREGROUND_SERVICE_MEDIA_PLAYBACK` 与服务声明。
  3. `importExport.ts`：JSON schema（§3.6，song 快照必留）；导入导出 UI 入口。
  4. 最终集成：`npm run build && npx cap sync android && ./gradlew assembleDebug`，校验 APK 产物。
- **验收点**：APK 构建成功且体积合理；歌单/收藏 JSON 导出后重导入可还原（song 快照完整）；通知栏显示歌曲信息与控制按钮（真机待验）；`SYSTEM_ALERT_WINDOW` 未出现在 Manifest；交付清单标注真机复测项。
- **可并行**：MediaSession 原生插件与导入导出模块内部可并行开发。

---

## 8. 共享知识（跨文件约定）

1. **API 契约签名**：`api.*` 方法签名与桌面版一致（§3.1）；Capacitor 后端统一返回 `IpcResult<T>={code,data?,message?}`，`code=0` 成功；非 0 由 `unwrap()` 抛中文错误交 `ToastHost`。**禁止在组件内直接调用 Capacitor 插件**，一律经 `api.*`。
2. **平台检测**：统一用 `src/platform.ts` 的 `IS_ANDROID` / `USE_WEB_AUDIO` / `USE_SPECTRUM`，禁止散落 `navigator.userAgent` 判断。
3. **插件命名**：官方插件用原名（`Preferences`/`CapacitorHttp`/`Filesystem`/`Network`）；自定义插件固定 `MediaStorePlugin`、`MediaSessionPlugin`，TS 声明与 Java 类一一对应。
4. **错误降级**：任何单源/单点失败都不得中断主流程——搜索用 `Promise.allSettled`、歌词多源静默降级、解析失败中文 Toast、`cache`/`recommend`/`window`/`mini` 返回安全空值。禁止跨层抛出原始异常到 UI。
5. **song 快照红线**：所有持久化（Preferences / JSON）必须保存完整 Song 快照（含平台 id），否则网络歌曲在歌单/收藏中会变空列表。
6. **出声红线**：安卓端不接 Web Audio；`audio.src` 直连 http(s)/content://；不设 `crossOrigin`；不注册本地代理；频谱降级；失败不自动切缓存（无缓存）。
7. **文件路径**：本地曲库用 MediaStore `content://` URI；`Filesystem.getUri()` 做路径↔URI 转换；不要用 Windows `file:///C:/` 逻辑。
8. **存储 key 规划**：`library.songs` / `playlists` / `favorites` / `recent` / `queue` / `settings` / `lyric:<identityKey>`；值统一 `JSON.stringify`，读时容错解析（坏数据不崩溃）。
9. **构建命令**（唯一来源）：
   ```
   npm install
   npm run build          # vite build → dist/
   npx cap sync android   # 同步 Web 资源 + 插件
   cd android && ./gradlew assembleDebug
   ```
   APK 路径：`android/app/build/outputs/apk/debug/app-debug.apk`。
10. **工具链环境**：`JAVA_HOME` = `.../android-toolchain/jdk21`；`ANDROID_HOME`/`ANDROID_SDK_ROOT` = `.../android-toolchain/sdk`；SDK 含 platform-tools / platforms;android-35 / build-tools;35.0.0；Gradle 用 `android/` 自带 wrapper（`./gradlew`），无需单独安装。
11. **合规红线**：只读公开音源接口，不碰 VIP / 签名破解；B 站 SESSDATA / Cookie 仅存 Preferences 本机，不上传。
12. **测试基线**：真机不可测，以「构建成功 + 静态审查（无残留 Electron/Node API、契约签名一致）+ 桌面版纯逻辑单测回归」为验收基线；交付清单标注需真机复测项。

---

## 9. 任务依赖图

```mermaid
graph TD
    T01["T01 基础设施+原生壳+空壳构建验证<br/>(P0)"] --> T02["T02 复用层同步+类型契约+平台检测<br/>(P0)"]
    T01 --> T03["T03 Capacitor适配层核心<br/>api契约+业务服务移植 (P0)"]
    T02 --> T03
    T02 --> T04["T04 播放链路适配+UI集成<br/>(P0)"]
    T03 --> T04
    T03 --> T05["T05 原生插件+导入导出+构建交付<br/>(P1)"]
    T04 --> T05

    T02 -.可并行.-> T03
    T03 -.可并行(内部).-> T05
    T05 --> APK["app-debug.apk 交付<br/>+ 真机复测清单"]

    classDef p0 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px;
    classDef p1 fill:#fff3e0,stroke:#ef6c00,stroke-width:2px;
    classDef done fill:#e3f2fd,stroke:#1565c0,stroke-width:2px;
    class T01,T02,T03,T04 p0;
    class T05 p1;
    class APK done;
```

> 关键路径：T01 → T02 → T03 → T04 → T05 → APK。T01 的空壳构建验证是风险前置的关键节点——先把 Capacitor 空壳 APK 跑通，再逐步注入前端资源与插件，每步留存可回滚产物。

---

## 附录 A · 与 PRD 需求的覆盖对照

| PRD 功能 | 覆盖任务 | 落地方式 |
| --- | --- | --- |
| FR-01~04 本地曲库/元数据/播放/模式 | T02/T03/T04 | MediaStore+Filesystem / Preferences / audio 直连 / 复用 playerStore |
| FR-05 在线音源解析播放 | T03/T04 | HttpGateway + resolve 返直链 + audio.src（无代理） |
| FR-06 播放队列 | T02/T04 | 复用 playerStore.queue + QueuePanel |
| FR-07~10 四平台搜索 | T03 | 移植 4 个 TS 源 + CapacitorHttp + allSettled |
| FR-11~13 歌词检索/候选/高亮 | T02/T03/T04 | LyricService 移植 + Preferences 缓存 + getActiveLyricIndex |
| FR-14~17 歌单/收藏/历史/队列 | T02/T03 | Preferences + song 快照 |
| FR-18 App 内迷你条 | T02/T04 | MiniControlBar 常驻 + 静态频谱 |
| FR-19 系统悬浮窗 | 裁剪(P2) | 不实现、不声明权限 |
| FR-20 媒体通知栏 | T05 | 前台服务 + MediaSession（P1） |
| FR-21/22 设置/导入导出 | T02/T05 | 裁剪版设置 + JSON schema（song 快照） |

## 附录 B · 交付清单增补（Definition of Done）

- [ ] Capacitor 版本组合经 npm 实测锁定并统一主版本
- [ ] Vite `@shared` alias 生效，复用文件导入路径零改动
- [ ] `useAudioPlayer.ts` 无 Web Audio / 代理 / 缓存兜底残留，audio.src 直连
- [ ] Manifest 权限齐全，`SYSTEM_ALERT_WINDOW` 未声明，`usesCleartextTraffic=true`
- [ ] 空壳 APK 与最终 APK 均构建成功：`app/build/outputs/apk/debug/app-debug.apk`
- [ ] 交付时标注需真机复测项：权限弹窗、本地扫描、在线出声、歌词、通知栏、后台保活、B 站解析
