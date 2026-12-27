# 系统架构设计 + 任务分解 —「lismumidia」四平台聚合 / 播放修复 / 空间音效 / 迷你窗律动（UPGRADE4）

> **文档性质**：增量架构设计，基于 `docs/PRD-UPGRADE4.md`（8 项需求 REQ-1~8、39 条验收标准、8 个待确认问题的主理人最终裁决）。**不重写** `docs/ARCHITECTURE.md` / `ARCHITECTURE-UPGRADE.md` / `ARCHITECTURE-UPGRADE2.md` / `ARCHITECTURE-UPGRADE3.md`，仅描述本轮增量。
> **基线**：Electron 28 + React 18 + TypeScript + MUI 5 + Tailwind 3 + zustand 4 + electron-store / better-sqlite3；沿用既有技术栈，**零新增依赖**。
> **回归基线**：55 files / 481 tests 全绿（主理人实测）；本轮新增用例一并全绿，`npm test` + `npm run typecheck` + `npm run dist` 通过。
> 本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 0. 设计总纲与主理人裁决落地表

架构原则：**不引入新框架、不重写已交付能力、不突破合规红线**；所有升级以「复用既有基础设施 + 增量扩展」落地。下表为逐行核对源码后确认可复用的既有能力。

| 既有能力 | 位置（源码实证） | 本轮如何复用 |
|---|---|---|
| `MusicSource` 插件契约 + `SourceManager` 聚合 | `src/shared/types/source.ts`（`search`/`resolve`/`parseUrl`/`SourceError`）；`src/main/services/SourceManager.ts:42` `search(keyword, sourceId?)` 按 id 定向、`Promise.allSettled` fail-soft、`isEnabled()` 用 `enabledSources[id] !== false`（`:117`） | 新增 QQSource/KugouSource 只实现契约 + `sources/index.ts` 注册；热歌池复用 `search(keyword, sourceId)` 定向三平台；老配置缺键天然启用，零迁移 |
| `ResolvedTrack` + `StreamProxyService` 本地回环代理 | `src/main/services/StreamProxyService.ts:131` 注入 `track.headers`、`:180` `net.request`、Range 透传 206、`:218` `Access-Control-Allow-Origin: *` | 网易云播放链路修复的核心排查点（Referer / 协议 / CORS / media error），不动搜索接口 |
| 统一身份键 `songIdentityKey` | `src/shared/utils/libraryIdentity.ts:27` `platformId = bvid \|\| douyinId \|\| neteaseSearchId` | 纳入 `qqSongId`/`kugouFileHash`，`appendUniqueSongs`/歌词身份键缓存自动受益，**不新增第五套规则** |
| 来源徽标 `sourceBadgeLabel` / `SOURCE_BADGE_LABELS` | `src/renderer/src/utils/searchUtils.ts:5`；`appendUniqueSongs`（`:26`）、`groupSongsBySource`（`:52`） | 补 `qq → QQ音乐`、`kugou → 酷狗音乐`，聚合结果按来源分组展示 |
| IPC 白名单 + `IpcResult` 包裹 | `src/shared/types/ipc.ts`（`IPC` 表 + `wrapIpc`/`ok`/`fail`）、`src/preload/index.ts`、`src/renderer/src/api/index.ts`（`unwrap`）、`src/main/ipc/*Handlers.ts` | 2 个新通道（`SOURCE_DOUYIN_HOT_POOL`/`PLAYER_AUDIO_LEVEL`）+ 1 个下行事件（`MINI_AUDIO_LEVEL`）进 `IPC` 表与 `ElectronAPI`；preload 只暴露白名单；handler 用 `wrapIpc`；api 层 `unwrap`；桥不可用静默降级 |
| 榜单/抖音池内存 TTL 缓存思路 | `src/main/services/RankingService.ts:56` `cache = Map` + `RANKING_CACHE_TTL_MS = 30*60*1000`（`src/shared/config/rankings.ts:81`） | 抖音热歌池照搬「进程内 Map + TTL 30min + 失败保留旧缓存/静默降级」 |
| 歌词多候选三态流（UPGRADE3 已交付） | `src/main/services/LyricService.ts:194` `searchOnlineCandidates` / `:214` `selectCandidate`；`src/renderer/src/hooks/useLyrics.ts:43` `searchLyricCandidates`；`LyricCandidateDialog.tsx`；`decideCandidateAction`（`shared/utils/lyricCandidates.ts`） | 「按歌名搜歌词」构造临时 `Song` 复用整套候选流，**不新增检索 IPC、不改核心服务** |
| Web Audio 三段 EQ 引擎 | `src/renderer/src/hooks/useEqualizer.ts:21` `equalizerEngine`（`source→low→mid→high→destination` 常驻链路）；`shared/utils/equalizer.ts` 预设表 | 空间音效在 `high→destination` 之间可选追加 Convolver/Delay 节点；频谱分析挂**同一** `AudioContext` |
| 迷你窗状态镜像 + 事件 | `src/main/ipc/miniHandlers.ts:23` `MiniStateMirror`、`:40` `broadcastToMini`；`shared/utils/miniState.ts`；`useMiniPlayer.ts`、`MiniControlBar.tsx` | 律动能量走**独立轻量事件**（不污染 `PlayerStateSnapshot` 的 `shouldPushSnapshot` 节流）；沿用既有 `on.*` 订阅封装 |

主理人 8 项裁决落地（优先级高于 PRD 中 PM 建议）：

| ID | 裁决 | 落地位置 |
|---|---|---|
| Q-1 | 抖音热歌池 ≤30 首、TTL 30min | `DouyinHotPoolService.ts` `HOT_POOL_LIMIT=30` + `HOT_POOL_TTL_MS=30*60*1000` |
| Q-2 | 两入口互补：内置聚合搜索 + 抖音热歌池入口 | REQ-1（四平台聚合）负责按歌名直接命中；`DouyinSourceView.tsx` 新增「抖音热歌」按钮按歌名/歌手本地过滤 |
| Q-3 | QQ/酷狗直链端点工程师实测公开端点，不碰 VIP/签名 | `QQSource.resolve`/`KugouSource.resolve` 候选端点数组逐个尝试，拿不到抛 `SourceError('VIP_OR_PAID')` |
| Q-4 | 按歌名搜歌词默认不应用到当前曲，应用到当前曲列 P2 | `LyricInputDialog` + `searchLyricCandidates(tempSong)` 写 `lyricStore`；P2 不做 |
| Q-5 | `NetworkSourceView.tsx` 保留文件，仅从 UI 移除入口 | `OnlineSourcesPage.tsx` 移除 Tab/类型/import/渲染分支；文件与 `PublicApiSource` 保留 |
| Q-6 | 空间音效开关放设置页，不动迷你窗下拉 | `EqualizerSettings.tsx` 新增「空间音效」分组；迷你窗 `equalizerPreset` 下拉不变 |
| Q-7 | 新增 `MINI_AUDIO_LEVEL` 轻量事件，不复用重量快照 | 新通道 `PLAYER_AUDIO_LEVEL`（上行）+ `MINI_AUDIO_LEVEL`（下行），仅携带 0–1 数值、30fps 节流 |
| Q-8 | 迷你窗律动默认开、可关，尊重 `prefers-reduced-motion` | `miniRhythmMotionEnabled` 默认 true；`matchMedia` 检测 + 暂停静止 + 用户开关 |

---

## Part A — 系统设计

### 1. 实现方案与框架选型

#### 1.1 技术栈（沿用，零新增框架/依赖）

Electron 28（contextIsolation 白名单 IPC）、React 18、TypeScript、MUI 5、Tailwind 3、zustand 4、Node `fetch`（经 `src/main/utils/http.ts` 的 `httpJson`/`httpRequest`，默认注入 UA + `timeoutMs` 中止 + `SourceError` 中文归一化）、electron-store（`SettingsService`）/ better-sqlite3（歌词与曲库缓存）。**依赖包：无新增**（详见第 6 节）。

架构模式：主进程服务层（`SourceManager`/`StreamProxyService`/`LyricService` + 新增 `DouyinHotPoolService`）+ IPC handler 层（`sourceHandlers`/`miniHandlers` 扩展）+ 渲染进程 hooks（`useAudioPlayer`/`useEqualizer`/`useMiniPlayer`/`useLyrics`）+ store（`searchStore`/`lyricStore`/`settingsStore`）+ api 封装（`api.*` 统一 `unwrap`）。

#### 1.2 八大技术难点与决策

**难点一：四平台零配置内置聚合（REQ-1）**

- **"配置合并成一个配置"的落地语义 = 取消逐源配置负担**：四源内置、默认启用、只读公开接口；配置面收敛为「设置 → 音源管理」的启用/禁用开关（既有 `enabledSources`）。**不新增 API 地址输入框**。B站/抖音 Cookie 维持可选增强（默认空）。
- **QQSource（新增 `src/main/sources/QQSource.ts`）**：
  - 搜索端点：弃用失效的 `client_search_cp`，改用实测可用的 `https://c.y.qq.com/v8/fcg-bin/search_cp`。设计成**候选端点数组** `QQ_SEARCH_ENDPOINTS`（首选 `v8/fcg-bin/search_cp`，备选 `y.qq.com` 其它公开端点），逐个尝试、首个返回 `data.songlist[]` 非空即采用；全部失败抛 `SourceError('NETWORK')`。解析 `songlist[]` 的 `songname` + `singer[].name` + `songmid`，**兼容两种响应结构**（`songlist[i]` 直接含字段 / `songlist[i].data` 含字段，参照 `RankingService.ts:39` 的 `QqPayload`）。
  - 播放直链：从 `songmid` 拼公开直链候选数组（如 `https://ws.stream.qqmusic.qq.com/C100<songmid>.m4a?fromtag=0&guid=0` 等公开拼接口），工程师实测定稿；**不碰 VIP / 不破解签名**；拿不到直链抛 `SourceError('VIP_OR_PAID', '该歌曲暂无法免费播放，请更换其他歌曲或音源')`。
  - 身份键：稳定 id `qqSongId = songmid`，`id = 'qq:' + songmid`。
- **KugouSource（新增 `src/main/sources/KugouSource.ts`）**：
  - 搜索端点：`https://songsearch.kugou.com/song_search_v2?keyword=&page=&pagesize=`，解析 `data.lists[]` 的 `SongName`/`SingerName`/`FileHash`。
  - 播放直链：从 `FileHash` 拼公开直链候选接口（工程师实测，不破解/不解密），失败中文降级。
  - 身份键：`kugouFileHash = FileHash`，`id = 'kugou:' + FileHash`。
- **注册**：`src/main/sources/index.ts` 追加 `register(createQQSource({ settings }))`、`register(createKugouSource({ settings }))`。
- **fail-soft**：沿用 `SourceManager.search` 的 `Promise.allSettled`——任一源失败/超时/风控静默跳过；四源全禁用时由 `GlobalSearchPage` 空态提示。
- **去重身份键**：`Song` 补可选 `qqSongId?`/`kugouFileHash?`；`songIdentityKey` 的 `platformId` 行纳入二者；无稳定 id 时按 `sourceId+title+artist+album` 归一兜底（复用 `appendUniqueSongs`）。

**难点二：抖音热歌内容池（REQ-2）**

- **问题定性**：抖音站内关键词搜索被 `_$jsvmprt` JS 签名挑战挡住（填 Cookie 无效），关键词检索不可行；本轮**不调用** `douyin.com/search/...`、不伪造签名。抖音单分享链接/视频 ID 解析（`DouyinSource.parseUrl`）保持可用、行为不变。
- **内容池构建**：新增 `src/main/services/DouyinHotPoolService.ts`，主进程按关键词数组 `['抖音热歌','抖音神曲','抖音热门歌曲']` 分别 `sourceManager.search(keyword, sourceId)` 定向 `netease-search`/`qq`/`kugou` 三平台；合并后按 `songIdentityKey` 去重、`buildCrossPlatformHotPool(songs, 30)` 截上限 **30**；进程内 `Map` 缓存 **TTL 30min**（复用 `RankingService` 思路）；命中缓存直接返回，过期/失败重新拉取、失败静默降级为空池（中文 Toast 由 UI 处理）。
- **重要隔离**：**既有 `RECOMMEND_DOUYIN_HOT` / `fetchDouyinHotPool`（UPGRADE2 的抖音站内搜索随机播放）本轮不改**，与新 `SOURCE_DOUYIN_HOT_POOL` 并存，避免破坏已交付能力。
- **两入口互补**：① 聚合搜索（REQ-1）负责"按歌名直接命中"抖音热门歌；② `DouyinSourceView.tsx` 顶部「抖音热歌」按钮拉取内容池、按歌名/歌手**本地过滤**（`toLowerCase().includes`），点击行按真实 `sourceId` 走 `api.source.resolve` 播放并 Toast 标注来源。
- **纯函数**：`buildCrossPlatformHotPool`（`shared/utils/douyinHot.ts` 新增，**不改**已有 `buildDouyinHotPool` 以免回归 `upgrade2-douyin-hot.test.ts`）按身份键去重 + 上限，不洗牌（保留本地过滤稳定性）。

**难点三：移除「网络音源」Tab（REQ-3）**

- `OnlineSourcesPage.tsx` 干净移除：`OnlineTab` 类型去掉 `'network'`、`TAB_INDEX`/`TAB_KEY` 去掉 network、`CloudQueueIcon` import 去掉、`<Tab label="网络音源" />` 标签去掉、`{tab === 'network' ? <NetworkSourceView/> : null}` 分支与 `NetworkSourceView` import 去掉。Tab 由 4 个变 3 个：`搜索结果 / B站音源 / 抖音音源`。
- **保留** `NetworkSourceView.tsx` 与 `PublicApiSource.ts` 文件（Q-5），`PublicApiSource` 仍供全局搜索使用；该视图卸载后 `global-search` 监听自动移除，无悬挂残留。
- 与 REQ-5/REQ-6 同改 `OnlineSourcesPage.tsx`，统一在 T04 完成（见任务分解的冲突规避）。

**难点四：网易云播放链路修复（REQ-4，可验证标准导向）**

接口已实测可用（`outer/url` → 302 `http://m701.music.126.net/...` → Range 206 / `audio/mpeg` / ID3 头），本需求要求按链路逐段排查、给可验证结论，**不盲目改接口**。链路：`NeteaseSearchSource.resolve` → `SourceManager.resolve` → `StreamProxyService.register` → `useAudioPlayer` 切歌 effect `audio.src = src` → `HTMLAudioElement`。五个排查点：

| # | 排查点 | 源码位置 | 修复策略（可验证） |
|---|---|---|---|
| 1 | Referer 注入 | `NeteaseSearchSource.ts:151` 返回 `{ Referer: 'https://music.163.com/' }`；`StreamProxyService.ts:131/180` `net.request({url, headers})` | 确认 `track.headers` 被 `net.request` 实际注入、CDN 对 Referer 敏感；代理日志打印实际请求头验证；保持 `ResolvedTrack.headers` 契约不变 |
| 2 | http→https 混合内容 | `NeteaseSearchSource.ts:139` 302 目标为 `http://m701...` | 远程流**强制走本地回环代理** `http://127.0.0.1:<port>`（Chromium 视为 potentially trustworthy），禁止把 http CDN 直链直接赋给 `audio.src`；渲染层只拿代理 URL。代理用 `net.request`（Node 侧）不受浏览器混合内容限制 |
| 3 | CORS / crossOrigin 时序 | `useAudioPlayer.ts:137` `applyCrossOrigin`、`:523-525` 切歌设 src、`:163` 缓存路径 | 统一封装 `setAudioSource(audio, src)`：**先** `applyCrossOrigin`（http(s) 流设 `anonymous`）→ **再** `audio.src = src` → `audio.load()`；切歌 effect 与 `tryPlayCachedAudio` 均复用，杜绝时序漂移。代理已回 `Access-Control-Allow-Origin: *`，确认实际请求带 `Origin` 时头不丢 |
| 4 | media 元素加载 / error 码 | `useAudioPlayer.ts:82` `describeAudioFailure`、`:252` `onError` | 增强 `describeAudioFailure`：明确打印 `mediaErrorCode`（2=网络中断 / 3=解码失败 / 4=源不可用）、`src` 与来源标记（netease-proxy / cache）；确认 `loadedmetadata`/`error` 事件顺序、crossOrigin 在 src 前设置 |
| 5 | 缓存兜底误触发 | `useAudioPlayer.ts:153` `tryPlayCachedAudio`、`PlaybackResolver.ts` | 确认 `resolve` 抛错不被缓存/回退路径静默吞掉；缓存命中成功 Toast「已使用本地缓存播放」，失败才弹 `describeAudioFailure` 分类提示；不误覆盖正常流 |

**可验证标准**：AC-4.1 `<audio>` 实际出声（`playing=true`、2s 内 `currentTime` 推进、`duration>0`、`error===null`）；AC-4.2 拖动进度代理收到 `Range` 且回 206；AC-4.3 失败可按 `mediaErrorCode` 分类；AC-4.4 开 EQ/custom 不静音；AC-4.5 新增/更新单测覆盖 Referer / `isNeteaseFreeAudioUrl` / 206 透传 / CORS / media error 码。

**难点五：歌名检索歌词（REQ-5）**

- `OnlineSourcesPage.tsx` 顶部「检索当前歌词」旁新增「按歌名搜歌词」按钮（**不 disable**，无当前曲也能点）。点击弹出轻量输入对话框 `LyricInputDialog`（歌名必填、歌手选填；复用 MUI `Dialog`/`TextField`）。
- 构造临时 `Song`（唯一新增逻辑）：`id = 'lyric-query:' + normalize(title)`、`title` 来自输入、`artist` 选填、其余字段空、`source='network'`、`sourceId='lyric-query'`、`addedAt=Date.now()`。
- 调 `searchLyricCandidates(tempSong)` → 复用 UPGRADE3 三态流（0 份 Toast / 1 份直接应用 / >1 份 `LyricCandidateDialog`）。`LyricCandidateDialog` 传 `songDuration=0`（`isDurationClose(0,x)` 返回 false，不显示"时长接近"徽标，安全）。**不新增检索 IPC、不改 `LyricService`**。
- 缓存按临时 `songId` 双写（`saveBoth`），与真实播放曲歌词缓存互不污染；无当前曲时 `useAudioPlayer` 对 `lyricStore.lyric` 订阅 → `pushLyricState(true)` → 因 `state.current` 为空直接 return，高亮停首行、无异常（AC-5.3）。
- Q-4「应用到当前曲」列 P2，本轮不做。

**难点六：检索灵敏性修复（REQ-6）**

- **根因**：`submit()` 同时 `submit(draft)`（version++ + dispatch `global-search`）与 `setTab('search')`；`useEffect[searchVersion]` 又 `setTab('search')`（两条切 Tab 路径）；`firstVersion = useRef(searchVersion)` 首次快照 + `lastRun` 双重去重，在「从其它 Tab 提交→挂载/卸载 GlobalSearchPage」「同一关键词二次提交」时把用户主动提交误判为 effect 自触发而吞掉，表现为"要点好几次"。
- **修复（提交即搜索，单一路径）**：
  1. `searchStore.submit` 保持唯一真值入口（keyword + version++ + event），**移除** `OnlineSourcesPage.submit` 里的直接 `setTab('search')`，只走 `useEffect[searchVersion]` 一处切 Tab（首次挂载也响应，去掉 `firstVersion` 快照）。
  2. `GlobalSearchPage.lastRun` 改为**按 version 判重**：`if (lastRun.current.version === searchVersion && trimmed) return;`——version 每次提交自增，保证同词二次提交必触发；`lastRun` 只阻止 effect 自触发的重复请求。
  3. 保留 `requestSeq`（`:62/:80/:107`）防旧结果覆盖新结果；保留渐进展示与"单曲播放不入队"语义。
  4. 补三类单测：一次提交一次搜索（请求计数 +1）、同词重复提交两次、快速连发只留最后结果。

**难点七：虚拟环绕 / 空间音效（REQ-7，文案红线）**

- **产品定性**：基于 Web Audio 的 HRTF 卷积（`ConvolverNode` + 脉冲响应）与混响（`DelayNode` + 反馈 `GainNode`）模拟空间感。**明确不宣称"真杜比全景声 / Dolby Atmos"**（专利授权浏览器无法实现）；UI/文案统一「空间音效 / 虚拟环绕」，grep 检查无杜比字样。
- **引擎改造**（`useEqualizer.ts` 的 `equalizerEngine`）：在 `source→low→mid→high` 后可选追加空间节点：`high → dryGain → destination` + `high → wetGain → convolver → destination`（混响预设用 `DelayNode` + 反馈 `GainNode`）。**IR 用代码合成短脉冲响应**（`ctx.createBuffer` 生成指数衰减噪声，2 声道，~0.6s），**不引入 wav 资源、零新增依赖**。wet/dry 增益保证关闭时 `wet=0, dry=1` 与原声一致（不静音、不破坏 EQ）。
- **设置与持久化**：`Settings` 增 `spatialAudioEnabled?: boolean`（默认 false）、`spatialAudioPreset?: 'off'|'virtual-surround'|'reverb'`（默认 `'off'`）；`defaultSettings` 补默认值，`mergeSettingsWithDefaults` 用 `isSpatialAudioPreset` 校验 + 布尔归一化（老配置零迁移）。
- **UI**：`EqualizerSettings.tsx` 音效区新增「空间音效」分组：开关 + 预设（关闭/虚拟环绕/混响），切换实时作用于 `audioController.applySpatialAudio(...)` 并持久化。迷你窗音效下拉保持 `equalizerPreset` 不变（Q-6）。
- **不破坏现有 EQ**：空间节点与 EQ 串联、`audioController.applyEqualizer` 语义不变、远程流开音效不静音（沿用代理 CORS 约定）。

**难点八：迷你窗节奏律动（REQ-8）**

- **频谱来源**：在 `equalizerEngine` 的**同一** `AudioContext` 上挂 `AnalyserNode`（`fftSize=256`），`getByteFrequencyData` 取低频前 ~8 个 bin 均值归一到 0–1。零新增依赖。
- **能量下发链路（Q-7，轻量事件）**：主窗口 `useAudioPlayer` 以 ≤30fps 采样（`audioLevel.ts` 的 `shouldEmitLevel` 节流纯函数），经新 IPC `PLAYER_AUDIO_LEVEL`（上行 invoke）→ 主进程 `miniHandlers` 广播 `MINI_AUDIO_LEVEL`（下行 event，仅 0–1 数值）→ 迷你窗 `useMiniPlayer` 订阅。**不污染** `PlayerStateSnapshot`/`shouldPushSnapshot`。
- **动画呈现**：`MiniControlBar.tsx` 装饰层（封面外圈光晕/律动条）用 `ref` 直接改 `style.transform`（`translateY`/`scale`）+ `CSS 变量`，**避免高频 React 重渲染**；`pointer-events: none` 不遮挡按钮。不改既有播放/进度/音量/EQ 交互。
- **性能与降级**：仅 `playing===true` 且有音频时采样（rAF 循环）；暂停/停止/无歌曲/`miniRhythmMotionEnabled=false`/`MINI_CLOSED` 时停 rAF 并能量归零、动画静止；`prefers-reduced-motion`（`matchMedia('(prefers-reduced-motion: reduce)')`）开启时禁用；无 Web Audio / AnalyserNode 不可用 / 跨域流 taint（`getByteFrequencyData` 抛错或全 0）静默降级为静止。
- **开关**：`miniRhythmMotionEnabled`（默认 true）放 `EqualizerSettings.tsx`（Q-6/Q-8），即时生效 + 持久化。
- **依赖提示**：tainted 媒体（crossOrigin 未正确设置）会使 Web Audio 输出静音、Analyser 读全 0，故 **REQ-4 的 crossOrigin 时序修复是 REQ-8 的前提**，两难点同在 T03 落地。

#### 1.3 架构模式与数据流

- 主进程：服务层（`SourceManager` + 新增 `DouyinHotPoolService` + `StreamProxyService` + `LyricService`）+ handler 层（`sourceHandlers`/`miniHandlers` 扩展）。
- 渲染进程：hooks（`useAudioPlayer`/`useEqualizer`/`useMiniPlayer`/`useLyrics`）+ store（`searchStore`/`lyricStore`/`settingsStore`）+ 组件（`OnlineSourcesPage`/`GlobalSearchPage`/`DouyinSourceView`/`MiniControlBar`/`EqualizerSettings`）+ api 封装。
- 四条数据流：① 聚合搜索 **渲染层逐源并发 → SourceManager → 渐进分组展示 → resolve 播放**；② 热歌池 **主进程关键词定向三平台 → 去重/TTL 缓存 → UI 本地过滤**；③ 歌词 **构造临时 Song → 复用候选流 → 三态弹窗 → 写 store**；④ 律动 **`AnalyserNode` → 节流 → IPC 上行/下行 → 迷你窗 DOM 动画**。

---

### 2. 文件清单（相对路径 + 新增/修改 + 职责）

#### 2.1 新增文件

| 路径 | 职责 | 覆盖需求 |
|---|---|---|
| `src/main/sources/QQSource.ts` | QQ 音乐 `MusicSource` 实现：候选搜索端点逐个尝试 + `data.songlist[]` 映射（兼容 `data` 子结构）+ 从 `songmid` 拼公开直链 + `SourceError('VIP_OR_PAID')` 降级；导出 `mapQqSong`（纯函数）、`QQ_SEARCH_ENDPOINTS`、`QQ_PLAY_URL_BUILDERS` | REQ-1 |
| `src/main/sources/KugouSource.ts` | 酷狗 `MusicSource` 实现：`song_search_v2` 解析 `data.lists[]`（`SongName`/`SingerName`/`FileHash`）+ 从 `FileHash` 拼公开直链 + 中文降级；导出 `mapKugouSong`（纯函数） | REQ-1 |
| `src/main/services/DouyinHotPoolService.ts` | 抖音热歌池：关键词定向 `netease-search`/`qq`/`kugou` 三平台 → 合并去重 → 上限 30 → 进程内 TTL 30min 缓存 → 失败静默降级；`getHotPool(force?)` | REQ-2 |
| `src/shared/utils/spatialAudio.ts` | 空间音效纯函数唯一源：`SpatialAudioPreset` 类型、`SPATIAL_AUDIO_PRESETS`（wet/dry/IR 参数）、`SPATIAL_AUDIO_LABELS`、`isSpatialAudioPreset`、`normalizeSpatialAudioPreset`、`createImpulseResponse(ctx, preset)`（合成短 IR） | REQ-7 |
| `src/shared/utils/audioLevel.ts` | 律动能量纯函数：`MINI_AUDIO_LEVEL_FPS=30`、`normalizeAudioLevel(bins)`（低频均值归一 0–1）、`shouldEmitLevel(now, lastEmit, fps)`（节流）、`clampLevel` | REQ-8 |
| `src/renderer/src/components/sources/LyricInputDialog.tsx`（或 `.../lyric/LyricInputDialog.tsx`） | MUI Dialog：歌名必填/歌手选填输入，确认回调 `onSubmit(title, artist)`；loading 防重复提交 | REQ-5 |
| `src/renderer/src/__tests__/upgrade4-shared-contracts.test.ts` | 身份键纳入 qq/kugou、徽标映射、设置默认值/校验、IR 生成、能量归一/节流纯函数单测 | REQ-1/7/8 |
| `src/renderer/src/__tests__/upgrade4-sources-hotpool.test.ts` | QQ/酷狗映射、四平台 fail-soft、去重、热歌池上限/去重/TTL 缓存单测 | REQ-1/REQ-2 |
| `src/renderer/src/__tests__/upgrade4-playback-audio.test.ts` | 206 透传/Referer 注入/CORS 头/media error 码、`setAudioSource` 时序、空间音效节点 wet/dry、能量节流推送单测 | REQ-4/7/8 |
| `src/renderer/src/__tests__/upgrade4-search-lyric.test.ts` | 三 Tab 断言、一次提交一次搜索/同词重复/竞态只留最后结果、按歌名搜歌词三态单测 | REQ-3/5/6 |
| `src/renderer/src/__tests__/qa-upgrade4-regression.test.ts` | 跨需求回归：481 基线 + 新用例、律动降级、文案无杜比宣称、品牌 lismumidia | 全量 |

#### 2.2 修改文件

| 路径 | 改动要点 | 覆盖需求 |
|---|---|---|
| `src/shared/types/models.ts` | `Song` 增 `qqSongId?`/`kugouFileHash?`；`Settings` 增 `spatialAudioEnabled?`/`spatialAudioPreset?`/`miniRhythmMotionEnabled` | REQ-1/7/8 |
| `src/shared/types/ipc.ts` | `IPC` 增 `SOURCE_DOUYIN_HOT_POOL`（invoke→Song[]）、`PLAYER_AUDIO_LEVEL`（主窗口上行）、`MINI_AUDIO_LEVEL`（主进程→迷你窗事件）；`ElectronAPI.source.hotPool`、`mini.pushAudioLevel`、`on.miniAudioLevel` | REQ-2/REQ-8 |
| `src/preload/index.ts` | 暴露 `source.hotPool` invoke、`mini.pushAudioLevel` invoke、`on.miniAudioLevel` subscribe（白名单） | REQ-2/REQ-8 |
| `src/renderer/src/api/index.ts` | `api.source.hotPool`（unwrap，桥不可用回 `[]`）、`api.mini.pushAudioLevel`（静默降级）、`api.on.miniAudioLevel`（桥不可用返回 noop 取消函数） | REQ-2/REQ-8 |
| `src/shared/utils/libraryIdentity.ts` | `songIdentityKey` 的 `platformId` 行纳入 `qqSongId`/`kugouFileHash` | REQ-1 |
| `src/shared/utils/searchUtils.ts` | `SOURCE_BADGE_LABELS` 补 `qq:'QQ音乐'`、`kugou:'酷狗音乐'` | REQ-1 |
| `src/shared/utils/settings.ts` | `mergeSettingsWithDefaults` 增 `spatialAudioPreset` 合法性校验、`spatialAudioEnabled`/`miniRhythmMotionEnabled` 布尔归一化 | REQ-7/REQ-8 |
| `src/renderer/src/utils/defaultSettings.ts` | `enabledSources` 补 `qq:true`/`kugou:true`；默认 `spatialAudioEnabled:false`/`spatialAudioPreset:'off'`/`miniRhythmMotionEnabled:true` | REQ-1/7/8 |
| `src/shared/utils/douyinHot.ts` | 新增 `buildCrossPlatformHotPool(songs, limit=30)` 纯函数（身份键去重 + 上限，不洗牌）；**不改**既有 `buildDouyinHotPool` | REQ-2 |
| `src/main/sources/index.ts` | `registerBuiltInSources` 追加 `createQQSource({settings})`、`createKugouSource({settings})` | REQ-1 |
| `src/main/ipc/sourceHandlers.ts` | 增 `SOURCE_DOUYIN_HOT_POOL` handler → `DouyinHotPoolService.getHotPool()` | REQ-2 |
| `src/main/sources/NeteaseSearchSource.ts` | resolve 头/协议排查：`Referer` 注入确认、`isNeteaseFreeAudioUrl` 复用、302 目标校验；必要时协议归一化注释与日志 | REQ-4 |
| `src/main/services/StreamProxyService.ts` | Referer 注入日志、206 透传确认、CORS 头确认、`fail()` 错误码与 `X-Stream-Proxy-Error` 可诊断性增强 | REQ-4 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | 新增 `setAudioSource(audio, src)` 统一时序（crossOrigin→src→load）；`describeAudioFailure` 增强 media error 码/src 来源；`applySpatialAudio` 透传；rAF 采样低频能量 → `api.mini.pushAudioLevel`（30fps 节流、playing/开关/MINI_CLOSED/reduced-motion 门控） | REQ-4/7/8 |
| `src/renderer/src/hooks/useEqualizer.ts` | `equalizerEngine.runtime` 扩空间节点（convolver/delay/wet/dry/analyser）；`applySpatialAudio(preset, enabled)` 接线；`attach` 时挂 `AnalyserNode`、`destroy` 时断开 | REQ-7/REQ-8 |
| `src/renderer/src/pages/OnlineSourcesPage.tsx` | 移除「网络音源」Tab（类型/索引/映射/import/标签/渲染分支）；新增「按歌名搜歌词」按钮 + `LyricInputDialog` 流程；`submit` 单一化（去掉直接 setTab、去掉 firstVersion 快照） | REQ-3/5/6 |
| `src/renderer/src/pages/GlobalSearchPage.tsx` | `lastRun` 改为按 `version` 判重；保留 `requestSeq` 与渐进展示；空态文案补「四平台默认启用」 | REQ-6/REQ-1 |
| `src/renderer/src/store/searchStore.ts` | `version` 语义注释明确（每次提交自增，同词重复也触发）；`submit` 作为唯一提交入口 | REQ-6 |
| `src/renderer/src/hooks/useLyrics.ts` | 新增 `buildLyricQuerySong(title, artist)` 构造临时 Song（复用 `searchLyricCandidates` 三态，不改核心） | REQ-5 |
| `src/renderer/src/components/sources/DouyinSourceView.tsx` | 顶部新增「抖音热歌」按钮：拉 `api.source.hotPool()` + 按歌名/歌手本地过滤 + 点击按真实 `sourceId` resolve 播放并 Toast 标注来源 | REQ-2 |
| `src/renderer/src/components/mini/MiniControlBar.tsx` | 新增律动装饰层（ref 驱动 `transform` + CSS 变量、`pointer-events:none`）；订阅能量值、暂停/静止/reduced-motion 降级 | REQ-8 |
| `src/renderer/src/hooks/useMiniPlayer.ts` | 订阅 `api.on.miniAudioLevel`，用 ref 存 level（不触发 React 重渲染），暴露给 `MiniControlBar` | REQ-8 |
| `src/main/ipc/miniHandlers.ts` | 增 `PLAYER_AUDIO_LEVEL` handler（收能量并广播 `MINI_AUDIO_LEVEL`）；`MINI_CLOSED` 时通知主窗口停采样 | REQ-8 |
| `src/renderer/src/components/settings/EqualizerSettings.tsx` | 新增「空间音效」分组（开关 + 关闭/虚拟环绕/混响预设）+「迷你窗律动」开关（默认开）；实时预览 + 持久化 | REQ-7/REQ-8 |
| `src/renderer/src/__tests__/upgrade-equalizer.test.ts` | **既有测试需更新断言**：预设表由 7 键扩展到含空间音效预设校验（若断言键数则同步） | REQ-7 回归 |
| `src/renderer/src/__tests__/upgrade-identity.test.ts` | **既有测试需更新断言**：身份键纳入 qq/kugou 字段（若断言平台 id 列表则同步） | REQ-1 回归 |

> 文件集合冲突规避：每个文件只归属一个任务（见第 7 节）。关键切分——共享契约/类型/IPC/preload/api/纯函数/设置默认值仅 **T01**；QQ/酷狗源/热歌池仅 **T02**；播放链路/音频引擎（`useAudioPlayer`/`useEqualizer`/`StreamProxyService`/`NeteaseSearchSource`）仅 **T03**；搜索页/歌词 UI（`OnlineSourcesPage`/`GlobalSearchPage`/`searchStore`/`useLyrics`/`DouyinSourceView`）仅 **T04**；迷你窗/设置 UI（`MiniControlBar`/`useMiniPlayer`/`miniHandlers`/`EqualizerSettings`）仅 **T05**。

---

### 3. 数据结构与接口

#### 3.1 类图（Mermaid classDiagram）

```mermaid
classDiagram
    class Song {
        +id: string
        +title: string
        +artist: string
        +source: SongSourceType
        +sourceId?: string
        +neteaseSearchId?: string
        +bvid?: string
        +douyinId?: string
        +qqSongId?: string
        +kugouFileHash?: string
    }
    class Settings {
        +enabledSources: Record~string, boolean~
        +equalizerPreset: EqualizerPreset
        +spatialAudioEnabled?: boolean
        +spatialAudioPreset?: SpatialAudioPreset
        +miniRhythmMotionEnabled: boolean
    }
    class MusicSource {
        <<interface>>
        +id: string
        +search(keyword, options?): Promise~Song[]~
        +resolve(song): Promise~ResolvedTrack~
        +parseUrl?(input): Promise~Song|null~
    }
    class QQSource {
        +QQ_SEARCH_ENDPOINTS: string[]
        +mapQqSong(item): Song|null
        +search(keyword): Promise~Song[]~
        +resolve(song): Promise~ResolvedTrack~
    }
    class KugouSource {
        +mapKugouSong(item): Song|null
        +search(keyword): Promise~Song[]~
        +resolve(song): Promise~ResolvedTrack~
    }
    class SourceManager {
        +register(source): void
        +search(keyword, sourceId?): Promise~Song[]~
        +resolve(song): Promise~string~
    }
    class DouyinHotPoolService {
        -cache: Map~string, CachedPool~
        +HOT_POOL_LIMIT: number
        +HOT_POOL_TTL_MS: number
        +getHotPool(force?): Promise~Song[]~
        -collect(keywords, sourceIds): Promise~Song[]~
    }
    class StreamProxyService {
        +register(track, song?): string
        -handleRequest(req, res): Promise~void~
        -fail(code, message, status): void
    }
    class LyricService {
        +searchOnlineCandidates(song): Promise~LyricCandidate[]
        +selectCandidate(song, id): Promise~Lyric~
        -saveBoth(song, lyric): void
    }
    class IPC {
        <<module>>
        +SOURCE_DOUYIN_HOT_POOL: string
        +PLAYER_AUDIO_LEVEL: string
        +MINI_AUDIO_LEVEL: string
        +wrapIpc(fn): IpcResult
    }
    class ElectronAPI {
        +source.hotPool(): Promise~IpcResult~Song[]~~
        +mini.pushAudioLevel(level): Promise~IpcResult~void~~
        +on.miniAudioLevel(listener): Function
    }
    class equalizerEngine {
        +runtime: EqualizerRuntime
        +attach(audio): void
        +applyPreset(preset, customGains?): void
        +applySpatialAudio(preset, enabled): void
        +destroy(): void
    }
    class audioLevelUtil {
        <<module>>
        +MINI_AUDIO_LEVEL_FPS: number
        +normalizeAudioLevel(bins): number
        +shouldEmitLevel(now, lastEmit, fps): boolean
    }
    class spatialAudioUtil {
        <<module>>
        +SPATIAL_AUDIO_PRESETS: Record
        +isSpatialAudioPreset(v): boolean
        +createImpulseResponse(ctx, preset): AudioBuffer
    }
    class useAudioPlayer {
        <<module>>
        +audioController: AudioController
        -setAudioSource(audio, src): void
        -describeAudioFailure(audio, error): string
        -sampleAndPushLevel(): void
    }
    class useMiniPlayer {
        <<module>>
        +state: PlayerStateSnapshot
        +audioLevelRef: number
    }
    class MiniControlBar {
        +state: PlayerStateSnapshot
        +audioLevelRef: number
        -animateDecor(): void
    }
    class OnlineSourcesPage {
        +submit(): void
        +searchByTitle(): Promise
    }
    class GlobalSearchPage {
        -lastRun: Ref~{keyword, version}~
        -requestSeq: Ref~number~
        +runSearch(value): Promise~void~
    }
    class useLyrics {
        <<module>>
        +buildLyricQuerySong(title, artist): Song
        +searchLyricCandidates(song): Promise~Result~
    }
    class LyricCandidateDialog {
        +candidates: LyricCandidate[]
        +songDuration: number
        +onSelect(candidate): void
    }

    MusicSource <|.. QQSource
    MusicSource <|.. KugouSource
    QQSource ..> SourceManager : registered via index
    KugouSource ..> SourceManager : registered via index
    SourceManager ..> QQSource : search/resolve
    SourceManager ..> KugouSource : search/resolve
    DouyinHotPoolService ..> SourceManager : search(keyword, sourceId)
    DouyinHotPoolService ..> Song : dedupe by identity
    ElectronAPI ..> IPC : exposes channels
    IPC ..> DouyinHotPoolService : SOURCE_DOUYIN_HOT_POOL handler
    StreamProxyService ..> Song : cache key
    LyricService ..> LyricCandidateDialog : candidates via IPC
    useLyrics ..> LyricService : via searchCandidates IPC
    useLyrics ..> LyricCandidateDialog : opens on >1
    OnlineSourcesPage --> GlobalSearchPage : tab=search
    OnlineSourcesPage --> useLyrics : searchByTitle
    GlobalSearchPage ..> SourceManager : api.source.search
    Settings --> SpatialAudioPreset : field
    Settings --> Song : enabledSources controls sources
    equalizerEngine ..> spatialAudioUtil : createImpulseResponse
    useAudioPlayer --> equalizerEngine : attach/applySpatialAudio
    useAudioPlayer ..> audioLevelUtil : normalize/throttle
    useAudioPlayer ..> IPC : PLAYER_AUDIO_LEVEL
    IPC ..> ElectronAPI : MINI_AUDIO_LEVEL event
    useMiniPlayer ..> ElectronAPI : on.miniAudioLevel
    MiniControlBar --> useMiniPlayer : audioLevelRef
```

> 独立 Mermaid 源文件：`docs/class-diagram-upgrade4.mermaid`。

#### 3.2 关键接口签名（TypeScript）

```ts
// ---- shared/types/models.ts ----
export interface Song {
  // ...既有字段
  qqSongId?: string;        // QQ 稳定 id（songmid）
  kugouFileHash?: string;   // 酷狗稳定 id（FileHash）
}
export type SpatialAudioPreset = 'off' | 'virtual-surround' | 'reverb';
export interface Settings {
  // ...既有字段
  spatialAudioEnabled?: boolean;              // 默认 false（老配置零迁移）
  spatialAudioPreset?: SpatialAudioPreset;    // 默认 'off'
  miniRhythmMotionEnabled: boolean;            // 默认 true
}

// ---- shared/types/ipc.ts ----
export const IPC = {
  // ...既有
  SOURCE_DOUYIN_HOT_POOL: 'source:douyin-hot-pool',  // invoke() → Song[]
  PLAYER_AUDIO_LEVEL: 'player:audio-level',          // 主窗口→主进程 (number 0..1)
  MINI_AUDIO_LEVEL: 'mini:audio-level',              // 主进程→迷你窗事件 (number 0..1)
} as const;
export interface ElectronAPI {
  source: { /* ...既有 */ hotPool: () => Promise<IpcResult<Song[]>> };
  mini: { /* ...既有 */ pushAudioLevel: (level: number) => Promise<IpcResult<void>> };
  on: { /* ...既有 */
    miniAudioLevel: (listener: (level: number) => void) => () => void;
  };
}

// ---- main/sources/QQSource.ts / KugouSource.ts（纯映射函数）----
export function mapQqSong(item: QqSongPayload, addedAt?: number): Song | null;
export function mapKugouSong(item: KugouSongPayload, addedAt?: number): Song | null;
export const QQ_SEARCH_ENDPOINTS: readonly string[];
export function createQQSource(deps: { settings: SettingsService }): MusicSource;
export function createKugouSource(deps: { settings: SettingsService }): MusicSource;

// ---- main/services/DouyinHotPoolService.ts ----
export const DOUYIN_HOT_POOL_SOURCE_IDS = ['netease-search', 'qq', 'kugou'] as const;
export const DOUYIN_HOT_POOL_KEYWORDS = ['抖音热歌', '抖音神曲', '抖音热门歌曲'] as const;
export class DouyinHotPoolService {
  constructor(private readonly sources: SourceManager, private readonly now = Date.now) {}
  async getHotPool(force?: boolean): Promise<Song[]>;  // 命中 TTL 缓存直接返回，失败静默 []
}

// ---- shared/utils/douyinHot.ts（新增，不改旧函数）----
export function buildCrossPlatformHotPool(songs: readonly Song[], limit = 30): Song[];

// ---- shared/utils/libraryIdentity.ts ----
// songIdentityKey: platformId 行纳入 qqSongId / kugouFileHash（其余规则不变）

// ---- shared/utils/spatialAudio.ts（新增，纯函数）----
export function isSpatialAudioPreset(v: unknown): v is SpatialAudioPreset;
export function normalizeSpatialAudioPreset(v: unknown): SpatialAudioPreset;
export function createImpulseResponse(ctx: BaseAudioContext, preset: SpatialAudioPreset): AudioBuffer | null;
export const SPATIAL_AUDIO_LABELS: Record<SpatialAudioPreset, string>;  // off:'关闭'/virtual-surround:'虚拟环绕'/reverb:'混响'

// ---- shared/utils/audioLevel.ts（新增，纯函数）----
export const MINI_AUDIO_LEVEL_FPS = 30;
export function normalizeAudioLevel(bins: Uint8Array, lowBinCount = 8): number;  // 0..1
export function shouldEmitLevel(now: number, lastEmit: number, fps?: number): boolean;
export function clampLevel(v: number): number;

// ---- renderer/hooks/useEqualizer.ts ----
interface EqualizerRuntime {
  // ...既有
  convolver: ConvolverNode | null;
  delay: DelayNode | null;
  feedback: GainNode | null;
  wetGain: GainNode | null;
  dryGain: GainNode | null;
  analyser: AnalyserNode | null;
}
equalizerEngine.applySpatialAudio(preset: SpatialAudioPreset, enabled: boolean): void;

// ---- renderer/hooks/useAudioPlayer.ts ----
audioController.applySpatialAudio(preset: SpatialAudioPreset, enabled: boolean): void;
// 私有：setAudioSource(audio, src) / sampleAndPushLevel()（rAF + 30fps 节流）

// ---- renderer/hooks/useLyrics.ts ----
export function buildLyricQuerySong(title: string, artist?: string): Song;  // id = 'lyric-query:' + normalize(title)
```

---

### 4. 程序调用流程（时序图）

> 独立 Mermaid 源文件：`docs/sequence-diagram-upgrade4.mermaid`。以下为合并视图（3 条主链路）。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant OS as OnlineSourcesPage
    participant GS as GlobalSearchPage
    participant API as api/index.ts<br/>(unwrap)
    participant SM as 主进程<br/>SourceManager
    participant QQ as QQSource
    participant KG as KugouSource
    participant NE as NeteaseSearchSource
    participant AP as useAudioPlayer<br/>(audioController)

    Note over U,AP: 场景 A — 在线音乐搜歌名 → 四平台并发 → 渐进展示 → 点击 resolve → 播放（REQ-1/REQ-2/REQ-6）
    U->>OS: 输入「难却」，按一次回车
    OS->>OS: submit(draft) → searchStore.submit<br/>keyword + version++ + dispatch global-search
    OS->>OS: useEffect[searchVersion] 单一路径 setTab('search')
    GS->>GS: effect[keyword,version]：lastRun.version != version<br/>→ runSearch(trimmed)，seq++
    GS->>API: 已启用四源逐个 api.source.search(kw, sourceId)
    API->>SM: search(kw,'netease-search'/'qq'/'kugou'/'bilibili')
    par 四源并发 fail-soft
        SM->>NE: search → Song[]（中文）
        SM->>QQ: search → data.songlist[] → Song[]（qqSongId）
        SM->>KG: search → data.lists[] → Song[]（kugouFileHash）
        SM->>SM: bilibili 风控 → 静默跳过
    end
    SM-->>GS: 各源结果（seq 一致才追加）
    GS->>GS: appendUniqueSongs 按身份键去重 + groupSongsBySource 分组<br/>来源徽标 QQ音乐/酷狗音乐
    U->>GS: 点击某行「播放」
    GS->>API: api.source.resolve(song)
    API->>SM: resolve → source.resolve → StreamProxy.register
    SM-->>GS: http://127.0.0.1:<port>/stream/<id>
    GS->>AP: playSolo({...song, remoteUrl})
    AP->>AP: setAudioSource(crossOrigin→src→load) → play()

    Note over U,AP: 场景 A2 — 抖音热歌池入口（REQ-2）
    U->>OS: 切到「抖音音源」Tab → 点「抖音热歌」
    OS->>API: api.source.hotPool()
    API->>SM: SOURCE_DOUYIN_HOT_POOL
    SM->>SM: DouyinHotPoolService.getHotPool()<br/>命中 TTL 缓存? 直接返回 : 三平台关键词定向 search
    SM-->>OS: Song[]（≤30、按身份键去重）
    OS->>OS: 按歌名/歌手本地过滤
    U->>OS: 点击某行 → api.source.resolve(song) 按其真实 sourceId 播放

    Note over U,AP: 场景 B — 点歌名搜歌词 → 多候选 → 选中展示（REQ-5）
    U->>OS: 点「按歌名搜歌词」→ 输入歌名/歌手 → 确认
    OS->>OS: buildLyricQuerySong(title, artist)<br/>id='lyric-query:<归一化>'
    OS->>API: api.lyric.searchCandidates(tempSong)
    API->>SM: LYRIC_SEARCH_CANDIDATES
    SM->>SM: LyricService.searchOnlineCandidates<br/>网易云 limit=10 + LRCLIB → merge 上限8 + rank
    SM-->>OS: LyricCandidate[]
    OS->>OS: decideCandidateAction(count)
    alt 0 份
        OS-->>U: Toast「未检索到歌词」
    else 1 份
        OS->>API: api.lyric.select(tempSong, id)
        OS->>OS: setLyric → 歌词区显示（高亮停首行）
    else >1 份
        OS->>OS: 打开 LyricCandidateDialog（songDuration=0）
        U->>OS: 选中候选 → api.lyric.select → setLyric
    end

    Note over U,AP: 场景 C — playing → AnalyserNode → MINI_AUDIO_LEVEL → 迷你窗律动（REQ-8）
    AP->>AP: rAF 采样（playing && 开关开 && 未 reduced-motion && 迷你窗开）
    AP->>AP: analyser.getByteFrequencyData → normalizeAudioLevel(bins) → 0..1<br/>shouldEmitLevel(now, lastEmit, 30) 节流
    AP->>API: api.mini.pushAudioLevel(level)
    API->>SM: PLAYER_AUDIO_LEVEL
    SM->>SM: miniHandlers 广播 MINI_AUDIO_LEVEL（迷你窗存在才发）
    SM-->>OS: (event) MINI_AUDIO_LEVEL → useMiniPlayer 订阅 → audioLevelRef.current=level
    OS->>OS: MiniControlBar rAF 读 ref → 改装饰层 style.transform<br/>暂停/停止/无歌曲 → 能量 0、动画静止
```

---

### 5. 待明确事项与默认决策（不阻塞实现）

| # | 歧义点 | 默认决策 |
|---|---|---|
| 1 | QQ/酷狗播放直链的具体公开端点未最终实测 | 设计成候选端点数组逐个尝试，**工程师实测选可用公开端点**；拿不到直链即 `SourceError('VIP_OR_PAID')` 中文降级，不破解签名/不碰 VIP |
| 2 | QQ 搜索响应 `songlist[]` 结构（直接字段 vs `data` 子对象） | `mapQqSong` **兼容两种**（参照 `RankingService.ts:39` 的 `QqPayload`），实测后保留兼容分支 |
| 3 | 既有 `RECOMMEND_DOUYIN_HOT`（抖音站内搜索随机播放）是否要改 | **不改**：UPGRADE2 已交付，PRD 明确既有能力不受影响；新 `SOURCE_DOUYIN_HOT_POOL` 并存 |
| 4 | 空间音效 IR 是否引入 wav 资源 | **不引入**：用 `ctx.createBuffer` 合成指数衰减噪声短 IR（~0.6s 双声道），零新增依赖、零资源文件 |
| 5 | 律动能量下行是否复用 `PlayerStateSnapshot.audioLevel?` | **不复用**：新增独立 `MINI_AUDIO_LEVEL` 事件（仅数值），不干扰 `shouldPushSnapshot` 节流；上行另用 `PLAYER_AUDIO_LEVEL` |
| 6 | 按歌名搜歌词「应用到当前播放曲」 | **P2 不做**（Q-4），本轮仅写临时 songId 歌词区；有当前曲时也不显示二次确认按钮 |
| 7 | 抖音热歌池关键词数量与提前终止 | 3 个关键词（`抖音热歌`/`抖音神曲`/`抖音热门歌曲`），池子 ≥60 首时提前 break 降风控；失败静默降级 |
| 8 | 律动动画是否作用于桌面歌词窗 | **仅迷你窗**：桌面歌词窗不在本轮范围，`LyricWindow` 不动 |
| 9 | `miniRhythmMotionEnabled` 用户关闭后采样是否仍运行 | **不运行**：关闭即刻停 rAF 并能量归零（省资源），重开恢复；开关即时生效 + 持久化 |
| 10 | 空间音效与 EQ 同时开启是否会累加导致失真 | wet/dry 默认保守（wet 0.35 / dry 0.85），关闭时 wet=0/dry=1 与原声一致；强度滑条属 P2，本轮不做 |

---

## Part B — 任务分解

### 6. 依赖包清单

**无新增依赖。** 说明与替代方案：

- 四平台聚合/映射/去重：纯 TypeScript + 复用 `httpJson`/`songIdentityKey`/`Promise.allSettled`，零新增。
- 抖音热歌池：复用 `SourceManager.search` + 内存 `Map` TTL（照搬 `RankingService`），零新增。
- 空间音效 HRTF/混响：复用 Web Audio `ConvolverNode`/`DelayNode`/`GainNode`，IR 代码合成（`createBuffer`），零新增。
- 律动频谱：复用 Web Audio `AnalyserNode` + rAF + CSS `transform`，零新增。
- IPC/UI/持久化：复用既有 `IPC` 表/preload 白名单/MUI `Dialog`/`Switch`/`Slider`/electron-store，零新增。

> 依赖包清单与 `package.json` 完全一致（`react`/`react-dom`/`@mui/material`/`@mui/icons-material`/`zustand`/`electron-store`/`better-sqlite3`/`react-window`/`music-metadata`/`fast-glob`/`electron-log` 等）。

### 7. 任务列表（5 项，按依赖顺序；T02/T03/T04 仅依赖 T01 可并行）

> 规则约束：≤5 任务、每任务 ≥3 文件、T01 为基础设施（共享契约/IPC/纯函数/设置默认一次性落地）。**文件集合互不重叠**（见 2.2 冲突规避说明）。

#### T01 — 基础设施与共享契约（P0，依赖：无）

- **对应需求**：REQ-1/REQ-2/REQ-7/REQ-8 的公共底座。
- **源文件**：`src/shared/types/models.ts`、`src/shared/types/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/api/index.ts`、`src/shared/utils/libraryIdentity.ts`、`src/shared/utils/searchUtils.ts`、`src/shared/utils/settings.ts`、`src/shared/utils/douyinHot.ts`、`src/shared/utils/spatialAudio.ts`（新）、`src/shared/utils/audioLevel.ts`（新）、`src/renderer/src/utils/defaultSettings.ts`、`src/renderer/src/__tests__/upgrade4-shared-contracts.test.ts`（新）。
- **要点**：一次性定义全部新类型/通道/纯函数/预设表——`Song` 补 qq/kugou 身份字段并纳入 `songIdentityKey`；徽标补 QQ/酷狗；`IPC` 增 3 通道 + `ElectronAPI` 暴露 + preload 白名单 + api 层 `unwrap`/静默降级；设置新字段默认值与校验（`isSpatialAudioPreset`/归一化）；`buildCrossPlatformHotPool`/`createImpulseResponse`/能量归一与节流纯函数。
- **验收点**：`npm run typecheck` 通过；身份键纳入 qq/kugou、徽标映射、设置默认值/越界回退、IR 生成（非 null、双声道）、`shouldEmitLevel` 30fps 节流、`normalizeAudioLevel` 0–1 单测通过；桥不可用时 `api.*` 静默降级不抛错。

#### T02 — 四平台聚合 + 抖音热歌池（REQ-1/REQ-2）（P0，依赖：T01）

- **对应需求**：REQ-1（P0）、REQ-2（P0）。
- **源文件**：`src/main/sources/QQSource.ts`（新）、`src/main/sources/KugouSource.ts`（新）、`src/main/services/DouyinHotPoolService.ts`（新）、`src/main/sources/index.ts`、`src/main/ipc/sourceHandlers.ts`、`src/renderer/src/__tests__/upgrade4-sources-hotpool.test.ts`（新）。
- **要点**：QQ/酷狗源实现（候选端点逐个尝试 + 映射兼容 + 公开直链拼装 + `VIP_OR_PAID` 中文降级）；`sources/index.ts` 注册；热歌池服务（关键词定向三平台 → 去重 → 上限 30 → TTL 30min → 失败静默）；`SOURCE_DOUYIN_HOT_POOL` handler；**不改** `RECOMMEND_DOUYIN_HOT`。
- **验收点**：AC-1.1~1.6、AC-2.1~2.5；零配置搜「难却」≥3 平台中文结果且徽标正确；QQ 用实测端点（非 `client_search_cp`）；任一源失败不阻塞其余；四源全禁用空态；去重身份键生效；老配置默认启用；热歌池 ≤30/去重/TTL 命中不重复拉取；`DouyinSource.parseUrl` 单测回归。

#### T03 — 播放链路修复 + 空间音效/采样引擎（REQ-4/REQ-7 引擎/REQ-8 采样）（P0，依赖：T01）

- **对应需求**：REQ-4（P0）、REQ-7（P1 引擎）、REQ-8（P1 采样）。
- **源文件**：`src/main/sources/NeteaseSearchSource.ts`、`src/main/services/StreamProxyService.ts`、`src/renderer/src/hooks/useAudioPlayer.ts`、`src/renderer/src/hooks/useEqualizer.ts`、`src/renderer/src/__tests__/upgrade4-playback-audio.test.ts`（新）。
- **要点**：五排查点逐段修复（`setAudioSource` 时序、强制走代理、Referer 注入日志、206/CORS 确认、`describeAudioFailure` error 码增强、缓存兜底不误触发）；`equalizerEngine` 追加 Convolver/Delay/wet/dry 节点 + `applySpatialAudio`；挂 `AnalyserNode`；`useAudioPlayer` rAF 低频采样 → 30fps 节流 → `api.mini.pushAudioLevel`（playing/开关/MINI_CLOSED/reduced-motion 门控）。
- **验收点**：AC-4.1~4.5、AC-7.3/7.5（引擎部分）、AC-8.2/8.4（采样部分）；网易云真实出声可拖动（206）、失败可按 error 码分类、开 EQ 不静音；空间音效 off 与原声一致、与 EQ 叠加不破坏；采样 ≤30fps、暂停/关闭无残留定时器。

#### T04 — 搜索页 UI + 灵敏性 + 按歌名搜歌词 + 移除网络音源 Tab（REQ-3/REQ-5/REQ-6）（P0，依赖：T01）

- **对应需求**：REQ-3（P0）、REQ-5（P0）、REQ-6（P0）、REQ-2 抖音 Tab 入口。
- **源文件**：`src/renderer/src/pages/OnlineSourcesPage.tsx`、`src/renderer/src/pages/GlobalSearchPage.tsx`、`src/renderer/src/store/searchStore.ts`、`src/renderer/src/hooks/useLyrics.ts`、`src/renderer/src/components/sources/LyricInputDialog.tsx`（新）、`src/renderer/src/components/sources/DouyinSourceView.tsx`、`src/renderer/src/__tests__/upgrade4-search-lyric.test.ts`（新）。
- **要点**：干净移除「网络音源」Tab（保留文件）；新增「按歌名搜歌词」按钮 + 输入对话框 + 临时 Song 三态流；`submit` 单一化 + `lastRun` 按 version 判重 + 保留 `requestSeq`；抖音热歌入口（本地过滤 + 按真实来源 resolve）；空态文案更新。
- **验收点**：AC-3.1~3.4、AC-5.1~5.5、AC-6.1~6.4、AC-2.2；三 Tab 断言、无悬挂引用；无当前曲也能按歌名搜歌词、三态正确、缓存互不污染；一次回车/点击即出结果、同词重复提交触发两次、竞态只留最后结果；`npm run typecheck` 通过。

#### T05 — 迷你窗律动 UI + 设置页 + 全量集成回归（REQ-7 UI/REQ-8 UI/交付）（P1，依赖：T03、T04）

- **对应需求**：REQ-7（P1 UI）、REQ-8（P1 UI）、全量回归 + 可选 P2。
- **源文件**：`src/renderer/src/components/mini/MiniControlBar.tsx`、`src/renderer/src/hooks/useMiniPlayer.ts`、`src/main/ipc/miniHandlers.ts`、`src/renderer/src/components/settings/EqualizerSettings.tsx`、`src/renderer/src/__tests__/qa-upgrade4-regression.test.ts`（新）、既有 `upgrade-equalizer.test.ts`/`upgrade-identity.test.ts`（断言更新）。
- **要点**：`MiniControlBar` 装饰层 ref 驱动 transform（pointer-events:none）；`useMiniPlayer` 订阅能量 ref；miniHandlers `PLAYER_AUDIO_LEVEL`→`MINI_AUDIO_LEVEL` 广播 + MINI_CLOSED 联动；`EqualizerSettings` 空间音效分组 + 迷你窗律动开关；全量 `npm test`（481 基线 + 新增）、`npm run typecheck`、`npm run dist`；视时间做 P2（不阻塞）。
- **验收点**：AC-7.1/7.2/7.4、AC-8.1/8.3/8.5；播放时律动起伏、暂停静止、reduced-motion 禁用；交互不受影响（≤200ms 同步）；文案无杜比宣称；开关即时生效持久化、老配置默认开；全部测试全绿、打包可启动、品牌 lismumidia 无误写。

> **并行说明**：T02/T03/T04 文件集合互不重叠且仅依赖 T01，T01 完成后可**三路并行**；T05 依赖 T03（音频引擎能量/空间节点）与 T04（搜索页/设置状态），最后串行集成。T03 与 T05 均触及音频链路但文件不重叠（T03 改 `useAudioPlayer`/`useEqualizer` 引擎，T05 改 `MiniControlBar`/`useMiniPlayer`/`miniHandlers`/`EqualizerSettings`），通过 IPC 事件解耦，无写冲突。

### 8. 共享知识（跨文件约定）

1. **身份键统一**：`songId` 稳定 id 前缀 `qq:<songmid>`、`kugou:<FileHash>`；`Song` 字段 `qqSongId`/`kugouFileHash` 纳入 `songIdentityKey` 的 `platformId`；无稳定 id 按 `sourceId+title+artist+album` 归一兜底；**全应用不新增第五套身份规则**（`appendUniqueSongs`/歌词身份键缓存自动受益）。
2. **IPC 命名与包裹**：新通道统一进 `IPC` 表（`source:douyin-hot-pool`、`player:audio-level`、`mini:audio-level`）；invoke 类 handler 用 `wrapIpc` 包 `IpcResult{code,data,message}`、api 层统一 `unwrap`（非 0 抛中文错误）；事件类（MINI_AUDIO_LEVEL）单向 `webContents.send`；preload 只暴露白名单；桥不可用所有 `api.*` 静默降级（返回空/noop 取消函数），不抛错、不误报。
3. **缓存 TTL 与上限**：抖音热歌池 `HOT_POOL_LIMIT=30`、`HOT_POOL_TTL_MS=30*60*1000`（复用 `RANKING_CACHE_TTL_MS` 语义）；命中直接返回、失败静默降级空池、不写坏缓存；榜单 30min 缓存不变。
4. **超时值**：QQ/酷狗搜索 `timeoutMs=8000`（对齐 `NeteaseSearchSource.SEARCH_TIMEOUT_MS`），resolve `8000`；热歌池单关键词 8s、池子 ≥60 提前 break；歌词沿用 auto 4s/manual 7s+8s 预算；流代理上游 30s。
5. **来源徽标映射**：`qq → QQ音乐`、`kugou → 酷狗音乐`（`SOURCE_BADGE_LABELS`）；未知统一「网络音源」；聚合结果按 `sourceId` 分组（`groupSongsBySource`）。
6. **设置字段默认值**：`enabledSources.qq=true`/`kugou=true`（老配置 `!==false` 视为启用）；`spatialAudioEnabled=false`、`spatialAudioPreset='off'`、`miniRhythmMotionEnabled=true`；`spatialAudioPreset` 用 `isSpatialAudioPreset` 校验，非法/缺失回退默认；老配置零迁移。
7. **文案红线**：全仓禁止「杜比全景声 / Dolby Atmos / 真杜比 / Dolby」字样（grep 检查）；统一「空间音效 / 虚拟环绕 / 混响」；品牌固定 `lismumidia`，无误写。
8. **律动能量约定**：`fftSize=256`、低频前 8 bin 均值、`normalizeAudioLevel` 归一 0–1；采样/推送 ≤30fps（`MINI_AUDIO_LEVEL_FPS=30`）；`MINI_AUDIO_LEVEL` 仅携带数值、不参与快照节流；能量值用 ref 存储、装饰层直接改 DOM style，**禁止高频 setState**；暂停/无歌曲/关闭/reduced-motion/MINI_CLOSED 时能量 0、动画静止；装饰层 `pointer-events:none`。
9. **媒体加载时序**：远程流统一走 `setAudioSource(audio, src)` = `applyCrossOrigin`(http(s) 设 `anonymous`) → `audio.src=src` → `audio.load()`；本地 `file://` 不设 crossOrigin；切歌与缓存兜底共用该封装；代理回 `Access-Control-Allow-Origin:*`，开 EQ/空间音效不静音。
10. **测试基线**：481 tests 不可回归；新增 5 组专项全绿；`npm test`/`npm run typecheck`/`npm run dist` 通过；既有 `upgrade-equalizer.test.ts`（预设键）、`upgrade-identity.test.ts`（身份键）、`upgrade3-*` 系列、`upgrade2-douyin-hot.test.ts` 回归通过。

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 基础设施与共享契约<br/>P0 · 类型/IPC/preload/api/纯函数/设置默认"]
    T02["T02 四平台聚合 + 抖音热歌池<br/>P0 · REQ-1/REQ-2"]
    T03["T03 播放链路修复 + 空间音效/采样引擎<br/>P0/P1 · REQ-4/REQ-7/REQ-8"]
    T04["T04 搜索页 UI + 灵敏性 + 搜歌词 + 移除网络Tab<br/>P0 · REQ-3/REQ-5/REQ-6"]
    T05["T05 迷你窗律动 UI + 设置页 + 全量回归<br/>P1 · REQ-7/REQ-8 UI + 交付"]

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T03 --> T05
    T04 --> T05

    classDef base fill:#1c1c1f,stroke:#4fd1c5,color:#f3f4f6;
    classDef task fill:#26262a,stroke:#9ca3af,color:#f3f4f6;
    classDef done fill:#143b4f,stroke:#38bdf8,color:#e0f7ff;
    class T01 base;
    class T02,T03,T04 task;
    class T05 done;
```

---

## 交付清单

- 本文：`docs/ARCHITECTURE-UPGRADE4.md`
- 类图：`docs/class-diagram-upgrade4.mermaid`
- 时序图：`docs/sequence-diagram-upgrade4.mermaid`
- 回归：481 基线 + 新增用例全绿；`npm run typecheck`、`npm run dist` 通过；四平台零配置搜索、抖音热歌按歌名命中、移除网络音源 Tab、网易云真实出声与拖动、按歌名搜歌词、一次搜索即出结果、空间音效听感与无杜比宣称、迷你窗律动与暂停静止手动验证通过；品牌 lismumidia 不变。
