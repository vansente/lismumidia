# 增量 PRD —「lismumidia」四平台聚合 / 播放修复 / 空间音效 / 迷你窗律动（UPGRADE4）

> **文档性质**：增量 PRD。仅描述本次相对前三轮（UPGRADE1/2/3 及对应架构文档）的变更，不重写既有文档、不改动已交付能力。
> **交付基线**：现有 55 files / 481 tests 全绿；Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand，沿用既有技术栈，**零新增依赖**。
> **路径**：本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 1. 项目信息

| 项 | 内容 |
|---|---|
| Language | 中文（与用户需求一致） |
| Programming Language | 沿用现有技术栈：Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand（不引入新框架/新依赖） |
| Project Name | `wuxin_player_upgrade4` |
| 基线 | 前三轮已交付；测试基线 55 files / 481 tests；主进程 / preload 白名单 IPC / 渲染进程架构；品牌 lismumidia |
| 本轮范围 | 8 项需求一次性交付（P0 全部 + P1 顺带，P2 视时间），统一回归后打包 |

### 原始需求复述（8 项 + 已确认决策，务必逐条落实）

| # | 原始需求 | 已确认决策（主理人/用户裁决，优先级最高） | 对应 REQ |
|---|---|---|---|
| 1 | 抖音音乐没法按关键字检索（歌曲名） | **并入内置聚合搜索**：抖音站内搜索被 JS 签名挑战挡住，改用网易云/QQ/酷狗的「抖音热歌」内容池满足「按歌名搜抖音热门歌」；**不碰抖音风控接口**。抖音单分享链接/视频 ID 解析（`DouyinSource.parseUrl`）保留可用。 | REQ-1 / REQ-2 |
| 2 | 在线音乐菜单的「网络音源」检索去掉 | **直接移除整个「网络音源」Tab**（当前结果全是网易云，与主搜索重复）。 | REQ-3 |
| 3 | 增加歌名检索歌词功能 | 新增：**直接按输入的歌名搜歌词**（不依赖当前播放歌曲），复用现有 `LyricService` 多候选检索能力。 | REQ-5 |
| 4 | 网易云检索的资源都不可用 | **定位并修复播放链路**：主理人实测 `outer/url` 直链 HTTP 206 返回真实 MP3 ID3 头，接口本身可用；问题在渲染层 / `StreamProxy` 的 Referer、http→https、CORS、媒体元素加载。 | REQ-4 |
| 5 | 把音源接口配置合并成一个配置，配置一次就能搜 B站/网易云/QQ/酷狗 | **内置四平台直连聚合，零配置、不依赖外部 API**。复用现有 `MusicSource` 插件机制，新增/改造 QQSource、KugouSource。 | REQ-1 |
| 6 | 在线音乐检索不灵敏，需要点好几次才出搜索结果 | 修搜索提交/去重竞态（`GlobalSearchPage` 的 `lastRun` + `searchStore.version` + 页面跳转逻辑）。 | REQ-6 |
| 7 | 需要支持杜比音效 | **虚拟环绕 / 空间音效（HRTF / 混响）**，**不宣称真杜比全景声**（专利授权浏览器无法实现）。 | REQ-7 |
| 8 | 迷你窗口 UI 新增随节奏上下动的动画特效 | 用 Web Audio `AnalyserNode` 取频谱能量驱动迷你窗动画。 | REQ-8 |

---

## 2. 可行性依据（主理人实测，直接采用，无需重复验证）

> 以下为本轮技术选型的事实基础。架构/开发可直接采用；**不重复验证已实测端点**。

### 2.1 数据源实测结论

| 数据源 | 端点 | 实测结果 | 结论 / 影响 |
|---|---|---|---|
| 抖音搜索页 | `https://www.douyin.com/search/<词>?type=video` | 返回 `_$jsvmprt` JS 签名挑战页，**非数据**；填 Cookie 也解决不了（是签名挑战不是登录态） | **关键词检索不可行**；改走「热歌内容池」方案（REQ-2）。抖音**单个分享链接/视频 ID 解析仍可用**（`DouyinSource.parseUrl`）。 |
| 网易云搜索 | `https://music.163.com/api/search/get/web?s=难却&type=1&limit=3` | HTTP 200，拿到「难却（台上悲欢皆我独吟唱）\| Echo艾歌」等，`id=3431668317` | 可用，作为中文歌主搜索源（现有 `NeteaseSearchSource`）。 |
| 网易云免费直链 | `https://music.163.com/song/media/outer/url?id=3431668317.mp3` | 302 到 `http://m701.music.126.net/.../xxx.mp3`，Range 请求 **HTTP 206**、`type=audio/mpeg`、文件头 **ID3**（真实 MP3） | **直链可用**；「资源不可用」是播放链路问题，非接口问题（REQ-4）。 |
| QQ 音乐搜索 | `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=难却&format=json` | **返回空**（端点失效） | **换端点**：如 `c.y.qq.com/v8/fcg-bin/search_cp` 或 y.qq.com 其它公开端点，**工程师实测选可用端点**（REQ-1）。 |
| QQ 音乐榜单 | `https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=26` | HTTP 200（上一轮已验证） | 佐证 QQ 公开接口可达，搜索换端点可行。 |
| 酷狗搜索 | `https://songsearch.kugou.com/song_search_v2?keyword=难却&page=1&pagesize=2` | HTTP 200，`data.lists[]` 含 `SongName` + `SingerName` + `FileHash`（如「难却 (DJ0.8X版)\|云南权妹\|9B58D3B870B4...」） | 搜索可用；**播放直链需从 FileHash 拼公开接口**（工程师实测，不破解）（REQ-1）。 |
| B站搜索 | `/x/web-interface/search/type` | 风控返回空 | 现有 `BilibiliSource` 有可选 `bilibiliCookie`；默认免 Cookie，风控时中文降级（REQ-1）。 |
| NCM 开源 API | Binaryify/NeteaseCloudMusicApi 公共实例 | vercel 超时/502、localhost 未启动，**全部不可达**；且只覆盖网易云不含 QQ/酷狗/B站 | **用户已否决，不采用**。四平台一律内置直连公开接口。 |

### 2.2 合规红线（不可突破）

- 只读公开搜索 / 公开直链 / 公开歌词；**不破解签名、不绕过风控、不碰 VIP / 版权保护内容**。
- 网易云仅用 `fee !== 1` 免费曲 + `music.126.net` 公开直链；QQ/酷狗仅用公开搜索与公开直链拼接口，不解密、不伪造签名。
- 抖音只用单分享链接解析，**不调用站内搜索、不伪造 `_$jsvmprt` 签名**。
- 所有联网请求放主进程（Node fetch，天然无 CORS），经 IPC 白名单回传渲染层。

### 2.3 现有基础设施（复用，不重写）

| 既有能力 | 位置（源码实证） | 本轮复用方式 |
|---|---|---|
| `MusicSource` 插件契约 + `SourceManager` 聚合 | `shared/types/source.ts`、`main/services/SourceManager.ts`（`register`/`search`/`resolve`/`parseUrl`、`Promise.allSettled` 容错） | 四平台聚合复用此机制，新增 QQ/酷狗源只需实现契约并在 `sources/index.ts` 注册（REQ-1） |
| `StreamProxyService`（本地回环代理，注入 Referer/UA、透传 Range、CORS 头） | `main/services/StreamProxyService.ts`（`register(track)` → `127.0.0.1:<port>/stream/<id>`） | 网易云直链修复的核心排查点（REQ-4） |
| `httpJson/httpRequest`（注入 UA、超时、中文错误归一化） | `main/utils/http.ts` | QQ/酷狗搜索请求复用 |
| 聚合搜索 `runSearch` + `lastRun` + `requestSeq` | `renderer/pages/GlobalSearchPage.tsx`、`renderer/store/searchStore.ts` | 检索灵敏性修复点（REQ-6） |
| 歌词多候选检索 `searchOnlineCandidates`/`selectCandidate` + `LyricCandidateDialog` + `LYRIC_SEARCH_CANDIDATES`/`LYRIC_SELECT` | `main/services/LyricService.ts`、`renderer/hooks/useLyrics.ts`、`renderer/components/lyric/LyricCandidateDialog.tsx`（UPGRADE3 已交付） | 按歌名搜歌词复用整套候选流（REQ-5） |
| Web Audio 三段 EQ 引擎 `equalizerEngine` + `audioController.applyEqualizer` | `renderer/hooks/useEqualizer.ts`、`renderer/hooks/useAudioPlayer.ts`、`shared/utils/equalizer.ts` | 空间音效在现有滤波链路后追加节点（REQ-7）；频谱分析挂同一 `AudioContext`（REQ-8） |
| 迷你窗状态镜像 `MiniStateMirror` + `PlayerStateSnapshot` + `MINI_STATE` 事件 | `main/ipc/miniHandlers.ts`、`shared/types/ipc.ts`、`renderer/components/mini/MiniControlBar.tsx`、`renderer/hooks/useMiniPlayer.ts` | 律动动画的能量/开关经快照或新增轻量事件下发（REQ-8） |

---

## 3. 产品定义

### 产品目标（3 个正交目标）

1. **搜得到、点得准**：把分散/失效的检索入口收敛为「零配置四平台内置聚合 + 抖音热歌内容池」，让中文歌按歌名一次命中、一次点击即出结果，并移除重复的「网络音源」Tab。
2. **放得出、听得真**：修复网易云免费直链的端到端播放链路（真实出声、可拖动），并在不破坏现有 EQ 的前提下提供可感知的虚拟环绕/空间音效。
3. **形态有活力**：迷你窗随音乐节奏律动，且性能可控、可降级、不干扰既有交互。

### 用户故事

| ID | 用户故事 |
|---|---|
| US-1 | 作为用户，我想按歌名就能搜到抖音热门歌曲并播放，而不用打开抖音、也不用填任何音源配置。 |
| US-2 | 作为用户，我希望在线音乐搜索一次回车/一次点击就出结果，不要点好几次才响应。 |
| US-3 | 作为用户，我希望直接输入歌名就能检索歌词（哪怕当前没在播放这首歌），并从多份候选里挑对的那份。 |
| US-4 | 作为用户，我希望搜到的网易云歌曲点了就能真正出声、能拖动进度，而不是搜得到却放不了。 |
| US-5 | 作为用户，我希望开启「空间/环绕音效」后听感明显更宽广，且和原有均衡器不冲突；我也希望迷你窗能随节奏上下跳动。 |

---

## 4. 技术规范 — 需求池（P0 / P1 / P2）

> P0/P1 均在本发布范围，表示实现与回归优先顺序；P2 为可选优化，不阻塞发布。

### P0 — Must have

#### REQ-1 四平台零配置内置聚合（对应 US-1；需求 1 / 5）

**变更点**

- **复用 `MusicSource` 插件机制，构建「零配置内置聚合」四平台**：网易云（现有 `NeteaseSearchSource`）、QQ（新增 `QQSource`）、酷狗（新增 `KugouSource`）、B站（现有 `BilibiliSource`）。四源均内置、**默认启用**、只读公开接口，**不依赖任何外部 API / 自建服务 / 统一 API 配置**。用户无需填任何接口地址即可搜四个平台。
- **「把音源接口配置合并成一个配置」的落地语义 = 取消逐源配置负担**：四个源开箱即用，配置面收敛为「设置 → 音源管理」的启用/禁用开关（现有 `enabledSources`）；B站/抖音 Cookie 仍是**可选增强**（默认空、不配置也能搜），不再是搜索前提。不新增「API 地址输入框」这类需要用户填的配置。
- **QQSource`（新增，`main/sources/QQSource.ts`）**：
  - 搜索：换用实测可用端点（首选 `https://c.y.qq.com/v8/fcg-bin/search_cp`，工程师实测对比 `y.qq.com` 其它公开端点后定稿；已失效的 `client_search_cp` 不采用）。解析 `data.songlist[]` 的 `songname` + `singer[]` + `songmid`。
  - 播放直链：从公开接口按 `songmid` 拼可播放直链（工程师实测选可用公开端点）；**不碰 VIP / 不破解签名**；拿不到直链时抛 `SourceError('VIP_OR_PAID', 中文提示)`，与网易云策略一致。
- **KugouSource`（新增，`main/sources/KugouSource.ts`）**：
  - 搜索：复用已验证端点 `https://songsearch.kugou.com/song_search_v2?keyword=&page=&pagesize=`，解析 `data.lists[]` 的 `SongName` + `SingerName` + `FileHash`。
  - 播放直链：从 `FileHash` 拼公开直链接口（工程师实测，不破解/不解密）；失败中文降级。
- **注册**：在 `main/sources/index.ts` 追加 `sourceManager.register(createQQSource(...))`、`createKugouSource(...)`；`defaultSettings.enabledSources` 补 `qq: true`、`kugou: true`（新键默认启用，老配置缺失时按 `!== false` 视为启用，零迁移）。
- **fail-soft**：沿用 `SourceManager.search` 的 `Promise.allSettled` 语义——任一源失败/超时静默跳过，不阻塞其余源；单源禁用仅缺席该组结果；四源全禁用时搜索结果页给出中文空态提示。
- **去重身份键**：聚合结果按平台稳定 id 去重（`neteaseSearchId` / 新增 `qqSongId` / `kugouFileHash` / `bvid`）；无稳定 id 时按 `sourceId + title + artist + album`（大小写/空白归一）兜底，复用 `appendUniqueSongs`/`songIdentityKey` 规则，**不新增第五套身份规则**。`Song` 模型补可选字段 `qqSongId?`、`kugouFileHash?`。
- **来源徽标**：`sourceBadgeLabel`/`SOURCE_BADGE_LABELS` 补 `qq → QQ音乐`、`kugou → 酷狗音乐`，聚合结果按来源分组展示。

**验收标准**

- AC-1.1 零配置（不填任何接口地址/Cookie）情况下，在线音乐搜索「难却」能同时返回网易云、QQ、酷狗、B站中**至少三个平台**的中文结果（歌名 + 歌手），按来源分组并带正确来源徽标。
- AC-1.2 QQ 搜索使用实测可用端点（非已失效的 `client_search_cp`），命中真实曲目；酷狗返回 `data.lists[]` 解析结果（如「难却 (DJ0.8X版) | 云南权妹」）。
- AC-1.3 任一源接口失败/超时/风控时，其余源结果照常展示、页面无错误弹窗、无未捕获异常；四源全禁用时显示中文空态提示。
- AC-1.4 同一首歌在多个平台重复出现时按身份键去重（聚合列表不出现逐字重复行）；`appendUniqueSongs` 相关既有断言回归通过。
- AC-1.5 点击任一平台结果按现有 `api.source.resolve` → `playSolo` 单曲播放链路可播放（VIP/无直链曲给出中文提示，不静默失败）；不改上轮「搜索结果不整体入队」语义。
- AC-1.6 老配置文件（无 `qq`/`kugou` 键）加载后四源默认启用、无崩溃；`mergeSettingsWithDefaults` / `defaultSettings` 有单测覆盖。

---

#### REQ-2 抖音热歌内容池（按歌名搜抖音热门歌，对应 US-1；需求 1）

**变更点**

- **问题定性**：抖音站内关键词搜索被 `_$jsvmprt` JS 签名挑战挡住（填 Cookie 无效），**关键词检索不可行**；不再尝试抖音搜索接口，改用「内容池」方案满足用户需求。
- **内容池构建**：在主进程经新增 IPC（如 `SOURCE_DOUYIN_HOT_POOL`）用四个内置平台中的**网易云 / QQ / 酷狗**按「抖音热歌」「抖音神曲」「抖音热门歌曲」等关键词（1–3 个）分别 `SourceManager.search(keyword, sourceId)`，合并为曲目池；按身份键去重（REQ-1 规则），**上限 30 首**（Q-1），进程内缓存 **TTL 30 分钟**（复用 UPGRADE2 榜单缓存思路），缓存失败静默降级为空池。
- **「按歌名搜抖音热门歌」交互**：在内容与搜索的衔接上采用**两种入口互补**（Q-2）：
  1. **内置聚合搜索命中**：用户输入的歌名本身走四平台聚合（REQ-1）；因热歌池曲目来自这些平台，用户按歌名即可命中这些平台上的抖音热门歌。
  2. **「抖音热歌」内容池入口**：在「抖音音源」Tab 顶部提供「抖音热歌」按钮（或在在线音乐页提供筛选），点击拉取内容池并按歌名/歌手本地过滤展示；点击任一行走 `api.source.resolve` 按其真实 `sourceId`（网易云/QQ/酷狗）解析播放，Toast 标注来源。
- **不动抖音风控**：不调用抖音站内搜索、不伪造签名；`DouyinSource.parseUrl`（单分享链接/视频 ID 解析）保持可用且行为不变。
- **异常降级**：抖音“随机播放”（UPGRADE2 已交付）等既有能力不受影响；热歌池失败时中文 Toast、不打断当前播放。

**验收标准**

- AC-2.1 用户按歌名（如「难却」）在内置聚合搜索中能命中来自网易云/QQ/酷狗的抖音热门歌曲；点击可播放，来源徽标正确。
- AC-2.2 「抖音热歌」入口能拉取内容池（≤30 首、按身份键去重），按歌名/歌手本地过滤即时生效；点击播放走对应平台 `resolve`，不经过抖音搜索接口。
- AC-2.3 代码中不出现对 `douyin.com/search/...` 或 `_$jsvmprt` 签名的调用（走 `SourceManager.search(keyword, 'netease-search'|'qq'|'kugou')`）；`DouyinSource.parseUrl` 单链接解析单测回归通过。
- AC-2.4 热歌池 30 分钟缓存生效（请求计数/mock 验证重复点击不重复拉取）；失败静默降级、无未捕获异常。
- AC-2.5 新增 IPC 走白名单 + `IpcResult`，渲染层无跨域失败。

---

#### REQ-3 移除「网络音源」Tab（对应需求 2）

**变更点**

- **从 UI 与导航干净移除**：`OnlineSourcesPage.tsx` 的 `OnlineTab` 类型、`TAB_INDEX`/`TAB_KEY` 映射、`<Tab label="网络音源" />` 标签、以及 `{tab === 'network' ? <NetworkSourceView /> : null}` 渲染分支一并移除；Tab 由「搜索结果 / 网络音源 / B站音源 / 抖音音源」变为「搜索结果 / B站音源 / 抖音音源」。
- **相关代码处置建议（Q-5）**：**保留 `NetworkSourceView.tsx` 文件但从 UI 移除**（减少改动面、降低回归风险），`PublicApiSource` 仍供全局搜索使用、不删除；后续版本再清理死代码。移除后确认无悬挂的 `global-search` 事件监听残留影响（该视图卸载后监听自动移除）。
- **不误伤**：调用 `submit()` 后自动切回「搜索结果」Tab 的逻辑（REQ-6 会统一）保持正确；移除 Tab 不影响其余四个视图的挂载与搜索。

**验收标准**

- AC-3.1 「在线音乐」页 Tab 栏不再出现「网络音源」；切换/搜索时无残留空白 Tab 或索引错位。
- AC-3.2 移除后「搜索结果 / B站音源 / 抖音音源」三个 Tab 均可正常切换与搜索；`OnlineSourcesPage` 无对 `NetworkSourceView` 的引用、无类型错误。
- AC-3.3 `NetworkSourceView.tsx` 与 `PublicApiSource` 文件保留（不在本轮删除），既有相关单测回归通过、无死代码引用告警导致构建失败。
- AC-3.4 `npm run typecheck` 通过；`OnlineSourcesPage` 相关组件测试更新为三 Tab 断言。

---

#### REQ-4 网易云资源不可用 — 定位并修复播放链路（对应 US-4；需求 4）

> **定位为「可验证标准」导向**：接口已实测可用，本需求要求工程师按下述链路逐段排查并给出可验证结论，不盲目改接口。

**变更点（排查方向，非预设结论）**

- **链路全貌**：`NeteaseSearchSource.resolve`（`outer/url` → 302 到 `http://m701.music.126.net/...`，返回 `{ url: location, headers: { Referer } }`）→ `SourceManager.resolve` → `StreamProxyService.register` 生成 `http://127.0.0.1:<port>/stream/<id>` → 渲染层 `useAudioPlayer` 切歌 effect `audio.src = src` → `HTMLAudioElement` 加载播放。
- **逐段排查点**（工程师按优先级定位）：
  1. **Referer**：`ResolvedTrack.headers` 的 `Referer: https://music.163.com/` 是否被 `StreamProxyService` 用 `net.request` 正确注入上游（对照 `main/services/StreamProxyService.ts:131/180`）；音乐 CDN 是否对 Referer 敏感。
  2. **协议 / http→https**：302 目标是 `http://m701.music.126.net`（**http**）；渲染页 `file://` 或 `https://` 下 `<audio>` 加载 http 流是否被混合内容策略拦截；代理回环地址 `http://127.0.0.1` 是否被视为安全上下文。
  3. **CORS / crossOrigin**：`useAudioPlayer.applyCrossOrigin` 对 `http(s)` 流设 `crossOrigin = 'anonymous'`；`StreamProxyService` 已回 `Access-Control-Allow-Origin: *`（`:218`），确认浏览器实际请求是否带 `Origin`、代理 302/上游是否额外跳转导致 CORS 头丢失。
  4. **媒体元素加载**：`audio.load()`/`audio.play()` 的 `MediaError.code`（`describeAudioFailure` 已打印码：2=网络中断、3=解码失败、4=源不可用）；确认 `loadedmetadata`/`error` 事件顺序、`crossOrigin` 设置时机（是否在 `src` 赋值前）。
  5. **缓存兜底**：`tryPlayCachedAudio` 是否误触发覆盖；`SourceManager.resolve` 若抛错是否被缓存/回退路径吞掉。
- **修复约束**：保持 `ResolvedTrack`/`MusicSource.resolve` 契约不变；不绕过 VIP/签名；修复优先落在代理头注入、协议归一化、media 元素加载时序，不动已实测可用的搜索接口。

**可验证标准（必须全部满足）**

- AC-4.1 在搜索结果/聚合页点击网易云搜索结果「难却（id=3431668317）」等免费歌曲，`<audio>` **实际出声**：`playing === true` 且 `audio.currentTime` 在 2s 内推进、`duration > 0`、`audio.error === null`（code 0）。
- AC-4.2 播放中拖动进度条，`StreamProxyService` 收到带 `Range` 的上游请求并返回 **HTTP 206**（代理日志/网络面板可查），拖动后 `currentTime` 跳到目标位置继续播放。
- AC-4.3 播放失败时能依据 `describeAudioFailure` 打印的 **`mediaErrorCode`** 与 src 明确定位到「网络中断(2)/解码失败(3)/源不可用(4)」中的一类，不再笼统「资源不可用」。
- AC-4.4 开启 EQ（含 `custom`）后网易云流**不静音**（沿用 CORS 代理约定，`StreamProxyService` 回 `Access-Control-Allow-Origin`）；关闭 EQ 恢复原声。
- AC-4.5 新增/更新单测覆盖：`NeteaseSearchSource.resolve` 返回头含 Referer、`isNeteaseFreeAudioUrl` 判定、代理 206 透传与 CORS 头、media error 码归一化；既有 481 测试回归通过。

---

#### REQ-5 歌名检索歌词（对应 US-3；需求 3）

**变更点**

- **新增入口**：在 `OnlineSourcesPage.tsx` 顶部搜索条区，现有「检索当前歌词」按钮旁新增「**按歌名搜歌词**」按钮（图标 + 文案）。点击弹出轻量输入对话框（歌名必填、歌手选填），或复用一个内联输入行。
- **不依赖当前播放歌曲**：输入歌名后，用构造的临时 `Song`（仅 `title` 来自输入、`artist` 可选，其余字段为空；`id` 用 `lyric-query:<归一化歌名>`）调用现有 `searchLyricCandidates(song)` → `api.lyric.searchCandidates` → `LyricService.searchOnlineCandidates`（网易云 + LRCLIB 多候选）。**复用 UPGRADE3 已交付的多候选弹窗 `LyricCandidateDialog` 与三态流**（0 份 Toast / 1 份直接应用 / >1 份弹窗选择）。
- **结果呈现**：选中候选后写入 `useLyricStore`，歌词区即时显示；因无当前播放歌曲，高亮索引停在首行（`pushLyricState` 无 `current` 时本就不写索引），不报错。若此时有歌曲正在播放且用户希望「应用到当前曲」，提供二次确认按钮将该候选 `select` 到真实当前曲（可选增强，见 Q-4）。
- **缓存语义**：按歌名检索的歌词按临时 `songId` 缓存（复用 `saveBoth`）；不影响真实播放曲的歌词缓存与身份键。
- **无当前歌曲可用**：本按钮**不 disable**（与「检索当前歌词」按钮相反），符合「不依赖当前播放歌曲」诉求。

**验收标准**

- AC-5.1 「在线音乐」页顶部可见「按歌名搜歌词」按钮；**无当前播放歌曲时按钮仍可点击**，输入歌名（如「难却」）回车/确认后能检索到歌词。
- AC-5.2 复用多候选弹窗：命中 >1 份时弹出 `LyricCandidateDialog`（歌名/歌手/时长/来源），1 份直接应用、0 份 Toast「未检索到歌词」；无重复实现、无新增检索 IPC。
- AC-5.3 检索到的歌词写入歌词区并显示；无当前歌曲时高亮停在首行、无异常；应用候选后歌词区立即更新（复用 `lyricStore.lyric` 订阅）。
- AC-5.4 按歌名检索结果与真实播放曲歌词缓存互不污染；既有歌词候选三态/缓存/同步测试回归通过。
- AC-5.5 检索中按钮 loading + 禁用防重复提交；失败保留现状、中文 Toast。

---

#### REQ-6 在线音乐检索灵敏性修复（对应 US-2；需求 6）

**变更点**

- **目标**：**一次点击搜索按钮 / 一次回车即触发一次搜索并出结果**，消除「要点好几次才响应」。
- **根因排查与修复**（`GlobalSearchPage.tsx` + `OnlineSourcesPage.tsx` + `searchStore.ts`）：
  1. **`lastRun` 去重竞态**：`lastRun.current = { keyword, version }` 与 `searchVersion` 的比较存在时序问题——`OnlineSourcesPage.submit()` 同时 `submit(draft)`（version++）与 `setTab('search')`，而 `GlobalSearchPage` 的 effect 依赖 `keyword`/`searchVersion` 且首次挂载 `firstVersion` 快照可能吞掉首次提交。要求：**提交即搜索**，`submit()` 更新 store 后搜索结果页必定响应一次，不依赖页面跳转顺序；`lastRun` 只用于阻止「Effect 自触发的重复请求」，不得吞掉用户主动提交。
  2. **`version` 语义**：`version` 每次提交自增，保证同一关键词重复提交也重新搜索；修复「同一关键词二次搜索因 `lastRun` 命中而被跳过」的情况。
  3. **页面跳转逻辑**：`OnlineSourcesPage` 有两条切 Tab 路径（`submit()` 直接 `setTab('search')` + `useEffect[searchVersion]` 再 `setTab('search')`），去重 ref 与版本快照需统一，避免重复/漏触发。建议提交路径单一化（提交后只走一处切 Tab + 触发搜索）。
  4. **`requestSeq` 保留**：并发搜索 `requestSeq` 防旧结果覆盖新结果的机制保留，不因提速而破坏。
- **不改**：单曲播放语义、渐进展示、右键菜单等已交付行为。

**验收标准**

- AC-6.1 在「在线音乐」页输入关键词后**按一次回车 / 点一次搜索按钮**，`GlobalSearchPage` 立即进入 loading 并发出搜索请求（请求计数 +1），无需重复点击。
- AC-6.2 同一关键词重复提交两次，触发两次搜索（`version` 自增生效），不被 `lastRun` 错误吞掉；快速连续提交时仅最后一次关键词的结果被展示（`requestSeq` 生效）。
- AC-6.3 从其它 Tab（B站/抖音）提交搜索后自动切回「搜索结果」Tab 并出结果；首次进入在线音乐页输入即搜，无「首次提交被吞」现象。
- AC-6.4 搜索灵敏性修复不破坏渐进展示与「单曲播放不入队」语义；新增单测覆盖「一次提交一次搜索」「同词重复提交」「竞态只留最后结果」三类用例。

---

### P1 — Should have

#### REQ-7 虚拟环绕 / 空间音效（对应 US-5；需求 7）

**变更点**

- **产品定性（重要，文案红线）**：提供「**虚拟环绕 / 空间音效**」——基于 Web Audio 的 HRTF 卷积（`ConvolverNode` + 脉冲响应）与混响（`DelayNode`/反馈网络）模拟空间感；**明确不宣称「真杜比全景声 / Dolby Atmos」**（专利授权浏览器无法实现）。设置与 UI 文案统一为「空间音效 / 虚拟环绕」，禁止出现误导性杜比品牌宣称。
- **引擎改造**（`useEqualizer.ts` 的 `equalizerEngine`）：在现有三段 `BiquadFilter`（low→mid→high→destination）链路后，**可选**追加空间音效节点：
  - `ConvolverNode` 加载内置短脉冲响应（IR，示例音频数据内置于前端资源，不联网）实现 HRTF/房间感；
  - 混响用 `DelayNode` + 反馈 `GainNode` 或第二段 convolver；
  - 通过 wet/dry 混合增益控制强度，保证关闭时链路与原声一致（不静音、不破坏现有 EQ）。
- **设置与持久化**：`Settings` 新增 `spatialAudioEnabled?: boolean`（默认 false）与 `spatialAudioPreset?: 'off' | 'virtual-surround' | 'reverb'`（默认 `'off'`）；`defaultSettings`/`mergeSettingsWithDefaults` 补默认值与合法性校验（老配置零迁移）。
- **UI**：`EqualizerSettings.tsx` 在音效区新增「空间音效」分组：开关 + 预设（关闭 / 虚拟环绕 / 混响），可试听切换；迷你窗音效下拉保持现有 `equalizerPreset`（空间音效开关放设置页，避免迷你窗拥挤，见 Q-6）。
- **不破坏现有 EQ**：空间音效节点与 EQ 串联，切换 EQ 预设/自定义增益行为不变；`audioController.applyEqualizer` 语义不变；CORS 代理约定不变（远程流开音效不静音）。

**验收标准**

- AC-7.1 设置页出现「空间音效」开关与预设（关闭/虚拟环绕/混响），默认关闭；开启后听感有可感知的空间/环绕差异（IR/混响节点接入链路，wet 增益 > 0），关闭后与原声一致。
- AC-7.2 文案无「杜比全景声 / Dolby Atmos / 真杜比」等宣称（grep 检查）；统一为「虚拟环绕/空间音效」。
- AC-7.3 空间音效与现有 EQ 可叠加、互不破坏：切换 EQ 预设仍生效、开空间音效不静音、关 EQ 后空间音效仍独立工作。
- AC-7.4 重启后保留空间音效开关/预设；老配置（无新字段）加载无崩溃、回退关闭。`mergeSettingsWithDefaults` 与预设合法性有单测。
- AC-7.5 远程流开启空间音效仍可播放（沿用 CORS 代理约定，`StreamProxyService` 回 `Access-Control-Allow-Origin`）；`npm run typecheck` 通过。

---

#### REQ-8 迷你窗节奏律动动画（对应 US-5；需求 8）

**变更点**

- **频谱能量来源**：在 `equalizerEngine` 的 `AudioContext` 上挂 `AnalyserNode`（`fftSize` 建议 256–512），`getByteFrequencyData` 取低频段能量（如取前若干 bin 的均值/峰值）作为节奏驱动量；与主播放器共用同一 `AudioContext`，零新增依赖。
- **能量下发到迷你窗**：迷你窗是独立 `BrowserWindow`，无法直接访问主窗口 `AudioContext`。方案（Q-7）：在主窗口以 ~30fps 节流采样能量，经 IPC 轻量事件（新增 `MINI_AUDIO_LEVEL` 事件，仅携带一个 0–1 数值；或复用 `PlayerStateSnapshot` 增 `audioLevel?` 字段）下发；迷你窗 `useMiniPlayer` 订阅能量值。
- **动画呈现**：`MiniControlBar.tsx` 用能量值驱动一个装饰层（封面外圈光晕 / 音符 / 律动条）做 `translateY`/`scale` 上下起伏（`transform` + `opacity`，避免高频 React 重渲染——建议直接操作 DOM ref 样式或用 CSS 变量）。不改现有按钮/进度/音量/EQ 交互。
- **性能与降级**：
  - 仅在 `playing === true` 且有音频时采样；暂停/停止/无歌曲时能量归零、动画静止（回到基线）。
  - 采样节流 ≤ 30fps；迷你窗关闭或主窗口隐藏时停止采样（`MINI_CLOSED` 事件联动）。
  - 尊重系统 `prefers-reduced-motion`：开启时禁用律动动画。
  - 无 Web Audio / `AnalyserNode` 不可用 / 远程流跨域受限时静默降级为静止动画，不影响播放。
  - 新增设置开关 `miniRhythmMotionEnabled`（默认 true，见 Q-8），用户可关闭动画省资源。

**验收标准**

- AC-8.1 播放时迷你窗装饰层随节奏上下起伏（能量值变化驱动 `transform`），暂停/停止/无歌曲时静止在基线；能量为 0 时无动画。
- AC-8.2 采样频率 ≤ 30fps（节流计数/mock 验证）；迷你窗关闭后主窗口停止采样（无残留定时器/RAF）；`prefers-reduced-motion` 开启时动画不运行。
- AC-8.3 动画不影响迷你窗既有交互（播放/暂停/停止/上下曲/进度/音量/EQ 下拉）与状态同步（≤200ms）；装饰层 `pointer-events: none`。
- AC-8.4 无 Web Audio / AnalyserNode 不可用 / 跨域流受限时优雅降级为静止、无报错、播放不受影响。
- AC-8.5 设置开关可关闭动画且即时生效、持久化；老配置默认开启；新增 IPC 走白名单 + 类型定义，单测覆盖能量归一与节流逻辑。

---

### P2 — Nice to have（可选，不阻塞发布）

- **REQ-1b** 抖音热歌池数量上限做成设置项（默认 30）。
- **REQ-5b** 按歌名搜歌词的结果支持「应用到当前播放曲」一键操作（Q-4 增强）。
- **REQ-7b** 空间音效增加强度滑条（wet 增益可调）与更多 IR 预设。
- **REQ-8b** 律动动画样式可选（光晕 / 波形 / 频谱柱），能量灵敏度可调。
- **REQ-1c** 四平台搜索按来源分组支持折叠/排序。

---

## 5. UI 设计草稿

- **在线音乐页**：顶部搜索条 + 两个歌词按钮（「检索当前歌词」= 当前曲，「按歌名搜歌词」= 输入歌名，新增）；Tab 由「搜索结果 / 网络音源 / B站音源 / 抖音音源」**变为「搜索结果 / B站音源 / 抖音音源」**（移除网络音源）。
- **抖音音源 Tab**：顶部新增「抖音热歌」入口（内容池 + 按歌名/歌手本地过滤），点击行按真实来源解析播放并标注来源；单链接解析入口保留。
- **搜索结果页**：来源分组徽标补 `QQ音乐`、`酷狗音乐`；空态文案更新为「换个关键词，或确认音源已在设置 → 音源管理中启用（四平台默认启用）」。
- **设置 → 音效**：现有均衡器（六预设 + 自定义增益）下方新增「空间音效」分组：开关 + 预设（关闭/虚拟环绕/混响）；新增「迷你窗律动」开关（默认开）。
- **迷你窗**：封面/曲名下方或封面外圈新增律动装饰层，随节奏上下起伏；`pointer-events: none`，不遮挡按钮。

---

## 6. 受影响代码面（供架构/开发快速定位）

| 需求 | 新增 | 修改 |
|---|---|---|
| REQ-1 四平台聚合 | `main/sources/QQSource.ts`、`main/sources/KugouSource.ts`（新音源插件）；QQ/酷狗解析纯函数 + 单测 | `main/sources/index.ts`（注册）、`shared/types/models.ts`（`qqSongId`/`kugouFileHash`）、`shared/utils/searchUtils.ts`（`sourceBadgeLabel` 补 QQ/酷狗）、`renderer/utils/defaultSettings.ts`（`enabledSources` 补 qq/kugou）、`shared/utils/settings.ts`（归一化兼容） |
| REQ-2 抖音热歌池 | IPC `SOURCE_DOUYIN_HOT_POOL` 通道 + handler；热歌池聚合/去重/缓存纯函数 + 单测 | `components/sources/DouyinSourceView.tsx`（抖音热歌入口）、`shared/types/ipc.ts`、`preload/index.ts`、`renderer/api/index.ts`、`main/ipc/sourceHandlers.ts`、`main/services/SourceManager.ts`（如需批量关键词入口） |
| REQ-3 移除网络音源 Tab | —（保留文件，仅 UI 移除） | `renderer/pages/OnlineSourcesPage.tsx`（Tab 类型/索引/映射/标签/渲染分支移除）、相关组件测试（三 Tab 断言） |
| REQ-4 网易云播放修复 | media error / 代理 206 / Referer 头相关单测 | `main/sources/NeteaseSearchSource.ts`（resolve 头/协议）、`main/services/StreamProxyService.ts`（Referer 注入/协议归一化/CORS）、`renderer/hooks/useAudioPlayer.ts`（`applyCrossOrigin` 时序、media 元素加载）、`main/services/PlaybackResolver.ts`（如需） |
| REQ-5 歌名搜歌词 | 「按歌名搜歌词」输入对话框（或内联组件） | `renderer/pages/OnlineSourcesPage.tsx`（新按钮 + 流）、`renderer/hooks/useLyrics.ts`（构造临时 song 复用候选流）、复用 `main/services/LyricService.ts`/`main/ipc/lyricHandlers.ts`/`LyricCandidateDialog.tsx`（不改核心） |
| REQ-6 检索灵敏性 | 竞态用例单测 | `renderer/pages/GlobalSearchPage.tsx`（`lastRun`/`requestSeq`/effect）、`renderer/pages/OnlineSourcesPage.tsx`（`submit`/`firstVersion`/Tab 跳转）、`renderer/store/searchStore.ts`（`version` 语义） |
| REQ-7 空间音效 | IR 音频资源（内置）；`spatialAudio` 纯函数 + 单测 | `renderer/hooks/useEqualizer.ts`（`equalizerEngine` 追加 Convolver/Delay 节点）、`shared/types/models.ts`（`spatialAudioEnabled`/`spatialAudioPreset`）、`shared/utils/settings.ts`、`renderer/utils/defaultSettings.ts`、`renderer/components/settings/EqualizerSettings.tsx`、`renderer/hooks/useAudioPlayer.ts`（如需开关透传） |
| REQ-8 迷你窗律动 | IPC `MINI_AUDIO_LEVEL` 事件 + 类型；能量归一/节流纯函数 + 单测 | `renderer/hooks/useEqualizer.ts`（挂 `AnalyserNode`）、`renderer/hooks/useAudioPlayer.ts`（采样节流推送）、`shared/types/ipc.ts`、`preload/index.ts`、`main/ipc/miniHandlers.ts`（转发/广播）、`renderer/hooks/useMiniPlayer.ts`（订阅能量）、`renderer/components/mini/MiniControlBar.tsx`（动画 + 装饰层）、`shared/types/models.ts`/`settings.ts`/`defaultSettings.ts`（律动开关） |
| 回归 | 新增测试：四平台聚合/fail-soft/去重、抖音池缓存、网易云 206/Referer/media code、按歌名搜歌词三态、搜索竞态三例、空间音效/律动降级 | 全量 `npm test` 保证 481 基线 + 新增用例全绿；`npm run typecheck`、`npm run dist` 通过；品牌 lismumidia 不变 |

---

## 7. 待确认问题（Open Questions）

> 均已给 PM 建议作为默认决策，不阻塞架构开工；若主理人/用户另有裁决以裁决为准。

| ID | 问题 | PM 建议 |
|---|---|---|
| Q-1 | 抖音热歌池上限与关键词组合？ | ≤30 首；关键词「抖音热歌」「抖音神曲」「抖音热门歌曲」合并去重；进程内 TTL 30 分钟，失败静默降级。 |
| Q-2 | 「按歌名搜抖音热门歌」以哪种入口为主？ | **两入口互补**：内置聚合搜索（REQ-1）负责「按歌名直接命中」；抖音音源 Tab 的「抖音热歌」内容池（REQ-2）负责「明确找抖音热歌」。不新增独立页面。 |
| Q-3 | QQ/酷狗播放直链具体端点？ | 工程师实测选可用公开端点；QQ 搜索弃用失效的 `client_search_cp`，酷狗从 `FileHash` 拼公开直链接口；不碰 VIP/签名破解，拿不到直链即中文降级。 |
| Q-4 | 按歌名搜歌词的结果是否需要「应用到当前播放曲」？ | 默认按歌名写临时 songId 歌词区即可；提供 P2「应用到当前曲」按钮（有当前曲时显示），不阻塞本轮。 |
| Q-5 | 移除「网络音源」Tab 后，`NetworkSourceView.tsx` 相关代码保留还是删除？ | **保留文件，仅从 UI 移除**（减少改动面、降低回归风险）；后续版本再清理死代码。`PublicApiSource` 仍供全局搜索使用，不删除。 |
| Q-6 | 空间音效开关放设置页还是迷你窗？ | 放「设置 → 音效」分组（预设多、避免迷你窗拥挤）；迷你窗音效下拉保持现有 `equalizerPreset` 不变。 |
| Q-7 | 律动能量如何下发到迷你窗（新事件 vs 复用快照）？ | 优先新增轻量事件 `MINI_AUDIO_LEVEL`（仅 0–1 数值，30fps），不污染 `PlayerStateSnapshot` 的 `shouldPushSnapshot` 节流逻辑；若复用快照则加 `audioLevel?` 且不参与「可见状态变化」判定。 |
| Q-8 | 迷你窗律动默认开还是关？ | 默认**开启**（用户主动诉求），但提供开关可关；尊重 `prefers-reduced-motion`；暂停/无音频静止。 |

---

## 8. 交付与回归

- **范围**：REQ-1 ~ REQ-6（P0）全部完成，REQ-7 ~ REQ-8（P1）顺带完成；P2 视时间。
- **回归基线**：现有 55 files / 481 tests 全绿；新增测试覆盖：四平台聚合与 fail-soft、去重身份键、抖音热歌池缓存、网易云 206/Referer/media 错误码、移除网络音源 Tab、按歌名搜歌词三态、搜索竞态三例、空间音效开关/预设/叠加、律动降级/节流。
- **检查项**：`npm test`、`npm run typecheck`、`npm run dist` 通过；打包产物可启动；手动验证四平台零配置搜索、抖音热歌按歌名命中、移除网络音源 Tab、网易云真实出声与拖动、按歌名搜歌词、一次搜索即出结果、空间音效听感与无杜比宣称、迷你窗律动与暂停静止；品牌 lismumidia 无误写。
