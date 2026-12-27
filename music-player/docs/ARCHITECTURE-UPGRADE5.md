# 系统架构设计 + 任务分解 —「lismumidia」迷你窗频谱 / 托盘图标 / 当前播放菜单 / B站置顶 / 付费过滤 / 淡蓝主题（UPGRADE5）

> **文档性质**：增量架构设计，基于 `docs/PRD-UPGRADE5.md`（6 项 P0 需求 REQ-1~6、10 个待确认问题的主理人最终裁决）。引用 `docs/ARCHITECTURE-UPGRADE4.md`，**不重写**既有架构文档、不改动已交付能力。
> **技术栈**：Electron 28 + React 18 + TypeScript + MUI 5 + Tailwind 3 + zustand 4 + electron-store / better-sqlite3；**零新增依赖**。
> **回归基线**：64 files / 562 tests 全绿（以实际 `npm test` 为准）；本轮新增用例一并全绿，`npm test` + `npm run typecheck` + `npm run dist` 通过。
> **路径**：本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 0. 设计总纲与主理人裁决落地表

架构原则：**复用既有基础设施、零新增依赖、不突破出声/合规红线**。下表逐项对应源码实证与主理人 Q-1~Q-10 裁决。

| 既有能力 / 裁决 | 源码实证 | 本轮落地 |
|---|---|---|
| `AnalyserNode` 常驻链路 + 30fps 采样 + 手势栈 attach/resume | `useEqualizer.ts:114-137` `source→low→mid→high→analyser→destination`；`useAudioPlayer.ts:253-300` `ensureWebAudio`/`unlockOnGesture`/`applyAudioSetting`；`:683-757` 采样 rAF | **仅改 fftSize 256→512、读取函数升级为 16 段数组**；手势栈 9 处 resume、attach/destroy 时序一字不动 |
| 轻量 IPC 能量事件 | `ipc.ts:145/152`、`preload/index.ts:92/104`、`api/index.ts:185-189/227-228`、`miniHandlers.ts:129-135`、`useMiniPlayer.ts:19-42` | 沿用两通道，payload 由单值 `number` 升级为 `number[]`（16 段）；旧单值降级为均匀能量，方法缺失 noop |
| 律动开关 `miniRhythmMotionEnabled`（默认 true） | `models.ts`、`defaultSettings.ts:44`、`useAudioPlayer.ts:246` | Q-3：沿用该开关，**不新增开关**；关则频谱静止、播放不受影响 |
| 系统托盘 base64 图标 | `TrayService.ts:6-8/28`；`mainWindow.ts:30-47`、`miniWindow.ts:14-36` 未设 `icon`；`electron-builder.yml` 无 `win.icon` | Q-4：Node `node:zlib` 零依赖合成 `build/icon.ico`（16/32/48/256 等）；Tray + 双窗口 + builder 引用；缺失回退 base64 |
| 歌曲右键菜单基础设施 | `SongContextMenu.tsx`、`utils/searchContextMenu.ts`、`GlobalSearchPage.tsx:184-192/281-289` | Q-5/Q-6：PlayerBar 新增紧凑「歌名·歌手」区承载右键；`SongContextMenu` 加 `showDelete?`/`playLabel?`；当前播放曲「立即播放」→「重新播放」 |
| 分组纯函数 | `utils/searchUtils.ts:55-67` `groupSongsBySource`（Map 插入序） | Q-7：导出 `SOURCE_GROUP_ORDER`，固定 `bilibili > netease-search > qq > kugou > 其它`；徽标不变 |
| 付费过滤 | `NeteaseSearchSource.ts:64` `fee===1`；`KugouSource.ts:55/129-140` `PayType`/`pay_type`/`privilege`；`QQSource.ts:93-130` 未读 fee | Q-8：QQ 读真实直接字段 `fee`/`pay_type`/`privilege`（**不臆造 `f` 竖线索引**）；酷狗补 `Privilege`/`privilege`；拿不到可靠字段时依赖 resolve `VIP_OR_PAID` 兜底，宁可少过滤不可误杀免费歌 |
| 主题全链条 | `models.ts:8` 5 值；`themeTokens.ts:32-98`；`theme.ts:14` 硬编码 `mode:'dark'`；`settings.ts:5`；`defaultSettings.ts:36`；`SettingsService.ts:54`；`theme-consistency.test.ts:16` | Q-9：`ThemeToken` 加 `'lightblue'` 并设默认（含 `SettingsService.getDefault` 与 `index.css` 首帧）；`ThemePalette.mode` 数据化；断言 5→6 |
| 立体按钮 | `theme.ts` `components` | Q-10：MUI `MuiButton`/`MuiIconButton` `styleOverrides` 用 `rgb(var(--app-*))` token 化阴影 + `::before` 高光，全主题受益、lightblue 最明显 |

### 主理人 Q-1~Q-10 裁决 ↔ 验收映射

| ID | 裁决摘要 | 落地文件 / 契约 |
|---|---|---|
| Q-1 | 16 柱 + fftSize=512 对数分桶（低频细分、高频合并），各段均值 | `useEqualizer.ts`、`shared/utils/audioLevel.ts` `buildSpectrumBands` |
| Q-2 | `PLAYER_AUDIO_LEVEL`/`MINI_AUDIO_LEVEL` → `number[]`（16 段 0..1），旧单值均匀填充、方法缺失 noop | `ipc.ts`、`api/index.ts`、`miniHandlers.ts`、`useMiniPlayer.ts` |
| Q-3 | 沿用 `miniRhythmMotionEnabled`（默认开），关闭时归零静止，不新增开关 | `useAudioPlayer.ts` 采样门控、`MiniControlBar.tsx` |
| Q-4 | 零新增依赖 Node zlib 合成多尺寸 ico，dev/打包路径 resolve，回退 base64 | `build/generate-icon.mjs`、`build/icon.ico`、`main/utils/path.ts`、`electron-builder.yml` |
| Q-5 | PlayerBar 新增紧凑「歌名·歌手」可右键区域，不改播放按钮布局 | `PlayerBar.tsx` |
| Q-6 | 当前播放曲菜单「立即播放」→「重新播放」（回到开头重播）；`SongContextMenu.showDelete=false` | `SongContextMenu.tsx`、`PlayerBar.tsx` |
| Q-7 | 固定序 `bilibili > netease-search > qq > kugou > 其它`，徽标不变 | `searchUtils.ts` `SOURCE_GROUP_ORDER` |
| Q-8 | QQ 按真实响应付费位，不臆造 `f` 索引；拿不到则 resolve 兜底，宁可少过滤不可误杀 | `QQSource.ts`、`KugouSource.ts` |
| Q-9 | `'lightblue'` 设默认主题；`ThemePalette.mode` 数据化；其余 5 套不动 | `models.ts`、`themeTokens.ts`、`theme.ts`、`DynamicThemeProvider.tsx`、`defaultSettings.ts`、`SettingsService.ts`、`settings.ts`、`index.css`、测试 |
| Q-10 | 立体按钮 token 化 `box-shadow`/`::before` 高光，不硬编码色 | `theme.ts` `components.MuiButton`/`MuiIconButton` |

---

## Part A — 系统设计

### 1. 实现方案与框架选型

#### 1.1 技术栈与模式（沿用，无新增框架/依赖）

Electron 28（contextIsolation + IPC 白名单）、React 18、TypeScript、MUI 5、Tailwind 3、zustand 4、Node `node:zlib`（仅一次性图标合成脚本，无运行时依赖）。架构模式沿用 UPGRADE4：主进程服务层 + IPC handler 层 + 渲染进程 hooks/store/components + `api` 统一解包与静默降级。

#### 1.2 六大技术难点与决策

##### 难点一：16 柱对数分频谱 + IPC 数组载荷兼容（REQ-1）

**① 频域取样与 16 段对数分桶（Q-1）**

- `useEqualizer.ts` 仅把 `analyser.fftSize` 从 `256` 改为 `512`（`frequencyBinCount=256`），`levelBuffer = new Uint8Array(analyser.frequencyBinCount || 256)`；`analyser.smoothingTimeConstant=0.75` 与 `source→low→mid→high→analyser→destination` 链路**完全不变**，`destroy()` 仍断开全部节点。
- 纯函数落在 `src/shared/utils/audioLevel.ts`（保留 `normalizeAudioLevel` / `clampLevel` / `shouldEmitLevel` / `MINI_RESUME_EVENT`，旧调用方与旧测试零回归）：
  - `SPECTRUM_BAND_COUNT = 16`、`SPECTRUM_FFT_SIZE = 512`、`SPECTRUM_GAIN = 1.6`。
  - `buildSpectrumBands(buffer: Uint8Array, bandCount = 16): number[]`：以 `MIN_BIN = 1`、`MAX_BIN = buffer.length`、`ratio = (MAX_BIN / MIN_BIN) ** (1 / bandCount)` 生成 `bandCount + 1` 个**严格递增**边界 `edges[0] = MIN_BIN`，`edges[i] = clamp(max(edges[i-1] + 1, ceil(MIN_BIN * ratio ** i)), 0, MAX_BIN)`（256 bins / 16 桶时约 1,2,3,4,5,6,8,12,16,23,32,46,64,91,128,181,256：低频 1~2 bin 窄桶、高频数十 bin 宽桶，无空桶无重叠）；第 `i` 桶取 `[edges[i], edges[i+1])` 区间**各段取均值** `/255 * SPECTRUM_GAIN` 后 `clampLevel` 到 0..1。对任意 `buffer.length`（含测试替身 128 bins）都安全，空/异常输入返回 16 个 0。
  - `normalizeSpectrumPayload(payload: number | number[] | unknown, bandCount = 16): number[]`：数组 → 逐项 `clampLevel(Number(v) || 0)` 并按 `bandCount` 截齐/补零；有限单值 → `Array(bandCount).fill(clampLevel(payload))`（**旧单值均匀能量降级**）；其余 → 全零。
  - `clampSpectrum(payload, bandCount)` = `normalizeSpectrumPayload` 的别名/薄封装；`spectrumBarColor(index, bandCount = 16): string` 返回 `hsl(${Math.round(index * 120 / (bandCount - 1))}, 85%, 55%)`（红 0° → 黄 60° → 绿 120°），颜色计算留在 `shared/utils`，组件内无硬编码色值。

**② IPC 全链路升级与向后兼容（Q-2）**

| 层 | 文件 | 变更 |
|---|---|---|
| 类型 | `src/shared/types/ipc.ts` | `PLAYER_AUDIO_LEVEL` 注释与 `ElectronAPI.mini.pushAudioLevel(levels: number \| number[])`；`on.miniAudioLevel(listener: (levels: number[]) => void)`。通道字符串不变，不新增通道、不污染 `PlayerStateSnapshot` |
| preload | `src/preload/index.ts` | **无需代码改动**：`pushAudioLevel: (level) => invoke(IPC.PLAYER_AUDIO_LEVEL, level)` 由 `ElectronAPI` 类型自动推导为 `number \| number[]` |
| api | `src/renderer/src/api/index.ts` | `pushAudioLevel(levels: number \| number[])`；桥不可用或 `bridge().mini?.pushAudioLevel` 缺失时 `noop`（不抛错）；`on.miniAudioLevel` 同理返回 noop 取消函数 |
| 上行 | `useAudioPlayer.ts` | 新增 `readAnalyserSpectrum(analyser, buffer, bandCount = 16): number[]`（单次 `getByteFrequencyData` + `buildSpectrumBands`，taint 抛错返回全零）；保留 `readAnalyserLevel`（旧测试断言继续通过）。采样循环将 `pushLevel(level)` 改为 `pushLevel(bands)`，`MINI_CLOSED`/暂停/关闭推 16 段全零 |
| 主进程 | `miniHandlers.ts` | `PLAYER_AUDIO_LEVEL` handler 用 `normalizeSpectrumPayload(level)` 归一为 16 段再 `webContents.send(IPC.MINI_AUDIO_LEVEL, bands)`；迷你窗不存在静默跳过 |
| 下行 | `useMiniPlayer.ts` | `spectrumRef: MutableRefObject<number[]>`（初值 16 个 0）；保留 `audioLevelRef?: MutableRefObject<number>` 兼容别名；订阅 `api.on.miniAudioLevel` 写 `spectrumRef.current`，**绝不 setState** |
| 渲染 | `MiniControlBar.tsx` | 16 根柱 + 16 个柱底光点，rAF 直改 DOM（见下） |

**③ 迷你窗 rAF 渲染与降级（Q-3）**

- 频谱区置于标题栏下方、曲名/进度/控制键之前，`aria-hidden="true"`、`pointer-events: none`，不挤压既有交互；柱底对齐、柱间留缝、`will-change: height, transform`。
- `barRefs` / `dotRefs` 为 `(HTMLDivElement | null)[]` ref 数组，rAF 读取 `spectrumRef`（或旧 `audioLevelRef` 展开为 16 段均匀能量），逐柱设置 `style.height = `${2 + level * 40}px``、背景色 `spectrumBarColor(i)`，光点 `style.opacity` / `style.transform = scale(...)` 由同段能量驱动；**禁止高频 setState**。
- 门控：`state.playing === true` 且非 `prefers-reduced-motion` 才渲染动态，否则 16 柱归零静止、光点熄灭；`miniRhythmMotionEnabled=false` 时主窗口推全零（Q-3）；`MINI_CLOSED` 停采样并推全零，`MINI_RESUME_EVENT` 恢复。
- **出声红线（最高优先级）**：本轮**绝不改动** `useAudioPlayer.ts:253-300` 的 `ensureWebAudio`/`unlockOnGesture`/`applyAudioSetting`，不改动 9 处 `equalizerEngine.resume()` 的调用位置与顺序，不在模块初始化/切歌 effect/设置页渲染中 attach，不把 `resume()` 移到 `await` 之后；不 destroy 音频链路。频谱只是读取已接通的 `AnalyserNode` 并扩展 IPC payload。

##### 难点二：真实 `.ico` 托盘图标与路径解析（REQ-2，Q-4）

- **零依赖合成**：`build/generate-icon.mjs` 仅用 Node 内置 `node:fs` / `node:path` / `node:zlib`。按尺寸集合 `[16, 24, 32, 48, 64, 128, 256]`（至少含 Q-4 要求的 16/32/48/256）逐尺寸绘制淡蓝圆角方块 + 白色音符 RGBA 位图 → 手写 PNG 块（IHDR / IDAT zlib deflate / IEND，含 CRC32）→ 写 ICO 头（`00 00 01 00`，`imageCount=7`）与目录项（PNG 帧，`bpp=32`，256 尺寸宽高字节写 0）。一次性执行生成 `build/icon.ico` 并作为资源提交，脚本留在 `build/` 便于复现，**运行时零依赖**。
- **打包配置**：`electron-builder.yml` 加 `win.icon: build/icon.ico`（与 `buildResources: build` 双保险），并加 `extraResources: [{ from: build/icon.ico, to: icon.ico }]` 保证打包后 `process.resourcesPath/icon.ico` 存在（electron-builder 默认可能把 buildResources 从 app 包中排除，故必须显式 extraResources）。
- **路径解析**：`src/main/utils/path.ts` 新增 `resolveAppIconPath(): string | null`，依次 `existsSync` 检查 `join(app.getAppPath(), 'build', 'icon.ico')` → `join(process.resourcesPath, 'icon.ico')` → `join(process.cwd(), 'build', 'icon.ico')`，命中返回绝对路径，全失败返回 `null`。
- **引用与回退**：`mainWindow.ts`/`miniWindow.ts` 构造加 `icon: resolveAppIconPath() ?? undefined`（主窗口 `backgroundColor` 同步淡蓝 `#eaf4ff` 避免首帧深色闪烁）；`TrayService.create()` 改为 `nativeImage.createFromPath(iconPath)`，若 `null` 或 `image.isEmpty()` 则回退原 `nativeImage.createFromDataURL(TRAY_ICON_DATA)`；保留 `double-click` → `showWindow()` 与右键「显示lismumidia」，`main/index.ts` 关闭时 `hide()` 逻辑不变，形成最小化到托盘闭环。

##### 难点三：当前播放歌曲信息区右键菜单（REQ-3，Q-5/Q-6）

- **UI（Q-5）**：`PlayerBar.tsx` 左侧控制组前新增紧凑「歌名 · 歌手」区（约 `w-40 shrink-0 min-w-0`，`truncate` + `title` 悬浮全称，无歌曲显示「未播放」），**不改播放按钮布局**；980px 最小宽度下左区 160 + 控制组 288 + 右区约 200 = 648px，中间进度条仍有 ≥330px，不溢出。
- **菜单复用与语义（Q-6）**：
  - `SongContextMenu.tsx` 增可选 `showDelete?: boolean`（默认 `true`，旧调用零回归）与 `playLabel?: string`（默认 `'立即播放'`）；删除区块仅在 `showDelete !== false && song?.source === 'local'` 时渲染。
  - `PlayerBar` 传 `showDelete={false}`、`playLabel="重新播放"`，其余四项文案不变（收藏/取消收藏、下一首播放、加入播放队列、加入「歌单名」）。
  - `onPlay` 适配当前播放曲：`audioController.seek(0)` + `audioController.play()`（回到开头重播，不调用 `playSolo`、不重建音频图、不重复 attach）；若网络曲当前快照缺 `remoteUrl` 才先 `api.source.resolve(song)` 并 `setCurrentRemoteUrl`，绝不走切歌 effect。
  - 五个业务回调复用 `createSearchContextMenuHandlers`（`utils/searchContextMenu.ts` 不改）：`toggleFavorite`/`addSong` 传完整 `Song` 快照；`playNext`/`appendToQueue` 对当前曲在 `playerStore` 中已是幂等 no-op（`:155`/`:176` 先判 `state.current?.id === song.id`），不报错。
  - 生命周期：`useEffect[current?.id]` 切歌时 `setMenu(null)`；无当前曲右键不弹菜单；锚点用纯 `{x: clientX, y: clientY}`。

##### 难点四：B站结果固定置顶（REQ-4，Q-7）

- `src/renderer/src/utils/searchUtils.ts` 导出 `SOURCE_GROUP_ORDER = ['bilibili', 'netease-search', 'qq', 'kugou'] as const`，`OTHER_GROUP_RANK = 4`。
- `groupSongsBySource(songs)` 仍用 `Map` 收集（保持组内顺序与首次出现序），返回前按 `rank = SOURCE_GROUP_ORDER.indexOf(group.sourceId)`（未知取 4）做**稳定排序**（ES2019 `Array.prototype.sort` 稳定），「其它」内部按首次出现顺序；空组不渲染；`appendUniqueSongs`、`sourceBadgeLabel`/`SOURCE_BADGE_LABELS` 完全不变。

##### 难点五：付费音源搜索阶段过滤（REQ-5，Q-8）

- **合规红线**：只读公开搜索与公开直链；**只做过滤**，不破解 VIP、不解密、不伪造签名、不碰付费内容；联网仍在主进程经 IPC 白名单。
- **QQ**（`QQSource.ts`）：`QqSongPayload` 增 `fee?: number`、`pay_type?: number`、`privilege?: number`；新增纯函数 `isQqPaidPayload(item)` 检查上述直接字段 `> 0`，`mapQqSong` 命中即返回 `null`。**不臆造 `f` 竖线字段索引**（Q-8 裁决）；若真实响应无可靠付费字段，则接受搜索漏网，由 resolve 公开直链探测失败的 `SourceError('VIP_OR_PAID', '该 QQ 歌曲暂无法免费播放，请更换其他歌曲或音源')` 中文兜底（宁可少过滤不可误杀免费歌）。
- **酷狗**（`KugouSource.ts`）：`KugouSongPayload` 增 `Privilege?: number`、`privilege?: number`；`mapKugouSong` 在既有 `(PayType ?? 0) > 0` 基础上加 `(Privilege ?? 0) > 0 || (privilege ?? 0) > 0` 返回 `null`；resolve 的 `pay_type/privilege` 检查保持不变。
- **网易云 / B站**：`NeteaseSearchSource.ts` `fee===1` 保持；B站/其它免费源不改。
- **空态**：`GlobalSearchPage.tsx` 将 `results.length===0` 空态文案改为「没有找到可免费播放的结果 / 已自动跳过付费 / VIP 歌曲，换个关键词试试，或确认音源已在设置 → 音源管理中启用」；四源全禁用提示仍可用；顶部说明同步为固定分组顺序描述。

##### 难点六：淡蓝立体主题（REQ-6，Q-9/Q-10）

- **第 6 套主题 `lightblue`**（`themeTokens.ts`）：`mode: 'light'`，`primary:'#5aa9e6'`、`primaryDark:'#2c7ab8'`、`contrastText:'#ffffff'`、`bg:'#eaf4ff'`、`panel:'#f4f9ff'`、`elevated:'#ffffff'`、`text:'#1b3350'`、`muted:'#5b7a99'`、`divider:'rgba(91,122,153,0.18)'`；`rgb` 键集合与 dark 完全一致（`bg:'234 244 255'`、`panel:'244 249 255'`、`elevated:'255 255 255'`、`accent:'90 169 230'`、`accentDark:'44 122 184'`、`text:'27 51 80'`、`muted:'91 122 153'`、`divider:'91 122 153'`）。5 套旧主题 `mode:'dark'`、色板/标签/顺序零改动。
- **mode 数据化**：`ThemePalette` 增 `mode:'light'|'dark'`；`theme.ts` 用 `mode: palette.mode`（去硬编码 `'dark'`）；`DynamicThemeProvider.tsx` 写 CSS 变量时同步 `root.style.colorScheme = THEME_TOKENS[token].mode`；`index.css` `:root` 首帧默认值同步 lightblue（避免深色闪屏）。
- **默认切换**：`ThemeToken` 加 `'lightblue'`；`THEME_TOKEN_ORDER` 追加（长度 6）、`THEME_LABELS.lightblue='淡蓝'`；`shared/utils/settings.ts` 合法数组加 `'lightblue'`；`defaultSettings.ts` 与 `SettingsService.getDefault()` 均改 `theme:'lightblue'`（**两处必须同步，否则主进程设置覆盖渲染默认**）；老配置文件保留原值、`normalizeThemeToken` 非法仍回退 `'dark'`。
- **立体按钮 token 化（Q-10）**：`theme.ts` `components` 下为 `MuiButton` / `MuiIconButton` 加 `styleOverrides`，所有主题色走 `rgb(var(--app-accent) / …)`、`rgb(var(--app-accent-dark) / …)`、`rgb(var(--app-divider) / …)`，顶部高光用 `rgba(255,255,255,…)` 光照效果（非主题色）：
  - `contained`：`boxShadow: '0 2px 0 rgb(var(--app-accent-dark) / 0.55), 0 5px 14px rgb(var(--app-accent) / 0.28)'`；`::before` 白色半透明线性渐变高光、`pointerEvents:'none'`、`borderRadius:'inherit'`；`&:active` `transform:'translateY(2px)'` + 阴影减弱。
  - `outlined` / `text` 与 `MuiIconButton`：更轻的阴影/高光与按压下沉。
  - `AppearanceSettings.tsx` 色卡去掉固定 `text-white`，改用 `THEME_TOKENS[token].text`。
  - 测试：`theme-consistency.test.ts` 长度断言 5→6；`upgrade-settings-merge.test.ts` 默认主题/非法回退断言 `'dark'`→`'lightblue'`、6 -token 数组断言同步。

---

### 2. 文件清单（相对路径 + 新增/修改 + 职责）

#### 2.1 新增文件

| 路径 | 职责 | 覆盖需求 | 归属任务 |
|---|---|---|---|
| `build/generate-icon.mjs` | 零依赖 Node zlib 合成多尺寸 PNG 帧 + ICO 容器脚本（一次性生成，非运行时依赖） | REQ-2 | T01 |
| `build/icon.ico` | 真实多尺寸（16/24/32/48/64/128/256）lismumidia 淡蓝音符图标 | REQ-2 | T01 |
| `src/renderer/src/__tests__/upgrade5-shared-contracts.test.ts` | 16 段对数分桶、`normalizeSpectrumPayload` 单值/数组/异常、clamp、节流、ico 头/尺寸、设置默认值与 6 主题一致性 | REQ-1/2/6 | T01 |
| `src/renderer/src/__tests__/upgrade5-spectrum.test.ts` | 频谱全链路：fftSize=512、音频图接线不变、30fps、暂停/关闭/reduced-motion 归零、旧单值与缺失方法兼容、播放红线回归 | REQ-1 | T02 |
| `src/renderer/src/__tests__/upgrade5-tray-icon.test.ts` | `resolveAppIconPath` 命中/回退、Tray 双击恢复、窗口与 builder 图标引用 | REQ-2 | T03 |
| `src/renderer/src/__tests__/upgrade5-search-menu-paid.test.ts` | 当前播放菜单（重新播放/showDelete=false）、固定分组序、QQ/酷狗付费过滤与免费放行、空态文案 | REQ-3/4/5 | T04 |
| `src/renderer/src/__tests__/upgrade5-theme.test.ts` | `lightblue` 色板/mode/默认、立体按钮 token 化扫描、老配置保留、全量回归清单 | REQ-6 + 交付 | T05 |

#### 2.2 修改文件

| 路径 | 改动要点 | 覆盖需求 | 归属任务 |
|---|---|---|---|
| `src/shared/types/ipc.ts` | `PLAYER_AUDIO_LEVEL` 上行兼容 `number \| number[]`、`MINI_AUDIO_LEVEL` 下行 `number[]`；`ElectronAPI` 签名同步（通道名不变） | REQ-1 | T01 |
| `src/shared/types/models.ts` | `ThemeToken` 追加 `'lightblue'` | REQ-6 | T01 |
| `src/renderer/src/api/index.ts` | `pushAudioLevel(levels: number \| number[])` + 桥/方法缺失 noop；`on.miniAudioLevel` 回调 `number[]` | REQ-1 | T01 |
| `src/shared/utils/audioLevel.ts` | 新增 `SPECTRUM_BAND_COUNT=16`、`SPECTRUM_FFT_SIZE=512`、`buildSpectrumBands`、`normalizeSpectrumPayload`、`clampSpectrum`、`spectrumBarColor`；保留旧函数 | REQ-1 | T01 |
| `src/shared/utils/settings.ts` | 合法主题数组加 `'lightblue'` | REQ-6 | T01 |
| `src/renderer/src/utils/defaultSettings.ts` | `theme:'lightblue'` | REQ-6 | T01 |
| `src/main/services/SettingsService.ts` | `getDefault().theme:'lightblue'`（与主进程设置持久化对齐） | REQ-6 | T01 |
| `electron-builder.yml` | `win.icon: build/icon.ico` + `extraResources` 携带 `icon.ico` | REQ-2 | T01 |
| `src/renderer/src/hooks/useEqualizer.ts` | `analyser.fftSize=512`、`levelBuffer` 长度按 `frequencyBinCount \|\| 256`；**链路与 destroy 不变** | REQ-1 | T02 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | 新增 `readAnalyserSpectrum`；rAF 采样推 16 段数组、关闭/暂停推全零；**手势栈与 9 处 resume 一字不动** | REQ-1 | T02 |
| `src/main/ipc/miniHandlers.ts` | `PLAYER_AUDIO_LEVEL` 用 `normalizeSpectrumPayload` 归一后广播 `number[]` | REQ-1 | T02 |
| `src/renderer/src/hooks/useMiniPlayer.ts` | `spectrumRef: number[]` + `audioLevelRef` 兼容别名；订阅 `number[]` 写 ref | REQ-1 | T02 |
| `src/renderer/src/components/mini/MiniControlBar.tsx` | 替换单装饰层为 16 柱红→黄→绿渐变 + 16 光点，rAF 直改 DOM，`pointer-events:none`、暂停/reduced-motion 归零 | REQ-1 | T02 |
| `src/renderer/src/__tests__/bugfix-audio-graph-wiring.test.ts` | `analyser.fftSize` 断言 256→512（其余接线断言保持） | REQ-1 回归 | T02 |
| `src/renderer/src/__tests__/bugfix-motion-playback.test.ts` | reduced-motion 用例 `pushAudioLevel` 断言单值 0→16 段全零数组 | REQ-1 回归 | T02 |
| `src/main/utils/path.ts` | 新增 `resolveAppIconPath()`（appPath / resourcesPath / cwd 依次探测） | REQ-2 | T03 |
| `src/main/services/TrayService.ts` | `nativeImage.createFromPath(resolveAppIconPath())`，缺失或空图回退 `TRAY_ICON_DATA`；双击恢复不变 | REQ-2 | T03 |
| `src/main/windows/mainWindow.ts` | 加 `icon: resolveAppIconPath() ?? undefined`，`backgroundColor` 改淡蓝 | REQ-2 | T03 |
| `src/main/windows/miniWindow.ts` | 加 `icon: resolveAppIconPath() ?? undefined` | REQ-2 | T03 |
| `src/renderer/src/components/library/SongContextMenu.tsx` | 增 `showDelete?: boolean`（默认 true）、`playLabel?: string`（默认 `'立即播放'`） | REQ-3 | T04 |
| `src/renderer/src/components/player/PlayerBar.tsx` | 紧凑「歌名·歌手」右键区 + `SongContextMenu`（`showDelete=false`/`playLabel='重新播放'`）+ 五个 handler + 切歌关菜单 | REQ-3 | T04 |
| `src/renderer/src/utils/searchUtils.ts` | 导出 `SOURCE_GROUP_ORDER`，`groupSongsBySource` 固定序稳定排序 | REQ-4 | T04 |
| `src/main/sources/QQSource.ts` | `QqSongPayload` 补 `fee`/`pay_type`/`privilege`，`isQqPaidPayload` + `mapQqSong` 付费过滤（不臆造 `f` 索引） | REQ-5 | T04 |
| `src/main/sources/KugouSource.ts` | `KugouSongPayload` 补 `Privilege`/`privilege`，`mapKugouSong` 扩展付费过滤 | REQ-5 | T04 |
| `src/renderer/src/pages/GlobalSearchPage.tsx` | 空态中文提示补「已自动跳过付费/VIP」；顶部说明同步固定分组序；`SongContextMenu` 调用兼容 | REQ-4/5 | T04 |
| `src/renderer/src/themeTokens.ts` | `ThemePalette.mode`、5 套旧主题补 `mode:'dark'`、新增 `lightblue`、`ORDER` 长度 6、`LABELS` | REQ-6 | T05 |
| `src/renderer/src/theme.ts` | `mode: palette.mode`；`MuiButton`/`MuiIconButton` token 化立体 `styleOverrides` | REQ-6 | T05 |
| `src/renderer/src/components/layout/DynamicThemeProvider.tsx` | 同步 `document.documentElement.style.colorScheme = palette.mode` | REQ-6 | T05 |
| `src/renderer/src/index.css` | `:root` 首帧变量与 `color-scheme` 同步 lightblue | REQ-6 | T05 |
| `src/renderer/src/components/settings/AppearanceSettings.tsx` | 色卡文字去 `text-white`，改用 `THEME_TOKENS[token].text` | REQ-6 | T05 |
| `src/renderer/src/__tests__/theme-consistency.test.ts` | `THEME_TOKEN_ORDER` 长度断言 5→6 | REQ-6 | T05 |
| `src/renderer/src/__tests__/upgrade-settings-merge.test.ts` | 默认/非法主题断言 `'dark'`→`'lightblue'`、ORDER 6 元素断言 | REQ-6 | T05 |

> **冲突规避**：每个文件只归属一个任务。特别注意 `src/preload/index.ts` 无需代码改动（由 `ElectronAPI` 类型自动推导），避免 T01/T02 写冲突；`src/main/services/SettingsService.ts` 与 `defaultSettings.ts` 同归 T01；5 套旧主题色板不动仅补 `mode` 字段。

---

### 3. 数据结构与接口

#### 3.1 类图（Mermaid classDiagram）

> 独立源文件：`docs/class-diagram-upgrade5.mermaid`。

```mermaid
classDiagram
    class IPC {
        <<module>>
        +PLAYER_AUDIO_LEVEL: string
        +MINI_AUDIO_LEVEL: string
        +wrapIpc(fn): IpcResult
    }
    class ElectronAPI {
        <<interface>>
        +mini.pushAudioLevel(levels: number | number[]): Promise~IpcResult~void~~
        +on.miniAudioLevel(listener: (levels: number[]) => void): Function
    }
    class audioLevelUtil {
        <<module>>
        +MINI_AUDIO_LEVEL_FPS: number
        +SPECTRUM_BAND_COUNT: number
        +SPECTRUM_FFT_SIZE: number
        +normalizeAudioLevel(bins): number
        +buildSpectrumBands(bins, bandCount?): number[]
        +normalizeSpectrumPayload(payload, bandCount?): number[]
        +clampSpectrum(payload, bandCount?): number[]
        +spectrumBarColor(index, bandCount?): string
        +shouldEmitLevel(now, lastEmit, fps?): boolean
    }
    class equalizerEngine {
        <<singleton>>
        +runtime: EqualizerRuntime
        +attach(audio): void
        +ensureAttached(audio, settings): boolean
        +resume(): Promise~void~
        +getAnalyser(): AnalyserNode | null
        +destroy(): void
    }
    class useAudioPlayer {
        <<module>>
        +audioController: AudioController
        +readAnalyserLevel(analyser, buffer): number
        +readAnalyserSpectrum(analyser, buffer, bandCount?): number[]
        -ensureWebAudio(): void
        -unlockOnGesture(): void
        -sampleAndPushSpectrum(): void
    }
    class miniHandlers {
        <<module>>
        +registerMiniHandlers(deps): void
        -handlePlayerAudioLevel(payload): void
    }
    class useMiniPlayer {
        <<module>>
        +state: PlayerStateSnapshot
        +spectrumRef: MutableRefObject~number[]~
        +audioLevelRef: MutableRefObject~number~
    }
    class MiniControlBar {
        +state: PlayerStateSnapshot
        +spectrumRef?: MutableRefObject~number[]~
        +audioLevelRef?: MutableRefObject~number~
        -barRefs: MutableRefObject~(HTMLDivElement|null)[]~
        -dotRefs: MutableRefObject~(HTMLDivElement|null)[]~
        -renderSpectrumFrame(): void
    }
    class resolveAppIconPath {
        <<function>>
        +resolveAppIconPath(): string | null
    }
    class TrayService {
        +create(): void
        -showWindow(): void
    }
    class SongContextMenu {
        +anchor: {x, y} | null
        +song: Song | null
        +playlists: Playlist[]
        +showDelete?: boolean
        +playLabel?: string
        +onPlay(song): void
        +onDelete(song): void
    }
    class PlayerBar {
        -menuAnchor: {x, y} | null
        -menuSong: Song | null
        +handleSongContextMenu(event): void
        +replayCurrent(song): void
    }
    class createSearchContextMenuHandlers {
        <<function>>
        +createSearchContextMenuHandlers(deps): SearchContextMenuHandlers
    }
    class searchUtils {
        <<module>>
        +SOURCE_GROUP_ORDER: readonly string[]
        +sourceBadgeLabel(sourceId): string
        +appendUniqueSongs(existing, incoming): Song[]
        +groupSongsBySource(songs): SongGroup[]
    }
    class GlobalSearchPage {
        -results: Song[]
        -groups: SongGroup[]
        +runSearch(keyword): Promise~void~
    }
    class QQSource {
        +mapQqSong(item, addedAt?): Song | null
        -isQqPaidPayload(item): boolean
        +search(keyword, options?): Promise~Song[]~
        +resolve(song): Promise~ResolvedTrack~
    }
    class KugouSource {
        +mapKugouSong(item, addedAt?): Song | null
        -isKugouPaidPayload(item): boolean
        +search(keyword, options?): Promise~Song[]~
        +resolve(song): Promise~ResolvedTrack~
    }
    class ThemePalette {
        +mode: 'light' | 'dark'
        +primary: string
        +bg: string
        +panel: string
        +text: string
        +rgb: ThemeRgb
    }
    class themeTokens {
        <<module>>
        +THEME_TOKENS: Record~ThemeToken, ThemePalette~
        +THEME_TOKEN_ORDER: readonly ThemeToken[]
        +THEME_LABELS: Record~ThemeToken, string~
        +normalizeThemeToken(value): ThemeToken
    }
    class createAppTheme {
        <<function>>
        +createAppTheme(token): Theme
    }
    class DynamicThemeProvider {
        +setCssVariables(rgb): void
        +setColorScheme(mode): void
    }
    class Settings {
        +theme: ThemeToken
        +miniRhythmMotionEnabled: boolean
    }

    audioLevelUtil <.. useAudioPlayer : buildSpectrumBands / normalizeSpectrumPayload
    audioLevelUtil <.. miniHandlers : normalizeSpectrumPayload
    audioLevelUtil <.. useMiniPlayer : normalizeSpectrumPayload
    audioLevelUtil <.. MiniControlBar : spectrumBarColor
    equalizerEngine <.. useAudioPlayer : getAnalyser / getByteFrequencyData
    useAudioPlayer ..> IPC : PLAYER_AUDIO_LEVEL via api
    IPC ..> miniHandlers : ipcMain.handle
    miniHandlers ..> useMiniPlayer : MINI_AUDIO_LEVEL event
    useMiniPlayer ..> MiniControlBar : spectrumRef
    resolveAppIconPath <.. TrayService : createFromPath + fallback
    PlayerBar --> SongContextMenu : showDelete=false, playLabel=重新播放
    PlayerBar ..> createSearchContextMenuHandlers : handlers
    createSearchContextMenuHandlers ..> SongContextMenu : callbacks
    GlobalSearchPage ..> searchUtils : groups / SOURCE_GROUP_ORDER
    GlobalSearchPage --> SongContextMenu : showDelete default true
    QQSource ..> GlobalSearchPage : free Song[]
    KugouSource ..> GlobalSearchPage : free Song[]
    themeTokens --> ThemePalette : THEME_TOKENS
    createAppTheme ..> themeTokens : palette.mode
    DynamicThemeProvider --> createAppTheme : MUI Theme + colorScheme
    Settings --> themeTokens : theme = lightblue
```

#### 3.2 关键接口签名（TypeScript）

```ts
// ---- shared/utils/audioLevel.ts（新增纯函数，旧函数保留）----
export const SPECTRUM_BAND_COUNT = 16;
export const SPECTRUM_FFT_SIZE = 512;
export const SPECTRUM_GAIN = 1.6;
export function buildSpectrumBands(buffer: Uint8Array, bandCount = SPECTRUM_BAND_COUNT): number[];
export function normalizeSpectrumPayload(
  payload: number | number[] | unknown,
  bandCount = SPECTRUM_BAND_COUNT,
): number[];
export function clampSpectrum(payload: unknown, bandCount = SPECTRUM_BAND_COUNT): number[];
export function spectrumBarColor(index: number, bandCount = SPECTRUM_BAND_COUNT): string; // hsl 0..120
// 既有：normalizeAudioLevel(bins, lowBinCount?) / clampLevel / shouldEmitLevel / MINI_RESUME_EVENT

// ---- shared/types/ipc.ts ----
export const IPC = {
  // ...既有
  PLAYER_AUDIO_LEVEL: 'player:audio-level', // 主窗口→主进程(invoke)：number | number[]（旧单值兼容）
  MINI_AUDIO_LEVEL: 'mini:audio-level',     // 主进程→迷你窗(event)：number[]（固定 16 段 0..1）
} as const;
export interface ElectronAPI {
  mini: {
    // ...既有
    pushAudioLevel: (levels: number | number[]) => Promise<IpcResult<void>>;
  };
  on: {
    // ...既有
    miniAudioLevel: (listener: (levels: number[]) => void) => () => void;
  };
}

// ---- renderer/hooks/useAudioPlayer.ts ----
export function readAnalyserSpectrum(
  analyser: AnalyserNode | null,
  buffer: Uint8Array<ArrayBuffer> | null,
  bandCount?: number,
): number[]; // getByteFrequencyData 抛错/无节点 → Array(16).fill(0)

// ---- renderer/hooks/useMiniPlayer.ts ----
export interface MiniPlayerHook {
  state: PlayerStateSnapshot;
  spectrumRef: React.MutableRefObject<number[]>;       // 16 段 0..1，写 ref 不触发重渲染
  audioLevelRef?: React.MutableRefObject<number>;      // 兼容别名（旧调用方/测试）
  command: (command: MiniCommand) => void;
  close: () => void;
}

// ---- renderer/components/mini/MiniControlBar.tsx ----
export interface MiniControlBarProps {
  state: PlayerStateSnapshot;
  command: (command: MiniCommand) => void;
  close: () => void;
  spectrumRef?: MutableRefObject<number[]>;
  audioLevelRef?: MutableRefObject<number>;            // 旧单值降级为 16 段均匀能量
}

// ---- main/utils/path.ts ----
export function resolveAppIconPath(): string | null;   // appPath build → resourcesPath → cwd

// ---- renderer/components/library/SongContextMenu.tsx ----
export interface SongContextMenuProps {
  // ...既有
  showDelete?: boolean;   // 默认 true；PlayerBar 传 false
  playLabel?: string;     // 默认 '立即播放'；PlayerBar 传 '重新播放'
  onDelete?: (song: Song) => void; // 保留必传兼容，建议改可选默认 noop
}

// ---- renderer/utils/searchUtils.ts ----
export const SOURCE_GROUP_ORDER = ['bilibili', 'netease-search', 'qq', 'kugou'] as const;
export function groupSongsBySource(songs: Song[]): SongGroup[]; // 固定序、组内与未知组稳定

// ---- main/sources/QQSource.ts / KugouSource.ts ----
export interface QqSongPayload {
  /* ...既有 */ fee?: number; pay_type?: number; privilege?: number;
}
export interface KugouSongPayload {
  /* ...既有 */ Privilege?: number; privilege?: number;
}
export function isQqPaidPayload(item: QqSongPayload): boolean;     // 仅直接字段 > 0，不臆造 f 索引
export function isKugouPaidPayload(item: KugouSongPayload): boolean;

// ---- shared/types/models.ts / renderer/themeTokens.ts ----
export type ThemeToken = 'dark' | 'midnight' | 'ocean' | 'forest' | 'sunset' | 'lightblue';
export interface ThemePalette {
  mode: 'light' | 'dark';   // 旧 5 套 'dark'，lightblue 'light'
  /* ...既有色板 + rgb */
}
export const THEME_TOKEN_ORDER: readonly ThemeToken[] =
  ['dark', 'midnight', 'ocean', 'forest', 'sunset', 'lightblue'];
export const THEME_LABELS: Record<ThemeToken, string>; // lightblue: '淡蓝'

// ---- 设置默认值（defaultSettings.ts 与 SettingsService.getDefault() 必须同步）----
theme: 'lightblue';
miniRhythmMotionEnabled: true; // 不变
```

---

### 4. 程序调用流程（时序图）

> 独立源文件：`docs/sequence-diagram-upgrade5.mermaid`。覆盖链路 A（频谱）、链路 B（搜索付费过滤+分组置顶）、链路 C（当前播放右键菜单）、链路 D（托盘图标）。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant AP as useAudioPlayer<br/>(audioController)
    participant EQ as equalizerEngine<br/>(AnalyserNode)
    participant API as api/index.ts<br/>(unwrap / 静默降级)
    participant MH as 主进程<br/>miniHandlers
    participant UM as useMiniPlayer
    participant MC as MiniControlBar<br/>(16 柱 + 光点)
    participant GS as GlobalSearchPage
    participant SM as 主进程<br/>SourceManager
    participant QQ as QQSource
    participant KG as KugouSource
    participant PB as PlayerBar
    participant SCM as SongContextMenu
    participant TP as TrayService<br/>+ resolveAppIconPath

    Note over U,MC: 链路 A — 播放 → AnalyserNode 16 段对数分桶 → PLAYER_AUDIO_LEVEL 上行 → MINI_AUDIO_LEVEL 下行 → 迷你窗 16 柱渲染（REQ-1）
    U->>AP: 点击歌曲（pointerdown 手势栈）
    AP->>AP: ensureWebAudio / unlockOnGesture（手势栈内、早于 audio.play()）<br/>仅 attach+resume，绝不改时序
    AP->>EQ: ensureAttached(audio, settings) → attach<br/>source→low→mid→high→analyser(fftSize=512)→destination
    AP->>AP: audio.play()（出声红线）
    loop rAF + shouldEmitLevel(now, lastEmit, 30fps)
        AP->>EQ: getAnalyser() + runtime.levelBuffer
        EQ-->>AP: getByteFrequencyData(buffer)（256 bins）
        AP->>AP: readAnalyserSpectrum → buildSpectrumBands(buffer,16)<br/>对数分桶 + 各段均值 + 增益 + clamp 0..1
        AP->>API: api.mini.pushAudioLevel(number[] 16 段)
        API->>MH: IPC.PLAYER_AUDIO_LEVEL（number | number[]）
        MH->>MH: normalizeSpectrumPayload(payload,16)<br/>旧单值 → 均匀能量；异常 → 全零
        MH->>UM: webContents.send(IPC.MINI_AUDIO_LEVEL, number[])
        UM->>UM: spectrumRef.current = normalizeSpectrumPayload(bands,16)<br/>写 ref，不触发 setState
        UM->>MC: 暴露 spectrumRef
        MC->>MC: rAF 直改 16 个柱 style.height + 16 个光点 style.opacity/scale<br/>色相 0→120 红→黄→绿；pointer-events:none
    end
    Note over AP,MC: 暂停/停止/无歌曲/律动开关关/reduced-motion/MINI_CLOSED → 推 16 段全零、停 rAF、光点熄灭（不影响播放与音频图）

    Note over U,GS: 链路 B — 搜索 → 付费过滤 → 固定分组排序 → B站置顶展示（REQ-4/REQ-5）
    U->>GS: 输入关键词并回车
    GS->>API: 已启用音源逐个 api.source.search(kw, sourceId)
    API->>SM: SOURCE_SEARCH
    par 四源并发 fail-soft
        SM->>QQ: mapQqSong(fee / pay_type / privilege > 0 → null)
        QQ-->>SM: 免费 Song[]
        SM->>KG: mapKugouSong(PayType / Privilege / privilege > 0 → null)
        KG-->>SM: 免费 Song[]
        SM->>SM: 网易云 fee===1 跳过 / B站无付费概念
    end
    SM-->>GS: 各源免费结果（requestSeq 一致才追加）
    GS->>GS: appendUniqueSongs 按身份键去重
    GS->>GS: groupSongsBySource → SOURCE_GROUP_ORDER 固定排序<br/>bilibili > netease-search > qq > kugou > 其它(稳定)
    GS-->>U: B站分组置顶 + 来源徽标不变；全空显示「已自动跳过付费 / VIP 歌曲」
    Note over SM,GS: 漏网付费曲点击时 resolve 抛 SourceError('VIP_OR_PAID') → 中文 Toast，不破解、不静默

    Note over U,PB: 链路 C — 当前播放歌曲信息区右键菜单（REQ-3，Q-5/Q-6）
    U->>PB: 在左侧紧凑「歌名·歌手」区右键
    PB->>PB: preventDefault + 记录 {clientX,clientY} + current Song 快照
    PB->>SCM: showDelete=false, playLabel='重新播放', handlers, playlists
    SCM-->>U: 重新播放 / 收藏·取消收藏 / 下一首播放 / 加入队列 / 加入「歌单名」
    alt 重新播放
        U->>SCM: 点击「重新播放」
        SCM->>PB: onPlay(current)
        PB->>AP: audioController.seek(0) + audioController.play()<br/>不重建音频图、不重复 attach
    else 收藏 / 加入歌单 / 下一首播放 / 加入队列
        U->>SCM: 点击对应项
        SCM->>PB: createSearchContextMenuHandlers（完整 Song 快照）
        PB->>PB: toggleFavorite / addSong / playNext / appendToQueue（当前曲幂等）
        PB-->>U: Toast 提示
    end
    Note over PB,SCM: 切歌 effect 关闭菜单；无当前曲右键不弹菜单

    Note over U,TP: 链路 D — 托盘图标初始化与恢复窗口（REQ-2）
    TP->>TP: resolveAppIconPath() 依次尝试 appPath/build/icon.ico、resourcesPath/icon.ico、cwd/build/icon.ico
    alt 命中真实 .ico
        TP->>TP: nativeImage.createFromPath(iconPath) → Tray + BrowserWindow.icon
    else 缺失（单测/异常环境）
        TP->>TP: 回退 nativeImage.createFromDataURL(TRAY_ICON_DATA)
    end
    U->>TP: 关闭主窗口（最小化到托盘：开）
    TP->>TP: mainWindow.hide()，托盘图标常驻
    U->>TP: 双击托盘图标 / 右键「显示lismumidia」
    TP->>TP: mainWindow.show() + restore() + focus()
```

---

### 5. 待明确事项与默认决策（不阻塞实现）

| # | 歧义点 | 默认决策 |
|---|---|---|
| 1 | QQ 搜索响应 `f` 竖线字段中是否有可靠付费位 | 按 Q-8 **不臆造字段索引**；仅读取直接字段 `fee`/`pay_type`/`privilege`，其余依赖 resolve `VIP_OR_PAID` 中文兜底，宁可少过滤不可误杀免费歌。工程师实测若确认某索引稳定可另行补入 |
| 2 | 既有测试断言与新契约冲突 | 明确同步 4 处：`bugfix-audio-graph-wiring.test.ts` fftSize 256→512；`bugfix-motion-playback.test.ts` reduced-motion push 值 `0`→16 段全零数组；`theme-consistency.test.ts` 长度 5→6；`upgrade-settings-merge.test.ts` 默认/非法主题 `'dark'`→`'lightblue'`、ORDER 补 `'lightblue'` |
| 3 | `normalizeThemeToken` 非法值回退 `'dark'` 还是默认 `'lightblue'` | 保持回退 `'dark'`（沿用 UPGRADE1~4 语义）；`mergeSettingsWithDefaults` 非法值回退 `defaults.theme`（即 `'lightblue'`），二者行为不同但均有单测覆盖 |
| 4 | 迷你窗布局高度 168px 是否容纳 16 柱频谱 | 频谱区固定 44~48px（柱高 2~40px + 光点 4px），置于标题栏 28px 下方、曲名上方；其余曲名/进度/控制/音量压缩间距但保持可点，必要时把频谱区设为 `shrink-0`、内容区 `min-h-0 flex-1` |
| 5 | 当前播放曲「下一首播放 / 加入队列」重复加入是否提示 | `playerStore` 对当前曲已是幂等 no-op；仍按 `createSearchContextMenuHandlers` 给成功 Toast，不报错、不重复入队 |
| 6 | `.ico` 生成脚本是否作为运行时依赖 | **否**：一次性离线生成并提交 `build/icon.ico`，脚本仅留在 `build/` 便于复现；运行时只做 `existsSync` + `nativeImage.createFromPath`，缺文件回退 base64 |
| 7 | 主题切换时 `BrowserWindow.backgroundColor` 是否动态更新 | 本轮不做；主窗口初始色随默认 lightblue，加载后由 CSS 变量/`CssBaseline` 接管，切主题即时生效 |
| 8 | P1/P2 可选增强（柱数/灵敏度设置、托盘状态图标、歌词窗频谱、主题级按钮强度） | **本轮不做**，不阻塞 P0 交付 |

---

## Part B — 任务分解

### 6. 依赖包清单

**无新增依赖。** 说明与替代方案：

- `.ico` 合成：Node 内置 `node:fs` / `node:path` / `node:zlib`（PNG deflate + CRC32），零第三方包。
- 16 柱频谱：复用 Web Audio `AnalyserNode` + `requestAnimationFrame` + DOM `style` 直改，零动画库。
- IPC 数组载荷：复用既有 `IPC` 白名单 / `wrapIpc` / `preload` / `api` 解包，零新增通道。
- 立体按钮：复用 MUI `createTheme` 的 `components.*.styleOverrides` + CSS 变量，零新 UI 库。
- 托盘/菜单/主题/过滤：复用 `nativeImage`、`SongContextMenu`、`createSearchContextMenuHandlers`、`SourceManager`、纯 TypeScript 过滤函数。

> `package.json` 依赖不变（`react`/`react-dom`/`@mui/material`/`@mui/icons-material`/`zustand`/`electron-store`/`better-sqlite3`/`fast-glob`/`electron-log` 等）。

### 7. 任务列表（5 项，按依赖顺序；T02~T05 文件集合互不重叠，仅依赖 T01，可并行）

> 规则约束：≤5 任务、每任务 ≥3 文件、T01 为项目基础设施（配置 + 共享契约 + 资源 + 设置默认一次性落地）。**文件集合零重叠**。

#### T01 — 基础设施：共享契约 / IPC 载荷 / 频谱纯函数 / 设置默认 / .ico 资源（P0，依赖：无）

- **对应需求**：REQ-1/REQ-2/REQ-6 的公共底座（Q-1/Q-2/Q-4/Q-9）。
- **源文件**：`src/shared/types/ipc.ts`、`src/shared/types/models.ts`、`src/renderer/src/api/index.ts`、`src/shared/utils/audioLevel.ts`、`src/shared/utils/settings.ts`、`src/renderer/src/utils/defaultSettings.ts`、`src/main/services/SettingsService.ts`、`build/generate-icon.mjs`（新）、`build/icon.ico`（新）、`electron-builder.yml`、`src/renderer/src/__tests__/upgrade5-shared-contracts.test.ts`（新）。
- **要点**：一次性定义 `number | number[]`/`number[]` IPC 契约 + api noop 兼容；16 段对数分桶与 `normalizeSpectrumPayload`/`spectrumBarColor` 纯函数（保留单值旧函数）；`ThemeToken` 加 `lightblue`、合法数组与**双处**默认主题切换；零依赖生成多尺寸 `build/icon.ico` 并配置 `win.icon` + `extraResources`。
- **验收点**：`npm run typecheck`；分桶数量恒 16、单值 `0.5`→16 段 `0.5`、异常→全零、clamp 0..1、30fps 节流；`.ico` 文件头 `00 00 01 00` 且含 16/32/48/256 帧；`defaultSettings().theme` 与 `SettingsService.getDefault().theme` 均为 `'lightblue'`；桥缺失时 `api.mini.pushAudioLevel`/`api.on.miniAudioLevel` 静默 noop。

#### T02 — 迷你窗 16 柱频谱全链路（REQ-1，P0，依赖：T01）

- **对应需求**：REQ-1（AC-1.1~1.6，Q-1/Q-2/Q-3，出声红线）。
- **源文件**：`src/renderer/src/hooks/useEqualizer.ts`、`src/renderer/src/hooks/useAudioPlayer.ts`、`src/main/ipc/miniHandlers.ts`、`src/renderer/src/hooks/useMiniPlayer.ts`、`src/renderer/src/components/mini/MiniControlBar.tsx`、`src/renderer/src/__tests__/bugfix-audio-graph-wiring.test.ts`（断言更新）、`src/renderer/src/__tests__/bugfix-motion-playback.test.ts`（断言更新）、`src/renderer/src/__tests__/upgrade5-spectrum.test.ts`（新）。
- **要点**：`fftSize=512` 与 256-bin buffer；`readAnalyserSpectrum` + 30fps 推 16 段数组、暂停/MINI_CLOSED 推全零；主进程归一广播；`spectrumRef` 写 ref；MiniControlBar 16 柱红→黄→绿 + 16 光点 rAF 直改 DOM。**严禁改动 attach/resume 手势栈与 9 处 resume 时序、严禁 destroy 音频链路**。
- **验收点**：AC-1.1~1.6；`high→analyser→destination` 接线断言不变且 `fftSize=512`；低/中/高频独立跳动、暂停归零、光点熄灭、`pointer-events:none`、≤30fps、reduced-motion 无动画、律动关静止；`pushAudioLevel(0.5)` 与缺方法替身不报错、taint 全零；**冷启动点播出声 / 切歌出声 / 开 EQ 不静音**三类回归通过。

#### T03 — 托盘图标可见可恢复（REQ-2，P0，依赖：T01）

- **对应需求**：REQ-2（AC-2.1~2.4，Q-4）。
- **源文件**：`src/main/utils/path.ts`、`src/main/services/TrayService.ts`、`src/main/windows/mainWindow.ts`、`src/main/windows/miniWindow.ts`、`src/renderer/src/__tests__/upgrade5-tray-icon.test.ts`（新）。
- **要点**：`resolveAppIconPath()` 三级路径探测；Tray `createFromPath` + `isEmpty()`/null 回退 base64；主窗口与迷你窗 `icon` 引用；保留双击恢复与右键菜单，`main/index.ts` 托盘最小化逻辑不动。
- **验收点**：AC-2.1~2.4；`.ico` 合法可显示；启动通知区出现 lismumidia 图标、最小化后常驻、双击恢复聚焦；主/迷你窗图标一致；文件缺失时回退 base64 不崩；`npm run typecheck`。

#### T04 — 当前播放菜单 + B站置顶 + 付费过滤（REQ-3/REQ-4/REQ-5，P0，依赖：T01）

- **对应需求**：REQ-3（AC-3.1~3.4，Q-5/Q-6）、REQ-4（AC-4.1~4.3，Q-7）、REQ-5（AC-5.1~5.4，Q-8）。
- **源文件**：`src/renderer/src/components/library/SongContextMenu.tsx`、`src/renderer/src/components/player/PlayerBar.tsx`、`src/renderer/src/utils/searchUtils.ts`、`src/main/sources/QQSource.ts`、`src/main/sources/KugouSource.ts`、`src/renderer/src/pages/GlobalSearchPage.tsx`、`src/renderer/src/__tests__/upgrade5-search-menu-paid.test.ts`（新）。
- **要点**：PlayerBar 紧凑歌曲信息区右键 + `showDelete=false`/`playLabel='重新播放'` + 五个 handler；`SOURCE_GROUP_ORDER` 固定稳定排序；QQ/酷狗搜索阶段付费字段过滤 + resolve 兜底不变；全空中文提示；合规红线（只过滤不破解）。
- **验收点**：五项菜单生效且无「从曲库移除」、重新播放回到开头且不重建音频图、切歌关菜单、窄窗不溢出；任意返回顺序 B站恒定置顶且徽标/组内序/去重不变；付费字段歌曲不出现、免费歌可播、漏网曲中文提示；既有 `global-search-context-menu`/`global-search` 用例回归。

#### T05 — 淡蓝立体主题设为默认 + 全量集成回归（REQ-6 + 交付，P0，依赖：T01、T02、T03、T04 验收后收口）

- **对应需求**：REQ-6（AC-6.1~6.5，Q-9/Q-10）+ 6 项需求统一回归交付。
- **源文件**：`src/renderer/src/themeTokens.ts`、`src/renderer/src/theme.ts`、`src/renderer/src/components/layout/DynamicThemeProvider.tsx`、`src/renderer/src/index.css`、`src/renderer/src/components/settings/AppearanceSettings.tsx`、`src/renderer/src/__tests__/theme-consistency.test.ts`（断言更新）、`src/renderer/src/__tests__/upgrade-settings-merge.test.ts`（断言更新）、`src/renderer/src/__tests__/upgrade5-theme.test.ts`（新）。
- **要点**：`lightblue` 第 6 套主题 + `mode` 数据化 + `colorScheme` + 首帧 CSS 默认；`MuiButton`/`MuiIconButton` token 化立体 `styleOverrides`；色卡文字 token 化；同步 2 处既有测试断言；最终执行 `npm test`（562 基线 + 新增全绿）、`npm run typecheck`、`npm run dist`，人工复验出声红线与全部 AC。
- **验收点**：AC-6.1~6.5；6 色卡、默认淡蓝、原有 5 套零回归、按钮立体阴影/高光随主题切换且无硬编码色、老配置保留原主题；全量测试与打包通过、产物可启动、品牌 `lismumidia` 无误写、**默认点播立即出声人工复验通过**。

> **并行说明**：T01 完成后，T02/T03/T04/T05 的文件集合**完全不重叠**，可四路并行开发与单测；T05 的最终全量集成回归与打包需在 T02~T04 全部合入后统一执行（故依赖图标注为 T01~T04）。关键隔离：出声红线相关代码全部集中在 T02，主题与图标分别集中在 T05/T03，互不触碰 `useAudioPlayer.ts` 手势栈。

### 8. 共享知识（跨文件约定）

1. **频谱契约**：`SPECTRUM_BAND_COUNT = 16`、`SPECTRUM_FFT_SIZE = 512`、30fps（`MINI_AUDIO_LEVEL_FPS = 30`）；`PLAYER_AUDIO_LEVEL` 上行接受 `number | number[]`，`MINI_AUDIO_LEVEL` 下行恒为 `number[]`（16 段 0..1）；`normalizeSpectrumPayload` 是唯一归一化入口：数组截齐/补零，单值均匀填充，异常全零；桥或方法缺失一律 noop，绝不抛错影响播放。
2. **对数分桶与配色**：`MIN_BIN=1` 到 `buffer.length` 等比生成 17 个严格递增边界划分 16 桶（低频 1~2 bin 窄桶、高频宽桶，无空桶/无重叠），每桶取均值 `/255 * 1.6` 并 clamp 0..1；色相 `0→120` 红→黄→绿由 `spectrumBarColor(index)` 在 `shared/utils/audioLevel.ts` 计算，渲染组件不硬编码颜色；柱与光点均 `pointer-events: none`；rAF 直改 DOM，禁止高频 setState。
3. **出声红线（最高优先级）**：`ensureWebAudio`/`unlockOnGesture`/`applyAudioSetting` 的 attach+resume 只允许在真实用户手势栈内、早于 `audio.play()`；模块初始化与切歌 effect 只 resume 不 attach；9 处 resume 覆盖不得删改；`source→low→mid→high→analyser→destination` 常驻链路不得 destroy；本轮频谱改造只读取数据与扩展 IPC。改完必跑「冷启动点播出声」「切歌出声」「开 EQ 不静音」。
4. **律动与降级**：沿用 `miniRhythmMotionEnabled`（默认 true，不新增开关）；暂停/停止/无歌曲/开关关/reduced-motion/MINI_CLOSED 时推 16 段全零、停 rAF、光点熄灭；`getByteFrequencyData` 抛错（taint）静默全零。
5. **托盘图标路径与回退**：`build/icon.ico` 由 `build/generate-icon.mjs` 零依赖生成，`electron-builder.yml` 配 `win.icon` 与 `extraResources`；运行时 `resolveAppIconPath()` 按 `app.getAppPath()/build/icon.ico` → `process.resourcesPath/icon.ico` → `process.cwd()/build/icon.ico` 探测，失败回退 `TRAY_ICON_DATA` base64；双击托盘恢复/聚焦主窗口。
6. **当前播放菜单语义**：`SongContextMenu.showDelete` 默认 `true`、`playLabel` 默认 `'立即播放'`；PlayerBar 传 `showDelete=false`、`playLabel='重新播放'`（seek(0)+play，不重建音频图）；其余四项复用 `createSearchContextMenuHandlers`，收藏/加歌单传完整 `Song` 快照，下一首/加队列对当前曲幂等 no-op；切歌关菜单。
7. **分组顺序与徽标**：`SOURCE_GROUP_ORDER = ['bilibili', 'netease-search', 'qq', 'kugou']`，未知归「其它」(rank 4) 且组内/未知组保持首次出现稳定序；`SOURCE_BADGE_LABELS` 与 `appendUniqueSongs` 不变。
8. **付费过滤与合规**：网易云 `fee===1`；酷狗 `PayType>0 || Privilege>0 || privilege>0`；QQ 仅直接字段 `fee>0 || pay_type>0 || privilege>0`（不臆造 `f` 竖线索引）；resolve 阶段 `SourceError('VIP_OR_PAID', 中文提示)` 兜底；**只过滤，不破解 VIP / 不解密 / 不伪造签名**；联网仅在主进程。
9. **主题 token 与立体按钮**：`ThemeToken` 6 值，`lightblue` 默认，`ThemePalette.mode` 数据化（旧 5 套 `'dark'`、lightblue `'light'`）；`defaultSettings.ts` 与 `SettingsService.getDefault()` 同步；立体按钮阴影/高光一律 `rgb(var(--app-*) / …)` + 白色光照，禁止硬编码主题色；5 套旧主题色板不动。
10. **测试基线**：562 tests 不可回归；4 处既有断言需按新契约同步；全部新增用例 + `npm test` + `npm run typecheck` + `npm run dist` 全绿；品牌固定 `lismumidia`，误写零容忍。

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 基础设施与共享契约<br/>P0 · IPC/纯函数/设置默认/.ico/builder"]
    T02["T02 迷你窗 16 柱频谱全链路<br/>P0 · REQ-1 · 出声红线"]
    T03["T03 托盘图标可见可恢复<br/>P0 · REQ-2"]
    T04["T04 当前播放菜单 + B站置顶 + 付费过滤<br/>P0 · REQ-3/4/5"]
    T05["T05 淡蓝立体主题 + 全量集成回归<br/>P0 · REQ-6 + 交付"]

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T01 --> T05
    T02 -. "全量回归收口" .-> T05
    T03 -. "全量回归收口" .-> T05
    T04 -. "全量回归收口" .-> T05

    classDef base fill:#1c1c1f,stroke:#5aa9e6,color:#eaf4ff;
    classDef task fill:#26262a,stroke:#9ca3af,color:#f3f4f6;
    classDef done fill:#143b4f,stroke:#38bdf8,color:#e0f7ff;
    class T01 base;
    class T02,T03,T04 task;
    class T05 done;
```

---

## 交付清单

- 本文：`docs/ARCHITECTURE-UPGRADE5.md`
- 类图：`docs/class-diagram-upgrade5.mermaid`
- 时序图：`docs/sequence-diagram-upgrade5.mermaid`
- 回归：562 tests 基线 + 新增用例全绿；`npm run typecheck`、`npm run dist` 通过；迷你窗 16 柱跳动脉冲与暂停归零、托盘图标可见且双击恢复、当前播放右键菜单（重新播放）、B站置顶与付费过滤、默认淡蓝立体主题、旧主题与旧配置零回归手动验证通过；**默认点播立即出声红线人工复验**；品牌 `lismumidia` 不变。
