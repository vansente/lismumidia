# 增量 PRD —「lismumidia」迷你窗频谱 / 托盘图标 / 当前播放菜单 / B站置顶 / 付费过滤 / 淡蓝主题（UPGRADE5）

> **文档性质**：增量 PRD。仅描述本次相对 UPGRADE1~4 的变更，可引用 `docs/PRD-UPGRADE.md` ~ `PRD-UPGRADE4.md`、`docs/ARCHITECTURE-UPGRADE4.md`，**不重写既有文档、不改动已交付能力**。
> **交付基线**：现有 64 files / 557 tests（实测 `it/test` 计数）；Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand，沿用既有技术栈，**零新增依赖**。
> **路径**：本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 1. 项目信息

| 项 | 内容 |
|---|---|
| Language | 中文（与用户需求一致） |
| Programming Language | 沿用现有技术栈：Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand（不引入新框架/新依赖） |
| Project Name | `wuxin_player_upgrade5` |
| 基线 | UPGRADE1~4 已交付；64 files / 557 tests；主进程 / preload 白名单 IPC / 渲染进程架构；品牌 lismumidia |
| 本轮范围 | 6 项需求一次性交付（P0 全部），统一回归后打包；P1/P2 为可选增强 |

### 原始需求复述（6 项 + 已确认决策，务必逐条落实）

| # | 原始需求 | 已确认决策（主理人/用户裁决，优先级最高） | 对应 REQ |
|---|---|---|---|
| 1 | 迷你窗加例图那样的动态特效（多柱频谱柱状图，红→黄→绿渐变、柱子跳动、底部光点散落） | 用户附例图确认：做成**多柱频谱柱状图**，替换当前单个装饰层的 scale/translateY 缩放。 | REQ-1 |
| 2 | 任务栏图标（例图为 Windows 托盘区） | 问题定性 = **最小化到托盘后托盘区没有 lismumidia 图标、无法恢复窗口**；需真实 `.ico` 资源，Tray 与窗口均引用。 | REQ-2 |
| 3 | 当前播放增加菜单（例图为搜索结果右键菜单） | 给**播放条 PlayerBar 的当前播放歌曲信息区**加与搜索结果一致的右键菜单。 | REQ-3 |
| 4 | 搜索结果里 B站结果置顶 | 固定分组顺序 `bilibili > netease-search > qq > kugou > 其它`，来源徽标保持。 | REQ-4 |
| 5 | 付费音源处理 | **自动跳过付费/VIP 歌**，搜索结果只展示能免费播放的；合规红线：不破解 VIP、不伪造签名、不碰付费内容。 | REQ-5 |
| 6 | 整体 UI 淡蓝立体（淡蓝为主调、柔和舒服、按钮重新设计凸显立体化） | **新增一套「淡蓝」主题并设为默认**，保留现有 5 套（dark/midnight/ocean/forest/sunset）不动；立体按钮用 MUI styleOverrides + box-shadow，token 化不硬编码色。 | REQ-6 |

---

## 2. 可行性依据（源码实证，架构/开发直接采用，无需重复验证）

### 2.1 六项现状定位（逐条对应改动面）

| 项 | 现状（源码实证） | 本轮改动要点 |
|---|---|---|
| 频谱 | `MiniControlBar.tsx:30-63` 单个 `decorRef` 装饰层读 `audioLevelRef`（0..1 单值）做 `scale/translateY`；`useMiniPlayer.ts:19` 单值 ref；`ipc.ts:145/152` `PLAYER_AUDIO_LEVEL`/`MINI_AUDIO_LEVEL` 只传单值；`audioLevel.ts` 有 `normalizeAudioLevel`/`shouldEmitLevel`；`useEqualizer.ts:114-121` 已挂 `AnalyserNode`（fftSize=256, 128 bins, smoothing=0.75, `levelBuffer`），`useAudioPlayer.ts:683-757` 已有 30fps 采样 rAF、暂停/关闭/reduced-motion 归零逻辑 | IPC 载荷升级为**频段数组**（16 段），单值调用方降级为均匀能量或静默；渲染层改为多柱 rAF 直改 DOM |
| 托盘图标 | `TrayService.ts:6-8` 内嵌 base64 PNG 作为 `nativeImage`；`mainWindow.ts:30-47` 未设 `icon`；`build/` 目录只有 `installer.nsh`，无 `.ico`；`electron-builder.yml` 已设 `buildResources: build` | 新增 `build/icon.ico`（零依赖合成），Tray + BrowserWindow 引用，builder 打包引用 |
| 当前播放菜单 | `PlayerBar.tsx:77-145` 只有控制键/进度/音量，**无歌曲信息区**（当前歌曲信息在右侧栏 `TrackInfo.tsx`）；`SongContextMenu.tsx` 已存在且被 `GlobalSearchPage.tsx:281-289` 使用；`searchContextMenu.ts` 已抽出五个业务回调纯函数 | PlayerBar 增加紧凑歌曲信息区并绑定右键，复用 `SongContextMenu` + `createSearchContextMenuHandlers` |
| B站置顶 | `searchUtils.ts:55-67` `groupSongsBySource()` 用 `Map` 插入序（谁先返回谁在前） | 改为固定分组顺序排序，徽标 `sourceBadgeLabel` 不变 |
| 付费过滤 | 网易云 `NeteaseSearchSource.ts:64` 已按 `fee === 1` 跳过；酷狗 `mapKugouSong`（`:55`）已按 `PayType > 0` 跳过、resolve 按 `pay_type/privilege` 降级（`:129-140`）；QQ `mapQqSong` 未读 `fee`，resolve 拿不到直链才降级（`:201`） | 搜索阶段补齐 QQ `fee`、酷狗 `privilege` 过滤；resolve 兜底保留；过滤后空态中文提示 |
| 淡蓝主题 | `models.ts:8` `ThemeToken` 5 值；`themeTokens.ts:32-98` 5 套 palette + ORDER/LABELS + `normalizeThemeToken`（非法回退 dark）；`theme.ts:9-50` `createTheme` 硬编码 `mode:'dark'`；`DynamicThemeProvider.tsx:52-66` 写 CSS 变量；`settings.ts:5/36` 合法 token 数组回退 dark；`defaultSettings.ts:36` `theme:'dark'`；`AppearanceSettings.tsx:30-53` 按 ORDER 渲染色卡 | 扩展第 6 套 `lightblue` 并设默认；`mode` 数据化；立体按钮 MUI styleOverrides（token 化）；更新主题一致性测试常量 |

### 2.2 关键技术约束（红线，务必遵守）

1. **频谱 IPC 契约升级须向后兼容**：`PLAYER_AUDIO_LEVEL`（上行）/`MINI_AUDIO_LEVEL`（下行）改为承载频段数组（`number[]`，建议 16 段 0..1）。新接收方需兼容旧单值调用方（单值 → 均匀能量填满各柱，或静默降级），旧测试替身缺方法时 noop，不得抛错。主进程 `miniHandlers.ts:129-135` 广播、preload `ElectronAPI` 类型、`api/index.ts` 桥接、`useMiniPlayer` ref、`MiniControlBar` rAF 均需同步。
2. **默认点播必须出声（红线，前几轮栽过两次）**：律动默认开（`miniRhythmMotionEnabled !== false`），默认会在用户手势栈内 `attach + resume` Web Audio。**本轮频谱改造只复用现有 `AnalyserNode`，绝不改变 `useAudioPlayer.ts:253-300` 的 `ensureWebAudio`/`unlockOnGesture`/`applyAudioSetting` 时序**，不在模块初始化/切歌 effect/设置页渲染中 attach，不把 `resume()` 移到 `await` 之后。改完必须回归「冷启动点播出声」「切歌出声」「开 EQ 不静音」三类用例。
3. **托盘图标须真实 `.ico` 资源**：zero 新增依赖优先（Node 内置 `node:zlib` 合成 PNG 帧 + ICO 容器，或直接内置预生成 base64 ICO 落盘）；electron-builder `buildResources/icon.ico` + `BrowserWindow.icon` + `Tray` 引用，运行时路径需兼容 dev 与打包（`app.getAppPath()`/`process.resourcesPath` 回退），文件缺失时回退现有 base64 data URL，保证测试与异常环境不崩。
4. **主题新增须全链条扩展**：`ThemeToken` 加 `'lightblue'` → `THEME_TOKENS`/`THEME_TOKEN_ORDER`/`THEME_LABELS` → `theme.ts` palette mode → `shared/utils/settings.ts` 合法数组 → `defaultSettings.ts` 默认主题；`theme-consistency.test.ts:16` 断言 `THEME_TOKEN_ORDER` 长度由 5 改 6，且新主题 rgb 键集合与 dark 一致、CSS 变量/Tailwind 映射自动覆盖。
5. **立体按钮 token 化**：MUI `components.MuiButton/MuiIconButton.styleOverrides` 的 `box-shadow`/`::before` 高光必须用 `rgb(var(--app-accent) / …)` 这类 CSS 变量表达，**不得硬编码主题色**（遵循主题统一教训，`theme-consistency.test.ts:45-78` 会扫描硬编码色）。
6. **合规红线**：只读公开搜索 / 公开直链；付费处理**只做过滤**，不破解 VIP、不解密、不伪造签名、不碰付费内容。所有联网请求仍在主进程（无 CORS），经 IPC 白名单回传。

### 2.3 复用基础设施（不重写）

| 既有能力 | 位置 | 本轮复用方式 |
|---|---|---|
| `AnalyserNode` + 30fps 采样 + 暂停/关闭/reduced-motion 归零 | `useEqualizer.ts:114-137`、`useAudioPlayer.ts:683-757`、`audioLevel.ts` | 频谱分桶在此采样循环内扩展，不改手势栈 |
| 轻量 IPC 能量事件（不污染快照节流） | `miniHandlers.ts:127-135`、`ipc.ts:145/152`、`preload/index.ts:92/104` | 载荷单值 → 数组，保留轻量事件语义 |
| `SongContextMenu` + `createSearchContextMenuHandlers` | `components/library/SongContextMenu.tsx`、`utils/searchContextMenu.ts` | 当前播放菜单直接复用，不新造菜单组件 |
| `groupSongsBySource` / `sourceBadgeLabel` | `utils/searchUtils.ts` | 加固定分组序，徽标复用 |
| `mapQqSong`/`mapKugouSong`/网易云 fee 过滤 | `main/sources/QQSource.ts`、`KugouSource.ts`、`NeteaseSearchSource.ts` | 搜索阶段过滤纯函数扩展 |
| ThemeToken → MUI Theme + CSS 变量 | `themeTokens.ts`、`theme.ts`、`DynamicThemeProvider.tsx`、`tailwind.config.js` | 第 6 套主题沿用同一通道，自动获得 CSS 变量 |

---

## 3. 产品定义

### 产品目标（3 个正交目标）

1. **看得见节奏**：迷你窗以多柱频谱柱状图直观呈现低/中/高频能量跳动，性能可控、可降级、不干扰播放与既有交互。
2. **找得到、点得准**：托盘图标可见可恢复、当前播放可右键操作、B站结果置顶、付费歌自动过滤，用户每次点击都落到「能恢复、能操作、能免费播放」的结果上。
3. **看着舒服**：新增淡蓝立体主题并设为默认，柔和浅蓝背景 + 立体阴影按钮，原有 5 套主题零回归。

### 用户故事

| ID | 用户故事 |
|---|---|
| US-1 | 作为用户，我希望迷你窗像例图那样有多柱跳动的彩色频谱，一眼看出音乐在动，暂停时安静下来。 |
| US-2 | 作为用户，我把窗口最小化到托盘后，希望托盘区能看到 lismumidia 图标，双击就能恢复窗口。 |
| US-3 | 作为用户，我希望在播放条当前歌曲上右键就能收藏、加入歌单、下一首播放，不用切到搜索结果页。 |
| US-4 | 作为用户，我希望搜索结果里 B站内容排在最前、付费歌不出现，点开的每一首都能免费播放。 |
| US-5 | 作为用户，我希望默认打开就是柔和舒服的淡蓝主题，按钮有立体质感，也可以换回原来的主题。 |

---

## 4. 技术规范 — 需求池（P0 / P1 / P2）

> P0 全部在本发布范围；P1/P2 为可选增强，不阻塞发布。

### P0 — Must have

#### REQ-1 迷你窗多柱频谱柱状图（对应 US-1；需求 1）

**变更点**

- **频段数据来源**：复用 `equalizerEngine` 的 `AnalyserNode`（`useEqualizer.ts`）。建议 `fftSize` 提到 `512`（`frequencyBinCount=256`）以获得更细的低频分辨率；`getByteFrequencyData(buffer)` 后按**对数/Mel 式分桶**聚合为 **16 段** 0..1 能量（低频窄桶、高频宽桶，避免线性分桶导致高频段常年为空）。每桶取区间内 `max`（或 `max*0.7+avg*0.3`），除以 255 后适度增益并 clamp 到 0..1。
  - 纯函数建议落在 `shared/utils/audioLevel.ts`：新增 `buildSpectrumBands(buffer, bandCount=16): number[]`、`normalizeSpectrumPayload(payload: number | number[], bandCount=16): number[]`（兼容旧单值 → 均匀能量）、`clampSpectrum`。保留 `normalizeAudioLevel`（单值）供旧调用方/测试。
- **IPC 契约升级（向后兼容）**：`PLAYER_AUDIO_LEVEL` 上行 `number | number[]`，`MINI_AUDIO_LEVEL` 下行 `number[]`。主进程 `miniHandlers.ts` 收到后经 `normalizeSpectrumPayload` 归一为 16 段再广播；`api/index.ts` 的 `pushAudioLevel` 接受 `number | number[]`，`on.miniAudioLevel` 回调给 `number[]`；旧单值调用方（含测试替身）发单值时降级为均匀能量，方法缺失时 noop。
- **渲染层 rAF 直改 DOM**：`useMiniPlayer.ts` 将 `audioLevelRef: number` 改为 `spectrumRef: number[]`（保留 `audioLevelRef?: number` 兼容别名，单值展开为均匀能量）；`MiniControlBar.tsx` 用 rAF 读 `spectrumRef`，对 16 个柱子节点直接改 `style.height`/`style.transform`（**避免高频 setState**），柱底对齐、柱间留缝；`will-change: transform, height`。
- **红黄绿渐变映射**：按柱索引映射色相（低=红 → 中=黄 → 高=绿，即 `hue` 由 0 渐变到 ~120），例图观感为「红→黄→绿」横向渐变。颜色常量定义在 `shared/utils/audioLevel.ts`（或新 `shared/utils/spectrum.ts`），组件只引用计算值，避免在组件内硬编码色值（主题一致性测试扫描 `src/renderer/src`）。
- **光点效果**：柱底下方一排小光点（数量如 16），亮度/尺寸由对应频段能量驱动，rAF 同步更新 `opacity`/`transform: scale()`；`pointer-events: none`，不遮挡按钮。
- **动画生命周期与降级**：
  - 仅在 `playing === true` 且有音频时采样/渲染；暂停/停止/无歌曲时柱子归零（静止基线），光点熄灭。
  - 采样节流 ≤30fps（沿用 `shouldEmitLevel`）；迷你窗关闭（`MINI_CLOSED`）停止 rAF 并推全零；重新打开（`MINI_RESUME_EVENT`）恢复。
  - 尊重 `prefers-reduced-motion`：开启时**禁用动画**（柱子停在静态基线或全零）。
  - 与律动开关 `miniRhythmMotionEnabled`（默认 true）一致：关闭时频谱静止（无 Web Audio 时不强attach），不影响播放；Web Audio/AnalyserNode 不可用或跨域流 taint（`getByteFrequencyData` 抛错）时静默降级为全零。
  - **绝不改动** `ensureWebAudio`/`unlockOnGesture`/`applyAudioSetting` 的手势栈时序（见 §2.2 红线 2）。

**验收标准**

- AC-1.1 播放时迷你窗显示 16 根柱子，低/中/高频段随音乐各自跳动（非整体同步缩放）；暂停/停止/无歌曲时 16 根柱子归零静止、光点熄灭。
- AC-1.2 柱子呈红→黄→绿横向渐变，柱底有随能量闪烁的光点；DOM 中频谱层与光点层均为 `pointer-events: none`，播放/暂停/上下曲/进度/音量/EQ 下拉交互全部正常，状态同步 ≤200ms。
- AC-1.3 采样 ≤30fps（节流计数/mock 验证）；`MINI_CLOSED` 后主窗口停止采样无残留 rAF；`prefers-reduced-motion` 开启时无动画。
- AC-1.4 旧单值调用方（`pushAudioLevel(0.5)`）不报错、降级为 16 段均匀能量；旧测试替身缺 `pushAudioLevel`/`miniAudioLevel` 时静默 noop；`getByteFrequencyData` 抛错时全零、播放不受影响。
- AC-1.5 **冷启动点播立即出声**、切歌出声、开 EQ 不静音（回归 `bugfix-motion-playback`/`regression-playback-suspended`/`upgrade4-playback-audio` 等既有用例）；`miniRhythmMotionEnabled=false` 时频谱静止且播放正常。
- AC-1.6 新增纯函数单测：分桶数量 16、`normalizeSpectrumPayload` 单值/数组/异常输入、clamp、节流；`npm run typecheck` 通过。

---

#### REQ-2 托盘图标可见可恢复（对应 US-2；需求 2）

**变更点**

- **生成真实 `.ico` 资源**：在 `build/icon.ico` 落盘一个多尺寸 ICO（建议含 16/24/32/48/64/128/256）。**零新增依赖**：用 Node 内置 `node:zlib` 编写一次性合成脚本（绘制简单音符/品牌色图形 → 编码 PNG 帧 → 写 ICO 目录），或内置预生成 base64 ICO 解码落盘；脚本可留在 `build/` 便于复现，不作为运行时依赖。图标风格与 lismumidia 品牌一致（淡蓝主题下柔和蓝色系）。
- **electron-builder 配置**：`electron-builder.yml` 显式加 `win.icon: build/icon.ico`（`buildResources: build` 已存在，双保险），确保 NSIS 安装包、桌面快捷方式、开始菜单图标统一。
- **窗口与 Tray 引用**：
  - `mainWindow.ts` 与 `miniWindow.ts` 的 `BrowserWindow` 构造加 `icon` 字段，指向解析后的 `.ico`（任务栏/窗口图标一致）。
  - `TrayService.ts` 把 `nativeImage.createFromDataURL(TRAY_ICON_DATA)` 改为 `nativeImage.createFromPath(resolveIconPath())`；新增 `shared/utils` 或 `main/utils/path.ts` 的 `resolveIconPath()`，依次尝试 `join(app.getAppPath(), 'build', 'icon.ico')`、`join(process.resourcesPath, 'icon.ico')`、开发环境 `join(process.cwd(), 'build', 'icon.ico')`，`existsSync` 命中即用，全失败回退现有 base64 data URL。
  - 保留 `tray.on('double-click')` → `showWindow()` 与右键菜单「显示lismumidia」，确保双击托盘图标恢复/聚焦窗口。
- **最小化到托盘闭环**：`main/index.ts:129-134` 关闭时 `hide()` 逻辑不变；托盘图标由 `TrayService.create()` 常驻，隐藏后图标仍在通知区可见。

**验收标准**

- AC-2.1 `build/icon.ico` 存在且为合法 ICO（文件头 `00 00 01 00`、含 ≥16/32/48/256 尺寸），Windows 资源管理器/任务栏能正常显示，非纯色空白。
- AC-2.2 启动后通知区出现 lismumidia 图标；勾选「最小化到托盘」关闭主窗口后，图标仍在且可右键唤出菜单；**双击托盘图标恢复并聚焦主窗口**。
- AC-2.3 主窗口与迷你窗任务栏/标题栏图标为同一 `.ico`；打包后 `dist-electron/` 安装包安装出的快捷方式图标正确。
- AC-2.4 `.ico` 文件缺失时（如单测环境）`resolveIconPath()` 回退 base64 data URL，Tray 正常创建、无未捕获异常；`npm run typecheck` 通过。

---

#### REQ-3 当前播放歌曲信息区右键菜单（对应 US-3；需求 3）

**变更点**

- **UI**：`PlayerBar.tsx` 左侧控制键区前（或进度条上方合适位置）新增**紧凑当前歌曲信息区**：歌名 + 歌手（省略号截断、`title` 悬浮全称），无歌曲时显示「未播放」但右键不弹菜单。绑定 `onContextMenu`：`event.preventDefault()`，记录 `{ x: clientX, y: clientY }` 与当前 `Song` 快照（`usePlayerStore.current`）。
- **复用组件与回调**：直接渲染 `SongContextMenu`，传入 `createSearchContextMenuHandlers` 生成的五个业务回调（play / toggleFavorite / addToQueue / playNext / addToPlaylist），`playlists` 取 `usePlaylistStore`。菜单项与例图一致：**立即播放 / 收藏·取消收藏 / 下一首播放 / 加入播放队列 / 加入「歌单名」**。
- **操作项适配当前播放场景**：
  - 立即播放：当前曲已在播放时走既有 `audioController.play()` 恢复/续播（网络曲需要时先 `resolve`），不得重建音频图、不重复 attach；
  - 收藏/加入歌单：传完整 `Song` 快照（网络曲按快照持久化，复用 `toggleFavorite`/`addSong`）；
  - 下一首播放/加入队列：复用 `playNext`/`appendToQueue`，对当前曲仍可执行（幂等即可，不报错）；
  - **不提供「从曲库移除」**（播放中删除当前曲破坏性大）：给 `SongContextMenu` 增加可选 `showDelete?: boolean`（默认 `true`），PlayerBar 传 `false`。
- **生命周期**：切歌时关闭菜单（参考 `GlobalSearchPage.tsx:153-159`）；菜单锚点用纯 `{x,y}`，避免定位错位。

**验收标准**

- AC-3.1 播放条当前歌曲信息区右键弹出菜单，包含例图五项（立即播放/收藏·取消收藏/下一首播放/加入播放队列/加入「天下无双」等真实歌单），无「从曲库移除」。
- AC-3.2 每项操作生效并 Toast 提示：收藏状态切换正确、加入歌单后「我的歌单」可见该曲快照、下一首播放/加入队列影响播放队列、立即播放不打断/不重建音频图。
- AC-3.3 无当前歌曲时右键不弹菜单或仅空态，无异常；切歌后旧菜单自动关闭；既有 `SongContextMenu`/`createSearchContextMenuHandlers` 单测回归通过（组件新增 `showDelete` 默认不影响旧调用）。
- AC-3.4 播放条新增信息区不遮挡进度/音量/控制键，布局在窄窗口（minWidth 980）下不溢出；`npm run typecheck` 通过。

---

#### REQ-4 B站结果置顶（对应 US-4；需求 4）

**变更点**

- `searchUtils.ts` 的 `groupSongsBySource()` 改为：先按 `Map` 分组收集，再按**固定顺序**排序输出：`bilibili`(0) > `netease-search`(1) > `qq`(2) > `kugou`(3) > 其它(4，按首次出现顺序稳定)。导出 `SOURCE_GROUP_ORDER` 常量便于单测。
- 组内保持原顺序，`appendUniqueSongs` 去重逻辑不变；`sourceBadgeLabel`/`SOURCE_BADGE_LABELS` 不变（B站仍显示「B站」徽标）。
- 仅改变展示顺序，不改变聚合搜索的并发/渐进展示语义（`GlobalSearchPage.tsx` 的 `requestSeq`/`lastRun` 不动）。

**验收标准**

- AC-4.1 任意搜索词、任意音源返回先后下，B站分组始终位于搜索结果第一位，其后依次为网易云、QQ、酷狗、其它。
- AC-4.2 各组来源徽标正确（B站/网易云/QQ音乐/酷狗音乐），组内歌曲顺序与去重不变；空组不渲染。
- AC-4.3 新增单测：乱序输入下固定分组序、未知来源归入「其它」且稳定、徽标不变；`global-search`/`searchUtils` 既有用例回归通过。

---

#### REQ-5 付费音源自动过滤（对应 US-4；需求 5）

**变更点**

- **搜索阶段过滤规则**（让点进去都能播）：
  - **网易云**：保持 `NeteaseSearchSource.ts:64` `fee === 1` 跳过。
  - **酷狗**：`mapKugouSong` 扩展 `PayType > 0` 或 `Privilege > 0`（搜索接口若有 `Privilege`/`privilege` 字段则纳入）跳过；已在 resolve 阶段检查的 `pay_type/privilege` 保持不变。
  - **QQ**：`QqSongPayload` 增补 `fee?: number`（以及 `pay_type?`/`privilege?` 如返回中有），`mapQqSong` 中 `fee > 0`（或等价付费标记）返回 `null`；`f` 竖线字段中如有付费位，工程师按真实响应核实后取用，**不臆造字段索引**。
  - **B站/其它免费源**：无付费概念，不额外过滤。
- **resolve 阶段兜底**：保留各源 `SourceError('VIP_OR_PAID', 中文提示)` 与 `SourceManager` 的直达用户语义（`SourceManager.ts:100-103`）；搜索阶段漏网的付费曲在点击时仍给中文提示，不静默失败、不破解。
- **过滤后全空的中文提示**：`GlobalSearchPage.tsx` 空态文案更新，区分「无结果」与「已自动跳过付费/VIP歌曲」，例如「没有找到可免费播放的结果（已自动跳过付费 / VIP 歌曲），换个关键词试试」。
- **合规红线**：只过滤、不解码、不伪造签名、不碰 VIP/版权保护内容；联网仍在主进程。

**验收标准**

- AC-5.1 搜索含付费歌的关键词时，结果列表**不出现**任何 `fee=1`/`PayType>0`/`privilege>0` 的歌曲；免费歌曲正常展示且可播放。
- AC-5.2 点击任一展示结果均可 `resolve` 出免费直链并出声；极少数漏网付费曲点击给中文提示（不静默、不破解），不中断其余结果。
- AC-5.3 过滤后全空时显示中文空态提示（含「已自动跳过付费/VIP」语义）；四源全禁用时的既有空态文案仍正确。
- AC-5.4 新增单测：`mapQqSong`/`mapKugouSong` 付费字段过滤、免费曲放行、网易云 fee 过滤回归；代码中无 VIP 破解/签名伪造实现（人工审阅）。

---

#### REQ-6 淡蓝立体主题设为默认（对应 US-5；需求 6）

**变更点**

- **新增第 6 套主题 `lightblue`（标签「淡蓝」）**：在 `themeTokens.ts` 增加 `THEME_TOKENS.lightblue` palette，建议色板（柔和浅蓝、保证对比度可读）：
  - `primary: '#5aa9e6'`、`primaryDark: '#2c7ab8'`、`contrastText: '#ffffff'`
  - `bg: '#eaf4ff'`、`panel: '#f4f9ff'`、`elevated: '#ffffff'`
  - `text: '#1b3350'`、`muted: '#5b7a99'`、`divider: 'rgba(91,122,153,0.18)'`
  - `rgb` 三元组与上述一一对应（如 `bg: '234 244 255'`、`accent: '90 169 230'`），键集合与 dark 完全一致。
  - `THEME_TOKEN_ORDER` 追加 `'lightblue'`（长度 6），`THEME_LABELS.lightblue = '淡蓝'`，`normalizeThemeToken` 因 `value in THEME_TOKENS` 自动支持新 token。
- **主题模式数据化**：`ThemePalette` 增 `mode: 'light' | 'dark'`（5 套旧主题填 `'dark'`、lightblue 填 `'light'`）；`theme.ts` 的 `createTheme({ palette: { mode: palette.mode, ... } })` 取消硬编码 `mode:'dark'`。`DynamicThemeProvider` 同步设置 `document.documentElement.style.colorScheme = palette.mode`（原生滚动条/输入控件跟随明暗）。
- **设为默认、其余 5 套不动**：`defaultSettings.ts` `theme: 'lightblue'`；`shared/utils/settings.ts` 合法 token 数组加 `'lightblue'`（老配置文件保留原值、不强制迁移；新装用户默认淡蓝）。5 套旧主题色板/标签/顺序不变。
- **立体按钮（token 化）**：在 `theme.ts` 的 `components` 下为 `MuiButton`/`MuiIconButton` 加 `styleOverrides`：
  - `contained` 按钮：`boxShadow: '0 2px 0 rgb(var(--app-accent-dark) / 0.55), 0 5px 14px rgb(var(--app-accent) / 0.28)'`、`::before` 顶部高光（白色半透明线性渐变、`pointer-events:none`、`borderRadius:inherit`）；
  - `&:active`：`transform: translateY(2px)` + 阴影减弱，形成按压立体感；
  - `outlined`/`text` 与 `MuiIconButton` 给更轻的阴影/高光。
  - **所有颜色用 `rgb(var(--app-*) / …)` 表达**，随主题切换自动适配；高光用 `rgba(255,255,255,…)` 作为光照效果（非主题色，允许）。
  - `AppearanceSettings.tsx` 淡蓝面板上的色卡文字改用 `THEME_TOKENS[token].text`（去掉固定 `text-white`，保证浅色面板可读）。
- **主题一致性测试**：`theme-consistency.test.ts:16` 断言 `THEME_TOKEN_ORDER` 长度 6；rgb 键集合/CSS 变量/Tailwind 映射断言自动覆盖新主题。

**验收标准**

- AC-6.1 新装/清空配置后默认主题为淡蓝：浅蓝背景 `#eaf4ff` 系、柔和蓝按钮、卡片/面板层次清晰、文字对比度可读（正文与背景对比明显）。
- AC-6.2 设置 → 外观出现 6 个主题色卡（新增「淡蓝」），切换即时生效；原有 5 套主题外观与切换行为零变化。
- AC-6.3 按钮（含播放键、对话框按钮、图标按钮）有可见立体阴影/顶部高光，按下有下沉反馈；所有阴影/高光随主题 token 变化（切到深色主题阴影自动适配），组件源码无硬编码主题色。
- AC-6.4 老配置文件（theme=dark 等）加载后保持原主题、无崩溃；`mergeSettingsWithDefaults`/`normalizeThemeToken` 对新旧 token 均有单测；`theme-consistency.test.ts` 长度断言更新为 6 且全绿。
- AC-6.5 `npm run typecheck`、`npm test` 全绿（主题相关既有用例 `theme-backdrop-brand`/`upgrade-brand`/`theme-consistency` 回归通过）。

---

### P1 — Should have（可选，不阻塞发布）

- **REQ-1b** 频谱柱数/灵敏度做成设置项（默认 16 柱、灵敏度可调），与律动开关同组。
- **REQ-2b** 托盘图标随播放状态切换（播放/暂停叠加小标记）——需额外生成多张 ico，非必需。
- **REQ-3b** 当前播放歌曲信息区支持点击跳转「正在播放」页。
- **REQ-5b** 付费过滤开关（默认开，用户可关闭查看全部结果）——需合规评估，默认必须过滤。

### P2 — Nice to have（可选）

- **REQ-1c** 频谱渐变配色随主题微调（淡蓝主题下冷色系渐变）。
- **REQ-6b** 立体按钮强度做成主题级参数（阴影深浅 token）。

---

## 5. UI 设计草稿

- **迷你窗（340×168）**：标题栏下方为频谱区（16 根柱 + 柱底光点，`pointer-events:none`），其下为曲名/歌手、进度条、控制键、音效下拉、音量；频谱不挤压既有交互。
- **托盘/任务栏**：通知区常驻 lismumidia 蓝色音符图标，双击恢复窗口，右键菜单含「显示lismumidia / 播放暂停 / 上一曲 / 下一曲 / 退出」。
- **播放条**：左侧新增紧凑「歌名 · 歌手」信息区（右键弹菜单），其后依次为控制键、进度条、音量、迷你窗/音效/歌词按钮。
- **搜索结果页**：分组顺序固定为「B站 → 网易云 → QQ音乐 → 酷狗音乐 → 其它」；空态文案含「已自动跳过付费/VIP」。
- **设置 → 外观**：主题色卡 6 枚（新增「淡蓝」，默认选中）；按钮全局立体阴影/高光。

---

## 6. 受影响代码面（供架构/开发快速定位）

| 需求 | 新增 | 修改 |
|---|---|---|
| REQ-1 频谱柱状图 | `shared/utils/audioLevel.ts` 新增分桶/兼容函数（或新 `shared/utils/spectrum.ts`）；频谱纯函数单测 | `renderer/components/mini/MiniControlBar.tsx`（多柱 + 光点 rAF）、`renderer/hooks/useMiniPlayer.ts`（spectrumRef）、`renderer/hooks/useAudioPlayer.ts`（采样推数组）、`renderer/hooks/useEqualizer.ts`（fftSize/分桶）、`shared/types/ipc.ts`（载荷类型）、`preload/index.ts`、`renderer/api/index.ts`、`main/ipc/miniHandlers.ts`（归一化广播） |
| REQ-2 托盘图标 | `build/icon.ico`（多尺寸）；可选的 `build/generate-icon.mjs`（零依赖合成脚本） | `electron-builder.yml`（win.icon）、`main/services/TrayService.ts`（createFromPath + 回退）、`main/windows/mainWindow.ts`、`main/windows/miniWindow.ts`、`main/utils/path.ts`（resolveIconPath，如需新增） |
| REQ-3 当前播放菜单 | `SongContextMenu` 的 `showDelete` 可选 prop；当前播放菜单单测 | `renderer/components/player/PlayerBar.tsx`（歌曲信息区 + onContextMenu + 菜单）、`renderer/components/library/SongContextMenu.tsx`（可选 prop）、复用 `renderer/utils/searchContextMenu.ts`（不改） |
| REQ-4 B站置顶 | 固定分组序单测 | `renderer/utils/searchUtils.ts`（`groupSongsBySource` + `SOURCE_GROUP_ORDER`） |
| REQ-5 付费过滤 | QQ/酷狗付费字段过滤单测 | `main/sources/QQSource.ts`（fee 字段 + `mapQqSong` 过滤）、`main/sources/KugouSource.ts`（privilege 过滤）、`renderer/pages/GlobalSearchPage.tsx`（空态文案）；网易云 `NeteaseSearchSource.ts` 保持、resolve 兜底不改 |
| REQ-6 淡蓝主题 | `themeTokens.ts` 第 6 套 palette；立体按钮 styleOverrides；主题一致性测试更新 | `shared/types/models.ts`（ThemeToken）、`themeTokens.ts`（TOKENS/ORDER/LABELS）、`renderer/theme.ts`（mode 数据化 + MuiButton/IconButton styleOverrides）、`renderer/components/layout/DynamicThemeProvider.tsx`（colorScheme）、`shared/utils/settings.ts`（合法数组）、`renderer/utils/defaultSettings.ts`（默认 lightblue）、`renderer/components/settings/AppearanceSettings.tsx`（色卡文字 token 化）、`renderer/__tests__/theme-consistency.test.ts`（长度 6） |
| 回归 | 新增测试：频谱分桶/兼容/节流、托盘图标文件/回退、当前播放菜单、固定分组序、付费过滤、淡蓝主题 | 全量 `npm test` 保证 557 基线 + 新增用例全绿；`npm run typecheck`、`npm run dist` 通过；品牌 lismumidia 不变、默认点播出声红线不破 |

---

## 7. 待确认问题（Open Questions）

> 均已给 PM 建议作为默认决策，不阻塞架构开工；若主理人/用户另有裁决以裁决为准。

| ID | 问题 | PM 建议 |
|---|---|---|
| Q-1 | 频谱柱数与分桶策略？ | 默认 **16 柱**，`fftSize=512`、对数/Mel 式分桶（低频窄高频宽），每桶取 max 与均值加权；柱数/灵敏度可在 P1 做成设置项。 |
| Q-2 | 频谱 IPC 载荷格式与兼容？ | 上行/下行统一 `number[]`（16 段 0..1）；旧单值调用方经 `normalizeSpectrumPayload` 降级为均匀能量，方法缺失 noop；不新增新通道、不污染 `PlayerStateSnapshot`。 |
| Q-3 | 频谱动画与律动开关关系？ | 共用 `miniRhythmMotionEnabled`（默认开）：关则频谱静止；不新设开关（P1 可加灵敏度）。尊重 reduced-motion、暂停归零。 |
| Q-4 | `.ico` 生成方式？ | 零新增依赖优先：Node `zlib` 合成多尺寸 PNG + ICO 容器，或内置预生成 base64 ICO 落盘；风格与品牌一致，运行时缺文件回退现有 base64。 |
| Q-5 | 当前播放菜单位置（PlayerBar 无歌曲信息区）？ | 在 `PlayerBar` 左侧新增紧凑「歌名·歌手」信息区承载右键；同时可在右侧栏 `TrackInfo` 绑定同一菜单（P1，可选）。 |
| Q-6 | 当前播放曲「立即播放/下一首播放」语义？ | 立即播放 = 恢复/续播当前曲（不重建音频图）；下一首播放/加入队列对当前曲幂等执行，不报错；不提供「从曲库移除」。 |
| Q-7 | 分组固定顺序中「其它」如何排？ | `bilibili > netease-search > qq > kugou > 其它`，「其它」内部按首次出现顺序稳定；未知来源不丢弃。 |
| Q-8 | QQ 付费字段具体取法？ | 优先读直接字段 `fee`（>0 跳过）；`f` 竖线字段中的付费位按真实响应核实后取用，不臆造索引；拿不到付费标记时接受 resolve 兜底中文提示。 |
| Q-9 | 淡蓝主题 token 名与默认策略？ | 用 `lightblue`（标签「淡蓝」）；新装默认淡蓝、老配置保留原主题不强制迁移；5 套旧主题一律不动。 |
| Q-10 | 立体按钮是否影响全主题？ | 是，MUI styleOverrides 全局生效、颜色走 `rgb(var(--app-*))` token；淡蓝下阴影最明显，深色主题自动适配；不做成主题级强度参数（P2 可选）。 |

---

## 8. 交付与回归

- **范围**：REQ-1 ~ REQ-6（P0）全部完成；P1/P2 视时间。
- **回归基线**：现有 64 files / 557 tests 全绿；新增测试覆盖：频谱分桶/兼容/节流与播放红线、托盘图标文件与回退、当前播放菜单、固定分组序、付费过滤、淡蓝主题与主题一致性（长度 6）。
- **检查项**：`npm test`、`npm run typecheck`、`npm run dist` 通过；打包产物可启动；手动验证：迷你窗多柱频谱跳动与暂停归零、托盘图标可见且双击恢复、当前播放右键菜单六项操作、B站置顶、付费歌不出现且点击可播、默认淡蓝主题与立体按钮、旧主题零回归；**默认点播立即出声**红线必须人工复验；品牌 lismumidia 无误写。
