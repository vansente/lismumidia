# 系统架构设计 + 任务分解 —「无心播放器」综合升级

> 文档性质：增量架构设计，基于 `docs/PRD-UPGRADE.md`（7 项需求 + 主理人 8 项最终裁决）。
> 基线：Electron 28 + React 18 + TypeScript + MUI 5 + Tailwind 3 + zustand 4 + electron-store/better-sqlite3。
> 交付：7 项一次性完成，统一回归（`npm test` 291 基线全绿 + 新增用例）、统一打包（`npm run dist`）。
> 本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 0. 设计总纲与裁决落地表

架构原则：**不引入新框架、不重写现有 MVP**；所有升级以「复用既有能力 + 增量扩展」方式落地。以下能力直接复用，不重新造轮：

| 既有能力 | 位置 | 本升级如何复用 |
|---|---|---|
| IPC 白名单 + `IpcResult` 包裹 | `src/shared/types/ipc.ts`、`src/preload/index.ts` | 新增通道一律进 `IPC` 常量表 + `ElectronAPI`，preload 只暴露白名单，`wrapIpc` 统一错误 |
| 唯一 `HTMLAudioElement` 控制器 | `src/renderer/src/hooks/useAudioPlayer.ts` 的 `audioController` | 扩展 `stop/seek/setMute/setMode/applyEqualizer/pushState/handleCommand`，迷你窗只发命令 |
| 播放状态唯一数据源 | `src/renderer/src/store/playerStore.ts` | 状态只在主窗口 store 变更；主进程仅为镜像，迷你窗只读快照 |
| 流代理 + 缓存旁路 | `src/main/services/StreamProxyService.ts`、`AudioCacheService.ts` | 补 CORS 响应头；缓存落盘回调驱动「播放即入库」 |
| 身份/去重工具 | `shared/utils/history.ts`、`audioCache.ts` | 抽取统一 `songIdentityKey`，与 `historyDedupeKey`/`audioCacheIdentity` 同语义，写 `toHistorySnapshot` |
| 天气获取 + WMO 描述 | `shared/utils/weather.ts`、`DateTimeWeather.tsx` | 抽取共享 `weatherStore`/`useWeather`，新增纯函数 `weatherEffectFromCode`，复用同一 localStorage 缓存 |
| 主题 token | `src/renderer/src/theme.ts`、`tailwind.config.js` | 单 token → MUI Theme + CSS 变量同步工厂 |

主理人 8 项裁决落地（**优先级高于 PRD 中 PM 建议**）：

| ID | 裁决 | 落地位置 |
|---|---|---|
| Q-1 | 天气特效**默认开启** | `defaultSettings.ts` + `SettingsService.getDefault()` 的 `weatherEffectsEnabled: true`；AC-7.1 文案随之更新 |
| Q-2 | 自动并入可删除、删除后再次播放重新加入；P2 总开关本轮做 | `DatabaseService.addHistory` 联动 upsert，播放即重新入库；`autoLibraryEnabled` 开关（默认 true） |
| Q-3 | 搜索不保留过滤本地曲库副作用 | `TitleBar`/`OnlineSourcesPage` 搜索提交不再调 `libraryStore.setFilter` |
| Q-4 | 主窗最小化/隐藏时迷你窗可用，退出时一并关闭 | `miniWindow.ts` 生命周期 + `main/index.ts` 退出钩子 |
| Q-5 | 代理补 CORS | `StreamProxyService.handleRequest` 响应头加 `Access-Control-Allow-Origin: *` |
| Q-6 | 5 套主题色（dark + 4）；桌面歌词窗不跟随换肤 | `themeTokens.ts` 5 套；`DynamicThemeProvider` 对 `window=lyric` 用静态主题 |
| Q-7 | 不改 `package.json.name` / `appId` | 仅改 description/productName/shortcutName/可见文案 |
| Q-8 | 特效在背景图之上、内容之下，降透明度；必要时互斥 | 分层 z-index + 特效 opacity 0.35 + `hideBackgroundWhenEffectsOn` 开关（默认 false） |

---

## Part A — 系统设计

### 1. 实现方案与框架选型

#### 1.1 技术栈（沿用，零新增框架）

Electron 28（多 `BrowserWindow` + contextIsolation 白名单 IPC）、React 18、TypeScript、MUI 5（`createTheme` 工厂）、Tailwind 3（CSS 变量驱动色板）、zustand 4（store）、Web Audio API（浏览器原生，均衡器）、Node `http` + Electron `net`（流代理）、electron-store / better-sqlite3（双适配器持久化）。

**依赖包：无新增**（详见第 6 节）。

#### 1.2 六大技术难点与决策

**难点一：迷你窗与主进程的播放状态镜像、IPC 双向同步（延迟 ≤ 200ms，避免回环）**

- **状态源唯一**：主窗口 renderer 的 `usePlayerStore` + `useAudioPlayer.audioController` 是唯一可写状态源（现有代码注释已确立该原则）。主进程 `MiniStateMirror` 只是**只读转发镜像**，迷你窗只持有**只读快照**。
- **通道分工（单向流，天然无环）**：
  - 控制命令：`迷你窗 → invoke(MINI_COMMAND) → 主进程 → send(PLAYER_COMMAND) → 主窗口 audioController.handleCommand()`。命令是请求-响应，主进程不产生状态。
  - 状态回推：`主窗口 store 变化 → invoke(PLAYER_STATE_PUSH, snapshot) → 主进程更新 Mirror → send(MINI_STATE, snapshot) → 迷你窗渲染`。
  - 迷你窗收到 `MINI_STATE` **只渲染、不回发命令**；命令执行后的状态变化必然经主窗口 store 再回推，因此不构成回环。
  - 初始快照：迷你窗挂载后 `invoke(MINI_GET_STATE)` 从 Mirror 取一次；主窗口 `audioController.pushState()` 挂载后主动推一次。
- **延迟控制**：`PLAYER_STATE_PUSH` 用 zustand `subscribe` 监听，计算"可见子集"（`current/playing/progress/duration/volume/muted/mode/equalizerPreset`），浅比较后推送；`progress` 变化做 **100ms 节流**（高频 `timeupdate` 合并），其余字段立即推。本地 IPC < 10ms，端到端 < 200ms。
- **乱序防护**：snapshot 带自增 `sequence`，迷你窗记录 `lastSequence`，丢弃 `<=` 的旧快照。
- **「停止」语义**：`audioController.stop()` = `audio.pause()` + `audio.currentTime = 0` + `setPlaying(false)` + `setProgress(0)`；不清队列、不换曲目。
- **生命周期**：迷你窗 `alwaysOnTop` + 可拖动（`-webkit-app-region: drag` 拖动区）；主窗口 `minimize/hide` 不关闭迷你窗；`app before-quit/will-quit` 与托盘退出显式 `closeMiniWindow()`；`window-all-closed` 逻辑考虑迷你窗存在，避免孤儿窗。

**难点二：Web Audio 均衡器（作用于实际声音）**

- **单例约束**：`createMediaElementSource(audio)` 对同一元素只能调用一次（第二次抛 `InvalidStateError`）。在 `useAudioPlayer` 初始化 `audio` 后调用一次 `useEqualizer().attach(audio)`，把 source node + `AudioContext` + filter chain 缓存到模块级 `equalizerEngine`。
- **与 src 切换的关系**：`MediaElementAudioSourceNode` 绑定的是**元素**，不是 `src`；切歌时 `audio.src = ...` 不影响 source node，链路持续有效。
- **链路**：`source → lowShelf(200Hz) → peaking(1000Hz, Q=0.9) → highShelf(4000Hz) → destination`。`off` 预设将三个 filter 的 `gain.value` 置 0（保持链路连通，避免断链静音）。
- **CORS（Q-5）**：`createMediaElementSource` 后跨域媒体会被 taint 导致静音。远程流均经本地代理 `http://127.0.0.1:<port>`，而渲染页 origin 是 `file://`（打包）或 `http://localhost:5173`（开发），属跨域。决策：`StreamProxyService` 所有响应补 `Access-Control-Allow-Origin: *` + 暴露 `Accept-Ranges`；`audio.crossOrigin = 'anonymous'`（本地 `file://` 歌不设，避免同源策略副作用）。两者缺一即静音（AC-6.5）。
- **预设表 + 持久化**：`shared/utils/equalizer.ts` 定义 6 档纯数据表（`off/bass/surround/pop/rock/acoustic`），设置页/迷你窗切换 → `settings.patch({ equalizerPreset })` + `audioController.applyEqualizer(preset)`；重启由 `settings.equalizerPreset` 恢复（主窗口挂载时 apply）。

**难点三：曲库并库去重身份键（与历史/缓存同一语义）**

- **统一函数**：新增 `shared/utils/libraryIdentity.ts` 的 `songIdentityKey(song)`：本地按 `filePath`（无则 `id`）；网络优先 `bvid → douyinId → neteaseId`，退化 `source + title + artist + album`（trim + toLowerCase 归一）。与 `historyDedupeKey`（`shared/utils/history.ts`）、`audioCacheIdentity`（`shared/utils/audioCache.ts`）**同源同语义**；该函数同时被这三者重构为调用它，杜绝三套规则漂移。
- **写入快照**：一律 `toHistorySnapshot(song)`（去 `remoteUrl`、B站 `rawUrl` 等过期字段），避免曲库存无效直链。
- **触发点（不动 `useAudioPlayer`，与 T04 解耦）**：
  - 播放即入库：`DatabaseService.addHistory(song)` 内部写 history 后调用 `upsertLibraryAuto(toHistorySnapshot(song))`（现有 `useAudioPlayer` 已调 `api.playlist.addHistory`，无需改 renderer）。
  - 缓存即入库：`AudioCacheService.commitFile` 成功后触发可选回调 `onCommitted(song)`；`main/index.ts` 用 `db.upsertLibraryAuto` 绑定（缓存命中路径 `CACHE_GET` 也 upsert）。
- **去重落点**：`songs` 表加 `identityKey TEXT` 列 + 普通索引（SQLite 增量迁移 `ALTER TABLE ... ADD COLUMN`，JSON 适配器同步字段）；`upsertLibraryAuto` 按 `identityKey` 查重：存在则更新元数据（保留原 `id`，不覆盖用户手动导入信息，只补 `addedAt`/缺失字段），不存在则插入。`listSongs` 读取时再按 `songIdentityKey` 去重一次（双保险，兼容旧数据）。
- **不冲突**：`favorites` / `playlists` / `queue_state` 是独立表/字段，按 `songId` 关联，快照独立存储；并库只写 `songs` 表。手动导入走 `LibraryScanner.importFiles → upsertSong`（按 `filePath`），与并库的 `identityKey` 对本地曲同值，天然同一条（AC-5.3）。
- **删除后再播**：`library:delete` 删除 songs 记录；下次播放 `addHistory` 再次 upsert → 重新加入（Q-2/AC-5.6）。P2 总开关 `autoLibraryEnabled`（默认 true）在 `addHistory`/`onCommitted` 内判断。

**难点四：搜索播放只播当前（保留右键队列能力）**

- 在 `playerStore` 新增 **`playSolo(song)`**：`set({ current: song, queue: [song], currentIndex: 0, playing: true, progress: 0 })` + `saveQueue([song])`。语义干净：只播选中曲，队列即单曲。
- 改造调用点：`GlobalSearchPage.tsx`（播放按钮/双击/右键立即播放经 `searchContextMenu.onPlay` 注入）、`NetworkSourceView.tsx`、`BilibiliSourceView.tsx`、`DouyinSourceView.tsx`、`NeteaseSourceView.tsx` 的 `play()` 统一调用 `playSolo({ ...song, remoteUrl })`。
- **保持不动**：`SongList.tsx:100`、`PlaylistPanel.tsx:131` 仍用 `play(song, songs)`（本地曲库/歌单是用户显式队列操作）。
- 右键「加入队列/下一首/加入歌单/收藏」仍走 `appendToQueue/playNext/addSong/toggleFavorite`，逐项保持（AC-1.3）。

**难点五：主题工厂（token → MUI Theme + CSS 变量）+ 背景图 + 分层**

- `themeTokens.ts` 定义 5 套 token 的色板（primary/background.default/paper/elevated/text/divider）。`renderer/theme.ts` 改为 `createAppTheme(token: ThemeToken): Theme`。
- CSS 变量同步：`DynamicThemeProvider` 在切换 token 时把色板写入 `document.documentElement.style.setProperty('--app-bg' ...)`；`tailwind.config.js` 的 `base/panel/elevated/accent/muted` 改为 `var(--app-*)`，使现有 Tailwind 类（`bg-base`、`text-accent`）零改动跟随换肤。
- 背景图：`settings.backgroundImagePath`（本地绝对路径，IPC `SETTINGS_PICK_IMAGE` 选择 + 扩展名校验）。`BackgroundLayer` 用 `background-image: url(file://...)`，上层半透明遮罩保证可读；文件缺失/损坏回退纯色（IPC 侧 `existsSync` 校验，渲染侧 `onError` 兜底）。
- 分层（Q-8）：`z-index` 背景图 `0` → 天气特效 `1` → 遮罩 `2` → 内容 `3+`；特效 `pointer-events:none`、`opacity:0.35`；可选 `hideBackgroundWhenEffectsOn`（默认 false）在特效开启时隐藏图片。
- **桌面歌词窗独立**：`DynamicThemeProvider` 检测 `?window=lyric`，歌词窗使用静态 dark 基础主题、不写 CSS 变量、不渲染背景/特效层（Q-6/AC-2.3）。

**难点六：天气特效（复用天气状态 + 纯函数映射 + 性能）**

- 抽取共享天气状态：把 `DateTimeWeather.tsx` 内的 fetch/缓存逻辑抽到 `store/weatherStore.ts` + `hooks/useWeather.ts`，复用 localStorage key `datetime-weather-cache-v1` 与 30 分钟刷新；`DateTimeWeather` 与 `WeatherEffects` 订阅**同一 store**，只发一次请求（AC-7 共享缓存）。
- 映射纯函数：`shared/utils/weather.ts` 新增 `weatherEffectFromCode(code): 'sunny' | 'rain' | 'snow' | 'none'`，覆盖 PRD 表格（晴 0/1/2；雨 51-57/61-67/80-82/95-99；雪 71-77/85-86；其余 none），非法值返回 none。
- 性能：CSS 动画（`transform`/`opacity`，少量 DOM 粒子），`pointer-events:none`，`document.visibilitychange` 隐藏时暂停动画，尊重 `prefers-reduced-motion`；失败降级无特效、不弹错。
- **默认开启**（Q-1）：`weatherEffectsEnabled: true`，设置页可关；关闭时不渲染任何特效节点（AC-7.1）。

#### 1.3 架构模式

- 主进程：服务层（`MiniStateMirror` + 现有 services）+ IPC handler 层（新增 `miniHandlers.ts`），窗口管理 `windows/miniWindow.ts`。
- 渲染进程：窗口分流（`App.tsx` 三分支 `main/mini/lyric`）+ 主题提供者（`DynamicThemeProvider`）+ 全局 store（player/settings/weather）+ 单例引擎（`audioController`/`equalizerEngine`）。
- 数据流：**命令上行 / 状态下行** 的单向数据环，主进程不持有业务真值。

---

### 2. 文件清单（相对路径 + 新增/修改 + 职责）

#### 2.1 新增文件

| 路径 | 职责 | 覆盖需求 |
|---|---|---|
| `src/shared/utils/libraryIdentity.ts` | `songIdentityKey(song)` 统一身份键；供 history/audioCache/library 共用 | REQ-5 |
| `src/shared/utils/equalizer.ts` | `EqualizerPreset` 类型、6 档预设参数表、`applyPresetToFilters` 纯函数 | REQ-6 |
| `src/renderer/src/themeTokens.ts` | 5 套主题 token 色板数据（dark/midnight/ocean/forest/sunset） | REQ-2 |
| `src/renderer/src/components/layout/DynamicThemeProvider.tsx` | token→主题+CSS 变量；背景层/特效层挂载；lyric 窗独立 | REQ-2/7 |
| `src/renderer/src/store/weatherStore.ts` | 天气状态共享 store（省请求、供两处订阅） | REQ-7 |
| `src/renderer/src/hooks/useWeather.ts` | 天气获取/缓存 hook（从 DateTimeWeather 抽取） | REQ-7 |
| `src/renderer/src/components/common/WeatherEffects.tsx` | 晴/雨/雪特效层（CSS 动画、可见性暂停、reduced-motion） | REQ-7 |
| `src/main/windows/miniWindow.ts` | 迷你窗 `BrowserWindow` 创建/获取/关闭、生命周期 | REQ-6 |
| `src/main/ipc/miniHandlers.ts` | 迷你窗 IPC handler + `MiniStateMirror` 镜像 | REQ-6 |
| `src/renderer/src/components/mini/MiniPlayerApp.tsx` | 迷你窗根组件（分流入口） | REQ-6 |
| `src/renderer/src/components/mini/MiniControlBar.tsx` | 播放/暂停/停止/上一首/下一首 + 进度 + 音量 + 音效入口 + 拖动区 | REQ-6 |
| `src/renderer/src/hooks/useMiniPlayer.ts` | 迷你窗订阅 `MINI_STATE`、发 `MINI_COMMAND`、sequence 防乱序 | REQ-6 |
| `src/renderer/src/hooks/useEqualizer.ts` | Web Audio 引擎单例：attach(source 单例)、applyPreset、destroy | REQ-6 |
| `src/renderer/src/components/settings/AppearanceSettings.tsx` | 主题色选择 + 背景图选择/预览 + 天气特效开关 + 互斥开关 | REQ-2/7 |
| `src/renderer/src/components/settings/EqualizerSettings.tsx` | 均衡器预设选择 | REQ-6 |
| 测试：`src/renderer/src/__tests__/upgrade-identity.test.ts`、`upgrade-equalizer.test.ts`、`upgrade-weather-effect.test.ts`、`upgrade-mini-state.test.ts`、`upgrade-settings-merge.test.ts`、`upgrade-brand.test.ts` | 覆盖身份键/预设/天气映射/镜像/默认开关/品牌文案 | 全部 |

#### 2.2 修改文件

| 路径 | 改动要点 | 覆盖需求 |
|---|---|---|
| `src/shared/types/models.ts` | `Settings.theme: ThemeToken`、新增 `backgroundImagePath`/`weatherEffectsEnabled`/`equalizerPreset`/`autoLibraryEnabled`/`hideBackgroundWhenEffectsOn`；新增 `ThemeToken`/`EqualizerPreset`/`WeatherEffect` 类型 | REQ-2/6/7 |
| `src/shared/types/ipc.ts` | 新增通道常量、`PlayerStateSnapshot`/`MiniCommand` 类型、`ElectronAPI` 扩展 | REQ-6/2 |
| `src/preload/index.ts` | 暴露 `mini.*`、`settings.pickImage`、`on.playerCommand`/`on.miniState` | REQ-6/2 |
| `src/renderer/src/utils/defaultSettings.ts`、`src/main/services/SettingsService.ts` | 新字段默认值（`theme:'dark'`、`weatherEffectsEnabled:true`、`equalizerPreset:'off'`、`autoLibraryEnabled:true`、`hideBackgroundWhenEffectsOn:false`、`backgroundImagePath:''`） | REQ-1/2/6/7 |
| `src/shared/utils/settings.ts` | 确认展开合并覆盖新标量字段（无需结构改动，补测试） | REQ-2 |
| `src/shared/utils/history.ts`、`src/shared/utils/audioCache.ts` | 重构为调用 `songIdentityKey`，保持对外函数签名不变 | REQ-5 |
| `src/renderer/src/store/playerStore.ts` | 新增 `playSolo(song)` | REQ-1 |
| `src/renderer/src/pages/GlobalSearchPage.tsx`、`components/sources/{Network,Bilibili,Douyin,Netease}SourceView.tsx` | `play()` 改用 `playSolo({...song, remoteUrl})` | REQ-1 |
| `src/renderer/src/components/layout/TitleBar.tsx` | 移除中部搜索框与其 state、去 `setFilter` 副作用、品牌文字改「无心播放器」 | REQ-3/4 |
| `src/renderer/src/pages/OnlineSourcesPage.tsx` | 顶部新增搜索框（复用 `searchStore.setKeyword` + `global-search` 事件 + 切 Tab） | REQ-4 |
| `src/renderer/src/store/searchStore.ts` | `setKeyword` 保持；新增无副作用的 `submit`（不碰 `libraryStore`） | REQ-4 |
| `src/main/services/DatabaseService.ts` | songs 加 `identityKey` 列/索引；`upsertLibraryAuto`、`listSongs` 去重；`addHistory` 联动 | REQ-5 |
| `src/main/services/AudioCacheService.ts` | `onCommitted` 回调 + `commitFile` 触发 | REQ-5 |
| `src/main/ipc/cacheHandlers.ts` | `CACHE_GET` 命中时 upsert 曲库 | REQ-5 |
| `src/main/services/StreamProxyService.ts` | 响应头补 `Access-Control-Allow-Origin` | REQ-6 |
| `src/main/ipc/index.ts` | 注册 `registerMiniHandlers` | REQ-6 |
| `src/main/ipc/settingsHandlers.ts` | `SETTINGS_PICK_IMAGE` 图片选择 + 扩展名校验 | REQ-2 |
| `src/main/index.ts` | 创建迷你窗、Mirror 注入、退出钩子、`onCommitted` 绑定、日志文案改名 | REQ-3/5/6 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | `audioController` 扩展 `stop/seek/setMute/setMode/applyEqualizer/pushState/handleCommand`；挂载 equalizer；订阅状态推送 | REQ-6 |
| `src/renderer/src/hooks/useIpcEvents.ts` | 主窗口订阅 `PLAYER_COMMAND` → `audioController.handleCommand` | REQ-6 |
| `src/renderer/src/App.tsx` | 三分支 `main/mini/lyric`（新增 `window=mini`） | REQ-6 |
| `src/renderer/src/main.tsx` | 用 `DynamicThemeProvider` 替换静态 `ThemeProvider` | REQ-2/7 |
| `src/renderer/src/theme.ts` | 改工厂 `createAppTheme(token)`，保留默认导出兼容 | REQ-2 |
| `src/renderer/src/index.css` | 背景层/特效层/遮罩层 CSS、`@keyframes` 动画、reduced-motion | REQ-2/7 |
| `tailwind.config.js` | 色板改 `var(--app-*)` | REQ-2 |
| `src/renderer/src/components/common/DateTimeWeather.tsx` | 改用 `useWeather`/`weatherStore` | REQ-7 |
| `src/renderer/src/components/settings/SettingsDialog.tsx` | 新增「外观」「音效」Tab | REQ-2/6/7 |
| `src/renderer/src/components/player/PlayerBar.tsx` | 增加「迷你窗」开关按钮 + 音效快捷入口（可选） | REQ-6 |
| `package.json`（description）、`electron-builder.yml`（productName/nsis.shortcutName）、`src/main/windows/mainWindow.ts`（title）、`src/main/services/TrayService.ts`（tooltip/菜单）、`index.html`（`<title>`） | 品牌可见文案改「无心播放器」，**不改 name/appId** | REQ-3 |

---

### 3. 数据结构与接口

#### 3.1 类图（Mermaid classDiagram）

```mermaid
classDiagram
    class Settings {
        +musicFolders: string[]
        +volume: number
        +playMode: PlayMode
        +theme: ThemeToken
        +backgroundImagePath: string
        +weatherEffectsEnabled: boolean
        +equalizerPreset: EqualizerPreset
        +autoLibraryEnabled: boolean
        +hideBackgroundWhenEffectsOn: boolean
        +lyric: LyricStyle
        +shortcuts: Record~ShortcutAction,string~
    }
    class ThemeToken {
        <<enumeration>>
        dark
        midnight
        ocean
        forest
        sunset
    }
    class EqualizerPreset {
        <<enumeration>>
        off
        bass
        surround
        pop
        rock
        acoustic
    }
    class PlayerState {
        +current: Song
        +queue: Song[]
        +currentIndex: number
        +mode: PlayMode
        +playing: boolean
        +progress: number
        +duration: number
        +volume: number
        +muted: boolean
        +play(song, queue) void
        +playSolo(song) void
        +next() void
        +prev() void
    }
    class AudioController {
        +play() void
        +pause() void
        +toggle() void
        +stop() void
        +seek(time) void
        +setVolume(v) void
        +setMute(m) void
        +setMode(m) void
        +applyEqualizer(p) void
        +pushState() void
        +handleCommand(cmd) void
        +handleAction(a) void
    }
    class EqualizerEngine {
        -ctx: AudioContext
        -source: MediaElementAudioSourceNode
        -low: BiquadFilterNode
        -mid: BiquadFilterNode
        -high: BiquadFilterNode
        -attached: boolean
        +attach(audio) void
        +applyPreset(p) void
        +destroy() void
    }
    class PlayerStateSnapshot {
        +current: Song
        +playing: boolean
        +progress: number
        +duration: number
        +volume: number
        +muted: boolean
        +mode: PlayMode
        +equalizerPreset: EqualizerPreset
        +sequence: number
    }
    class MiniCommand {
        +type: MiniCommandType
        +value: number|string|boolean
    }
    class MiniStateMirror {
        -snapshot: PlayerStateSnapshot
        +update(s) void
        +get() PlayerStateSnapshot
        +broadcastToMini() void
    }
    class MiniWindowManager {
        -win: BrowserWindow
        +create() BrowserWindow
        +get() BrowserWindow
        +close() void
    }
    class DatabaseService {
        +upsertLibraryAuto(song) void
        +upsertSong(song) void
        +listSongs(filter) Song[]
        +addHistory(song) void
        +deleteSong(id) void
    }
    class AudioCacheService {
        +onCommitted: (song)=>void
        +commitFile(tmp, final) void
        +createCacheSink(song, mime) CacheSink
    }
    class StreamProxyService {
        +register(track, song) string
        -handleRequest(req, res) void
    }
    class WeatherStore {
        +weather: WeatherInfo
        +city: string
        +loading: boolean
        +load() Promise
    }
    class WeatherEffects {
        +effect: WeatherEffect
        +enabled: boolean
        +render() JSX
    }
    class SongIdentity {
        <<module>>
        +songIdentityKey(song) string
    }
    class HistoryUtil {
        <<module>>
        +historyDedupeKey(song) string
        +toHistorySnapshot(song) Song
    }
    class AudioCacheUtil {
        <<module>>
        +audioCacheIdentity(song) string
        +audioCacheKey(song) string
    }
    class ThemeFactory {
        <<module>>
        +createAppTheme(token) Theme
        +applyCssVariables(token) void
    }
    class IPC {
        <<module>>
        +IPC: Record~string,string~
        +wrapIpc(fn) IpcResult
    }

    Settings --> ThemeToken : theme
    Settings --> EqualizerPreset : equalizerPreset
    PlayerState "1" --> "0..*" Song : queue
    AudioController ..> PlayerState : mutates
    AudioController --> EqualizerEngine : applyEqualizer
    AudioController ..> PlayerStateSnapshot : pushState
    EqualizerEngine --> EqualizerPreset : applies
    MiniStateMirror "1" o-- "1" PlayerStateSnapshot : holds
    MiniStateMirror ..> MiniCommand : not used
    MiniWindowManager ..> MiniStateMirror : broadcasts
    DatabaseService ..> SongIdentity : dedupe by
    DatabaseService ..> HistoryUtil : toHistorySnapshot
    AudioCacheService --> DatabaseService : onCommitted upsert
    StreamProxyService --> AudioCacheService : CORS + cache
    WeatherEffects --> WeatherStore : subscribes
    WeatherStore ..> WeatherInfo : holds
    ThemeFactory ..> Settings : reads theme
    HistoryUtil ..> SongIdentity : delegates
    AudioCacheUtil ..> SongIdentity : delegates
    IPC ..> MiniStateMirror : PLAYER_STATE_PUSH
    AudioController ..> IPC : PLAYER_COMMAND out
```

#### 3.2 关键接口签名（TypeScript）

```ts
// ---- shared/types/models.ts ----
export type ThemeToken = 'dark' | 'midnight' | 'ocean' | 'forest' | 'sunset';
export type EqualizerPreset = 'off' | 'bass' | 'surround' | 'pop' | 'rock' | 'acoustic';
export type WeatherEffect = 'sunny' | 'rain' | 'snow' | 'none';

export interface Settings {
  // ...现有字段不变
  theme: ThemeToken;                       // 原 'dark'
  backgroundImagePath: string;             // '' 表示无背景
  weatherEffectsEnabled: boolean;          // 默认 true（Q-1）
  equalizerPreset: EqualizerPreset;        // 默认 'off'
  autoLibraryEnabled: boolean;             // 默认 true（Q-2 P2）
  hideBackgroundWhenEffectsOn: boolean;    // 默认 false（Q-8）
}

// ---- shared/types/ipc.ts：新增通道 ----
export const IPC = {
  // ...现有
  MINI_OPEN: 'mini:open',                    // invoke 主窗口/托盘→主进程
  MINI_CLOSE: 'mini:close',                  // invoke 迷你窗→主进程
  MINI_COMMAND: 'mini:command',              // invoke 迷你窗→主进程
  MINI_GET_STATE: 'mini:get-state',          // invoke 迷你窗→主进程
  MINI_STATE: 'mini:state',                  // event 主进程→迷你窗
  PLAYER_COMMAND: 'player:command',          // event 主进程→主窗口
  PLAYER_STATE_PUSH: 'player:state-push',    // invoke 主窗口→主进程
  SETTINGS_PICK_IMAGE: 'settings:pick-image',// invoke
} as const;

export interface PlayerStateSnapshot {
  current: Song | null;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  muted: boolean;
  mode: PlayMode;
  equalizerPreset: EqualizerPreset;
  sequence: number;
}
export type MiniCommandType =
  | 'play' | 'pause' | 'toggle' | 'stop' | 'next' | 'prev'
  | 'seek' | 'volume' | 'mute' | 'mode' | 'equalizer';
export interface MiniCommand {
  type: MiniCommandType;
  value?: number | string | boolean;
}

export interface ElectronAPI {
  // ...现有
  mini: {
    open: () => Promise<IpcResult<void>>;
    close: () => Promise<IpcResult<void>>;
    command: (cmd: MiniCommand) => Promise<IpcResult<void>>;
    getState: () => Promise<IpcResult<PlayerStateSnapshot>>;
  };
  settings: { /* ...现有 */ pickImage: () => Promise<IpcResult<string | null>>; };
  on: {
    // ...现有
    miniState: (cb: (s: PlayerStateSnapshot) => void) => () => void;
    playerCommand: (cb: (c: MiniCommand) => void) => () => void;
  };
}

// ---- renderer/hooks/useAudioPlayer.ts：扩展控制器 ----
export interface AudioController {
  play(): void; pause(): void; toggle(): void; stop(): void;
  seek(time: number): void;
  setVolume(v: number): void; setMute(m: boolean): void; setMode(m: PlayMode): void;
  applyEqualizer(p: EqualizerPreset): void;
  pushState(): void;
  handleCommand(cmd: MiniCommand): void;
  handleAction(a: ShortcutAction): void;
}

// ---- shared/utils/libraryIdentity.ts ----
export function songIdentityKey(song: Song | PlayHistoryItem | string): string;

// ---- shared/utils/equalizer.ts ----
export interface EqualizerGains { low: number; mid: number; high: number; midQ: number }
export const EQUALIZER_PRESETS: Record<EqualizerPreset, EqualizerGains>;
export function applyPresetToFilters(
  filters: { low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode },
  preset: EqualizerPreset,
): void;

// ---- shared/utils/weather.ts ----
export function weatherEffectFromCode(code: number): WeatherEffect;

// ---- main/services/DatabaseService.ts ----
upsertLibraryAuto(song: Song): void;   // 按 identityKey 去重 upsert，受 autoLibraryEnabled 控制
listSongs(filter?: string): Song[];    // 读取再按 songIdentityKey 去重
```

---

### 4. 程序调用流程（时序图）

> 独立的 Mermaid 源文件见 `docs/sequence-diagram-upgrade.mermaid`（避免覆盖旧版 MVP 的 `sequence-diagram.mermaid`）。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant Mini as MiniPlayerApp<br/>(useMiniPlayer)
    participant Pre as preload
    participant Main as 主进程<br/>(miniHandlers/Mirror)
    participant Win as 主窗口<br/>(useIpcEvents)
    participant AC as audioController<br/>(useAudioPlayer)
    participant Audio as HTMLAudioElement
    participant EQ as EqualizerEngine

    Note over U,EQ: 场景 A — 迷你窗点击播放 → IPC → 主窗 audioController → 状态回推
    U->>Mini: 点击播放
    Mini->>Pre: invoke(MINI_COMMAND, {type:'toggle'})
    Pre->>Main: ipcRenderer.invoke('mini:command')
    Main->>Win: webContents.send(PLAYER_COMMAND, cmd)
    Win->>AC: audioController.handleCommand(cmd)
    alt 当前未播放
        AC->>EQ: ensure attach(audio) 单例
        AC->>Audio: play()
        Audio-->>AC: play resolved
        AC->>AC: setPlaying(true) → store 变化
    else 当前播放中
        AC->>Audio: pause()
        AC->>AC: setPlaying(false)
    end
    AC->>Main: invoke(PLAYER_STATE_PUSH, snapshot{sequence++})
    Main->>Main: Mirror.update(snapshot)
    Main->>Mini: send(MINI_STATE, snapshot)
    Mini->>Mini: sequence > lastSequence ? 渲染 : 丢弃
    Note over Mini: 只渲染，不回发命令（无回环）

    Note over U,EQ: 场景 B — 迷你窗「停止」= pause + seek(0)
    U->>Mini: 点击停止
    Mini->>Pre: invoke(MINI_COMMAND,{type:'stop'})
    Pre->>Main: 转发
    Main->>Win: send(PLAYER_COMMAND)
    Win->>AC: handleCommand('stop')
    AC->>Audio: pause(); currentTime=0
    AC->>AC: setPlaying(false); setProgress(0)
    AC->>Main: PLAYER_STATE_PUSH(snapshot)
    Main->>Mini: MINI_STATE(snapshot)

    Note over U,EQ: 场景 C — 搜索播放单曲 → resolve → 入库去重
    U->>Win: 点击搜索结果「播放」
    Win->>Pre: invoke(SOURCE_RESOLVE, song)
    Pre->>Main: source:resolve
    Main->>Main: SourceManager.resolve → proxy.register(track,song) 返回代理 URL
    Main-->>Win: IpcResult(remoteUrl)
    Win->>Win: playerStore.playSolo({...song, remoteUrl})
    Note over Win: queue=[当前曲]，不含其他搜索结果
    Win->>Pre: invoke(HISTORY_ADD, snapshot)
    Pre->>Main: history:add
    Main->>Main: DatabaseService.addHistory(song)
    Main->>Main: upsertLibraryAuto(toHistorySnapshot(song))
    Main->>Main: songIdentityKey 查重 → 存在更新/不存在插入
    Main-->>Win: IpcResult(void)
    Win->>AC: currentId 变化 → 切歌 effect
    AC->>Audio: src=remoteUrl (crossOrigin) → load() → play()
    Audio-->>EQ: MediaElementAudioSourceNode 链路（仅创建一次）
    EQ-->>Audio: 滤波后声音 → destination
```

---

### 5. 待明确事项与默认决策（不阻塞实现）

| # | 歧义点 | 默认决策 |
|---|---|---|
| 1 | 背景图 + 特效同时开启可读性 | 默认叠加，特效 `opacity:0.35`；提供 `hideBackgroundWhenEffectsOn` 开关（默认 false），用户可选互斥 |
| 2 | 天气接口失败时特效 | 降级为无特效、不弹错；`weatherEffectsEnabled` 仍为 true，但 `effect==='none'` |
| 3 | 迷你窗是否显示桌面歌词/封面大图 | 不做；仅小封面 + 曲名/歌手 + 进度 + 音量 + 5 控制键 + 音效入口 |
| 4 | 状态推送频率 | `progress` 100ms 节流，其他字段立即；sequence 防乱序 |
| 5 | 均衡器对本地 `file://` 音频 | `MediaElementAudioSourceNode` 同源可用；只有远程代理流设 `crossOrigin='anonymous'` |
| 6 | P2「不再自动并入曲库」总开关 | 本轮实现 `autoLibraryEnabled`（默认 true），设置页「常规」分组 |
| 7 | 均衡器自定义频段滑块（P2b） | 本轮只做预设；自定义滑块留后续，接口 `applyPresetToFilters` 已预留扩展点 |
| 8 | 迷你窗外观跟随主题（P2 REQ-6b） | 本轮迷你窗用同一 CSS 变量主题（自然跟随）；背景图/特效不进迷你窗 |
| 9 | `identityKey` 列迁移 | SQLite 增量 `ALTER TABLE` + JSON 适配器同步；旧数据读取时按 `songIdentityKey` 兜底去重 |

---

## Part B — 任务分解

### 6. 依赖包清单

**无新增依赖。** 说明与替代方案：

- 图片背景选择：复用 Electron `dialog.showOpenDialog`（`settingsHandlers`），零新增。
- 动画：`@keyframes` + `transform/opacity`，零新增（不引入动画库）。
- 均衡器：Web Audio API 浏览器原生，零新增。
- 主题：MUI `createTheme` + CSS 变量，零新增。

### 7. 任务列表（5 项，按依赖顺序；T02–T05 均只依赖 T01，可并行）

> 规则约束：≤5 任务、每任务 ≥3 文件、T01 为基础设施（类型/默认值/IPC/共享工具/品牌底座一次性落地）。

#### T01 — 基础设施与共享契约（P0，依赖：无）

- **对应需求**：REQ-2/3/5/6/7 的公共底座。
- **源文件**：`shared/types/models.ts`、`shared/types/ipc.ts`、`preload/index.ts`、`renderer/src/utils/defaultSettings.ts`、`main/services/SettingsService.ts`、`shared/utils/settings.ts`、`shared/utils/libraryIdentity.ts`（新）、`shared/utils/equalizer.ts`（新）、`shared/utils/history.ts`、`shared/utils/audioCache.ts`、`shared/utils/weather.ts`（加映射函数）、`renderer/src/themeTokens.ts`（新）、`package.json`、`electron-builder.yml`、`index.html`。
- **要点**：一次性定义全部新类型/通道/默认值/共享纯函数；`historyDedupeKey`/`audioCacheIdentity` 重构为委托 `songIdentityKey`；`weatherEffectsEnabled:true`；品牌可见文案（保留 name/appId）。
- **验收点**：`npm run typecheck` 通过；纯函数单测（身份键、预设表、天气映射 5 类、settings 合并默认值）全绿；`grep` 无「音乐播放器」用户可见残留（name/appId 除外）。

#### T02 — 搜索播放单曲 + 搜索框迁移（P0，依赖：T01）

- **对应需求**：REQ-1、REQ-4、REQ-3（可见文案）。
- **源文件**：`renderer/src/store/playerStore.ts`、`renderer/src/pages/GlobalSearchPage.tsx`、`renderer/src/components/sources/NetworkSourceView.tsx`、`BilibiliSourceView.tsx`、`DouyinSourceView.tsx`、`NeteaseSourceView.tsx`、`renderer/src/components/layout/TitleBar.tsx`、`renderer/src/pages/OnlineSourcesPage.tsx`、`renderer/src/store/searchStore.ts`、`main/windows/mainWindow.ts`、`main/services/TrayService.ts`、`main/index.ts`（日志文案）。
- **要点**：`playSolo`；5 处搜索播放改造且不碰 `SongList`/`PlaylistPanel`；搜索框迁入在线音乐页、去 `setFilter` 副作用；标题栏品牌改名。
- **验收点**：AC-1.1~1.5、AC-4.1~4.4、AC-3.1~3.4；相关单测（global-search/context-menu/playerStore + 新增）全绿。

#### T03 — 播放历史与缓存并入曲库、身份键去重（P0，依赖：T01）

- **对应需求**：REQ-5（含 P2 总开关）。
- **源文件**：`main/services/DatabaseService.ts`、`main/services/AudioCacheService.ts`、`main/ipc/cacheHandlers.ts`、`shared/utils/libraryIdentity.ts`（T01 建、本任务消费）、测试 `upgrade-identity.test.ts`。
- **要点**：songs 表 `identityKey` 列/索引 + 双适配器；`upsertLibraryAuto`；`addHistory` 联动；缓存 `onCommitted` 回调 + `CACHE_GET` 命中 upsert；`listSongs` 读取去重；`autoLibraryEnabled` 开关。
- **验收点**：AC-5.1~5.6；不碰 `favorites`/`playlists` 数据；重复播放/缓存命中/手动导入同 `filePath` 均只 1 条。

#### T04 — 独立悬浮迷你窗 + 状态镜像 + 均衡器引擎（P0，依赖：T01）

- **对应需求**：REQ-6（迷你窗 + 音效引擎 + CORS）。
- **源文件**：`main/windows/miniWindow.ts`（新）、`main/ipc/miniHandlers.ts`（新）、`main/ipc/index.ts`、`main/index.ts`、`renderer/src/components/mini/MiniPlayerApp.tsx`（新）、`MiniControlBar.tsx`（新）、`renderer/src/hooks/useMiniPlayer.ts`（新）、`renderer/src/hooks/useEqualizer.ts`（新）、`renderer/src/hooks/useAudioPlayer.ts`、`renderer/src/hooks/useIpcEvents.ts`、`renderer/src/App.tsx`、`main/services/StreamProxyService.ts`。
- **要点**：单向命令/状态环 + sequence 防乱序 + 100ms 节流；`stop`=pause+seek(0)；Web Audio source 单例 + 6 档 preset；代理补 CORS；退出无孤儿窗。
- **验收点**：AC-6.1~6.6；镜像/命令单测 + 生命周期单测；远程流开音效不静音。

#### T05 — 主题换肤 + 自定义背景 + 天气特效 + 设置界面（P1，依赖：T01）

- **对应需求**：REQ-2、REQ-7、REQ-6（均衡器 UI）。
- **源文件**：`renderer/src/theme.ts`、`renderer/src/main.tsx`、`renderer/src/components/layout/DynamicThemeProvider.tsx`（新）、`renderer/src/components/common/WeatherEffects.tsx`（新）、`renderer/src/store/weatherStore.ts`（新）、`renderer/src/hooks/useWeather.ts`（新）、`renderer/src/components/common/DateTimeWeather.tsx`、`renderer/src/components/settings/AppearanceSettings.tsx`（新）、`EqualizerSettings.tsx`（新）、`SettingsDialog.tsx`、`renderer/src/index.css`、`tailwind.config.js`、`main/ipc/settingsHandlers.ts`、`renderer/src/components/player/PlayerBar.tsx`。
- **要点**：5 套主题 token → MUI + CSS 变量；背景图选择/校验/遮罩；天气特效分层 + 默认开启 + 性能约束；桌面歌词窗独立；均衡器预设 UI。
- **验收点**：AC-2.1~2.4、AC-7.1~7.5、AC-6.4；换肤即时+持久化； lyric 窗不受影响；天气映射纯函数单测。

> 并行说明：T02/T03/T04/T05 文件集合互不重叠（关键切分：`playerStore` 仅 T02 改、`useAudioPlayer` 仅 T04 改、`DatabaseService` 仅 T03 改、`App.tsx` 仅 T04 改、`main.tsx/theme` 仅 T05 改），可在 T01 完成后并行实现；T02/T03 修改测试基线，需统一回归。

### 8. 共享知识（跨文件约定）

1. **身份键**：所有曲库去重统一用 `songIdentityKey`；写库快照一律 `toHistorySnapshot`（去 `remoteUrl`/B站 `rawUrl`）；`historyDedupeKey`/`audioCacheIdentity` 与之同源，禁止新增第四套规则。
2. **IPC 命名**：`mini:*` 迷你窗、`player:*` 播放命令/状态、`settings:pick-image` 选图；所有 handler 用 `wrapIpc` 包 `IpcResult{code,data,message}`；通道常量只在 `IPC` 表定义。
3. **状态流**：命令上行（`MINI_COMMAND`→`PLAYER_COMMAND`）、状态下行（`PLAYER_STATE_PUSH`→`MINI_STATE`）；真值只在主窗口 store；迷你窗只读快照 + `sequence` 防乱序；状态字段以 `PlayerStateSnapshot` 为准。
4. **主题 token 命名**：`--app-bg`/`--app-panel`/`--app-elevated`/`--app-accent`/`--app-accent-dark`/`--app-text`/`--app-muted`/`--app-divider`；Tailwind 色板引用同名 CSS 变量；lyric 窗不注入。
5. **默认开关值**：`weatherEffectsEnabled:true`（Q-1）、`equalizerPreset:'off'`、`theme:'dark'`、`backgroundImagePath:''`、`autoLibraryEnabled:true`、`hideBackgroundWhenEffectsOn:false`；旧配置缺字段由 `mergeSettingsWithDefaults` 补齐。
6. **停止语义**：`stop()` = `pause()` + `seek(0)`，不清队列、不改当前曲。
7. **CORS**：远程代理流必须 `Access-Control-Allow-Origin:*` + `audio.crossOrigin='anonymous'`；本地 `file://` 不设 crossOrigin。
8. **窗口分流**：`?window=mini` → 迷你窗、`?window=lyric` → 桌面歌词、无参数 → 主界面；三者共用同一 preload 与 `electronAPI`。
9. **品牌**：用户可见名统一「无心播放器」；`package.json.name`/`appId: com.windows.musicplayer` 保持不变（升级后配置/缓存目录兼容）。
10. **测试基线**：28 files / 291 tests 必须全绿；新增用例覆盖身份键/预设/天气映射/镜像/默认开关/品牌文案。

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 基础设施与共享契约<br/>P0 · 类型/IPC/默认值/共享工具/品牌"]
    T02["T02 搜索单曲播放 + 搜索框迁移<br/>P0 · REQ-1/3/4"]
    T03["T03 曲库并库去重<br/>P0 · REQ-5"]
    T04["T04 迷你悬浮窗 + 状态镜像 + 均衡器<br/>P0 · REQ-6"]
    T05["T05 主题/背景/天气特效 + 设置界面<br/>P1 · REQ-2/6/7"]

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T01 --> T05

    T02 --> REG["统一回归 npm test + npm run dist"]
    T03 --> REG
    T04 --> REG
    T05 --> REG

    classDef base fill:#1c1c1f,stroke:#4fd1c5,color:#f3f4f6;
    classDef task fill:#26262a,stroke:#9ca3af,color:#f3f4f6;
    classDef done fill:#143b4f,stroke:#38bdf8,color:#e0f7ff;
    class T01 base;
    class T02,T03,T04,T05 task;
    class REG done;
```

---

## 交付清单

- 本文：`docs/ARCHITECTURE-UPGRADE.md`
- 类图：`docs/class-diagram-upgrade.mermaid`
- 时序图：`docs/sequence-diagram-upgrade.mermaid`
- 回归：291 基线测试 + 新增 6 组用例全绿；`npm run typecheck` 通过；`npm run dist` 产物名/快捷方式/标题/托盘文案均为「无心播放器」。
