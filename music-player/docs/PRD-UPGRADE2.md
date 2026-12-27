# 增量 PRD —「无心播放器」推荐榜单 / 曲库管理 / 歌词同步 / 抖音随机（UPGRADE2）

> **文档性质**：增量 PRD。仅描述本次相对上一轮（`docs/PRD-UPGRADE.md` + `docs/ARCHITECTURE-UPGRADE.md`，以下简称「上轮」）的变更部分，不重写既有文档、不改动上轮已交付能力。
> **交付基线**：现有 40 files / 350 tests 全绿；Electron 28 + React 18 + TS + MUI + Tailwind + zustand，沿用上轮技术栈，不引入新框架/新依赖。
> **路径**：本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 1. 项目信息

| 项 | 内容 |
|---|---|
| Language | 中文（与用户需求一致） |
| Programming Language | 沿用现有技术栈：Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand（不引入新框架/新依赖） |
| Project Name | `wuxin_player_upgrade2` |
| 基线 | 上轮 7 项已交付；测试基线 40 files / 350 tests；主进程 / preload 白名单 IPC / 渲染进程架构 |

### 原始需求复述（5 项）

1. 「推荐音乐」（默认首页）歌曲以网易云 / QQ 音乐真实排行为准；**已确认**：网易云 + QQ 音乐混合，四个板块（热门金曲榜 / 新歌榜 / 怀旧歌曲专区 / 热门歌单分享）分别拉真实榜单，失败回退预置数据。
2. 「播放列表」页「我的曲库」Tab 补上「清空列表」与「单曲删除」（隔壁「播放队列」Tab 已有）。
3. 歌词检索按钮常驻（有歌词时也能重检索）、缩短自动检索超时、修正歌词高亮与播放进度的同步偏移。**已确认**：按钮常驻、点击=强制重检索并覆盖。
4. 在线音乐页支持歌词检索（当前播放歌曲）。
5. 新增「抖音热门随机播放」按钮，点击检索一批抖音热门歌曲并随机播放。**已确认**：独立入口，不改现有随机模式。

### 已确认决策（本 PRD 据此展开）

- 榜单来源 = 网易云 + QQ 混合，四板块各自映射真实榜单；失败按板块回退预置数据。
- 歌词按钮常驻 = 有歌词时点击「重新检索歌词」强制联网检索并覆盖当前歌词与缓存。
- 抖音随机 = 独立入口，**不改** `playerStore.mode`；用关键词检索抖音源作内容池（不使用被风控的抖音热搜接口）。

---

## 2. 可行性依据（主理人实测）

> 以下为本轮技术选型的事实基础，架构/开发可直接采用，无需重复验证。

| 数据源 | 端点 | 实测结果 | 用途 |
|---|---|---|---|
| 网易云榜单详情 | `https://music.163.com/api/playlist/detail?id=19723756` | HTTP 200，返回 100 首，含歌名 + 歌手（如「伞 - 江辰」） | 板块曲目拉取 |
| 网易云榜单列表 | `https://music.163.com/api/toplist/detail` | HTTP 200，含飙升榜 / 热歌榜 / 新歌榜等 id | 取各榜 id |
| QQ 音乐榜单 | `https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=26&format=json` | HTTP 200，`songlist` 含 `songname` + `singer`（如「一眼万年 - 林俊杰」）；**需带 UA 与 Referer** | 板块曲目拉取 |
| 抖音热搜 | `https://www.douyin.com/aweme/v1/web/hot/search/list/` | 返回空（风控 / 需签名） | **不可用**，改走关键词检索 |

**关键约束**

- **CORS**：渲染页 origin 为 `file://`（打包）或 `http://localhost:5173`（开发），浏览器直连上述第三方接口会跨域失败。榜单与抖音热歌池的联网请求**必须放主进程**，复用 `src/main/utils/http.ts` 的 `httpJson/httpRequest`（Node fetch，天然无 CORS，统一注入 UA），经新增 IPC 通道回传渲染层。
- **抖音热歌内容池**：现有 `DouyinSource.search(keyword, options)` 已支持对公开搜索页按关键词检索视频音乐（`api.source.search(keyword, 'douyin')`），用它检索「抖音热门歌曲」等关键词得到池；不调用热搜接口、不伪造签名、不绕过风控。
- **合规红线**：只读公开榜单 / 公开歌词 / 公开搜索页；不破解签名、不绕过风控、不碰 VIP / 版权保护内容。

---

## 3. 产品定义

### 产品目标（3 个正交目标）

1. **内容真实性**：推荐首页从「静态预置歌单」升级为「真实平台榜单驱动」，并具备离线/异常时的优雅降级，用户始终看到可用内容。
2. **曲库可控**：用户对「我的曲库」拥有完整管理权（单曲删除 + 清空），操作安全（只移除曲库记录、二次确认、不误删磁盘文件）。
3. **歌词准确与可达**：歌词检索入口全局常驻且可强制刷新，歌词高亮与播放进度严格对应；在线音乐页也能对当前播放歌曲检索歌词，抖音热门可一键随机播放。

### 用户故事

| ID | 用户故事 |
|---|---|
| US-1 | 作为用户，我希望推荐首页展示的是网易云/QQ 的真实榜单，而不是固定不变的预置歌单。 |
| US-2 | 作为用户，我希望网络异常时首页仍有内容可看，而不是空白或报错。 |
| US-3 | 作为用户，我希望在「我的曲库」里能删除单曲、也能一键清空，且不会误删我磁盘上的音频文件。 |
| US-4 | 作为用户，我希望歌词检索按钮一直在，发现歌词不对时能随时重新检索并覆盖。 |
| US-5 | 作为用户，我希望歌词高亮跟当前播放时间对得上，拖进度条后高亮能立刻跟上。 |
| US-6 | 作为用户，我希望在「在线音乐」页也能给正在播放的歌检索歌词，不必切回首页。 |
| US-7 | 作为用户，我希望点一个按钮就能随机播放一批抖音热门歌曲，且不改变我原有的播放模式。 |

---

## 4. 技术规范 — 需求池（P0 / P1 / P2）

> P0/P1 均在本发布范围，P0/P1 表示实现与回归优先顺序；P2 为可选优化，不阻塞发布。

### P0 — Must have

#### REQ-1 推荐音乐接入真实榜单（对应 US-1 / US-2）

**变更点**

- **榜单配置**：在共享层为四个板块各配置一个真实榜单映射（网易云 `playlist/detail` 的榜单 id，或 QQ `fcg_v8_toplist_cp` 的 `topid`），网易云 + QQ 混合。建议默认映射（具体 id/topid 可在实现时按实测微调，见 Q-1）：
  - 热门金曲榜 → 网易云热歌榜（或实测可用的飙升榜 id `19723756`）
  - 新歌榜 → 网易云新歌榜（id 取自 `toplist/detail`）
  - 怀旧歌曲专区 → QQ 音乐经典/怀旧类榜单（`topid` 取自 QQ 榜单，默认用已验证的 `26` 兜底）
  - 热门歌单分享 → QQ 音乐巅峰榜（`topid=26` 实测可用）
- **主进程抓取（CORS）**：新增 `RankingService`（主进程，如 `src/main/services/RankingService.ts`），按板块用 `httpJson` 拉取，解析为统一结构 `RecommendTrack[]`（`id/title/artist`，必要时带 `rank`）。网易云带 `Referer: https://music.163.com/`，QQ 带 UA + `Referer: https://c.y.qq.com/`（UA 由 `http.ts` 默认注入）。新增 IPC 通道（如 `RECOMMEND_GET_RANKINGS`）经 preload 白名单 + `ElectronAPI` 暴露，`api.recommend.getRankings()` 解包。
- **缓存策略**：`RankingService` 按板块缓存 `{ tracks, fetchedAt }`，**TTL 30 分钟**（Q-2）；首次进入首页或缓存过期才联网拉取；缓存有效时直接返回，避免每次进首页都请求。进程内内存缓存即可（Q-7）。缓存命中但在后台静默刷新（P2，stale-while-revalidate）。
- **失败回退判定（按板块独立）**：出现以下任一即视为该板块失败 → **该板块**回退到 `recommendData.ts` 的预置 `tracks`，其余板块不受影响：HTTP 非 200、请求超时、JSON 解析异常、`tracks.length === 0`。失败板块**不写入新缓存**（保留旧缓存；无旧缓存则本次用预置数据），并写中文 warn 日志；不弹错、不阻塞首页渲染。
- **播放链路不变**：点击曲目仍走现有 `recommendSearchQuery(item)` → `api.source.search(query)`（聚合检索）→ `api.source.resolve` → `play({...song, remoteUrl}, [song])` 的单曲播放语义；榜单只提供「歌名 + 歌手」身份信息，不提供易失效的直链。

**验收标准**

- AC-1.1 联网正常时，四个板块均展示真实榜单曲目（歌名 + 歌手），且至少「飙升榜/热歌榜」中出现实测曲目（如「伞 - 江辰」），QQ 榜（topid=26）出现实测曲目（如「一眼万年 - 林俊杰」）。
- AC-1.2 四个板块分别来自网易云/QQ 的混合映射，非同一来源重复填充；每个板块曲目数 ≥ 预置数量（不少于 6 首）且不超过配置上限。
- AC-1.3 断网 / 任一榜单接口返回非 200 / 空数据时，对应板块自动回退预置数据，首页仍完整可交互、无未捕获异常、无错误弹窗。
- AC-1.4 首次进入首页触发一次联网拉取；30 分钟内再次进入/切换页面返回不重复请求（用请求计数或 mock 验证）；TTL 过期后重新拉取。
- AC-1.5 榜单请求在主进程完成，渲染层不出现跨域失败日志；IPC 走白名单 + `IpcResult` 包裹，异常有中文提示。
- AC-1.6 点击榜单曲目按现有单曲播放链路播放，队列不包含其他搜索结果（沿用上轮 `play` 单曲语义，AC-1 回归不破）。

#### REQ-2 我的曲库：单曲删除 + 清空（对应 US-3）

**变更点**

- **单曲删除（可见入口）**：`PlaybackPage.tsx` 的「我的曲库」Tab 给 `<SongList>` 传 `onRemove`，使每行出现删除按钮（复用 `SongList` 现有 `onRemove` 行内按钮 + `showContextMenu` 的右键删除 + `ConfirmDialog`）。删除调用 `useLibraryStore.removeSong(id)` → `api.library.remove` → `IPC.LIB_DELETE` → `db.deleteSong(id)`（**后端已存在**，本次只需接线可见入口）。
- **清空列表（新增）**：曲库 Tab 顶部（扫描条旁）新增「清空曲库」按钮（图标 + 文案，风格对齐队列 Tab 的「清空队列」）。新增 `libraryStore.clearAll()` → `api.library.clear()` → 新 IPC `LIB_CLEAR` → `DatabaseService.clearSongs()`（SQLite 与 JSON 双适配器均实现，只清 `songs` 表）。按钮在曲库为空时 `disabled`。
- **二次确认**：清空必须经 `ConfirmDialog`（复用组件），文案明确「将清空曲库中的全部歌曲，**不会删除磁盘文件**」。单曲删除沿用现有 `ConfirmDialog` 文案「磁盘文件不会被删除」。
- **删除语义（重要）**：无论单曲删除还是清空，**只从曲库移除记录，绝不删除磁盘音频文件**；不影响 `favorites` / `playlists` / `queue` / 播放历史（Q-6）。
- **当前歌保护**：被删除/清空的歌曲若正在播放，不打断当前播放（队列与 `current` 独立，沿用现有 `libraryStore.removeSong` 行为；清空不得调用 `playerStore.clearQueue()`）。

**验收标准**

- AC-2.1 「我的曲库」Tab 每行有删除按钮；点击后弹确认框，确认后该曲从列表与 SQLite/JSON 曲库消失。
- AC-2.2 曲库 Tab 有「清空曲库」按钮，空列表时禁用；点击弹二次确认，确认后曲库列表为空、持久化数据被清空。
- AC-2.3 删除与清空后，磁盘音频文件仍存在（文件存在性校验）；`favorites` / `playlists` / 播放队列 / 播放历史不受影响。
- AC-2.4 删除正在播放的歌曲或清空曲库时，播放不中断、队列不被清空。
- AC-2.5 `clearSongs` 双适配器（SQLite / JSON）均有实现与单测；`LIB_CLEAR` 走白名单 + `IpcResult`；现有 350 测试中曲库相关断言回归通过。

#### REQ-3 歌词检索按钮常驻 + 自动超时缩短 + 同步修正（对应 US-4 / US-5）

**变更点**

- **按钮常驻**：`LyricView.tsx` 将「检索歌词」按钮从 `lines.length === 0` 的空态分支移到常驻位置（内嵌歌词区顶部右侧信息栏 `aside` 区域，紧邻「来源」标签；桌面歌词窗保持无按钮，沿用其独立形态）。
  - 无歌词时按钮文案「联网检索歌词」；有歌词时文案「重新检索歌词」（或「刷新歌词」），图标 `Search`。
  - **强制重检索语义**：点击一律调用 `searchLyricOnline(current)` → `api.lyric.search` → `IPC.LYRIC_SEARCH` → `LyricService.searchOnline`，该方法**忽略缓存**直接联网并覆盖按 songId 与身份键的双写缓存；成功后 `setLyric` 覆盖当前歌词，桌面歌词窗随下一次 `pushState` 收到新行。检索中禁用按钮并显示 loading，结束 Toast 反馈（沿用现有 `searchLyricOnline` 行为）。

- **自动检索超时缩短（区分自动/手动两套预算）**：`LyricService.ts` 的 `LYRIC_SOURCE_TIMEOUTS`（现为 netease 7000 / lrclib 8000，Q-3）改为两套 profile：
  - 自动路径 `getForSong`（切歌自动拉取）：netease **≤ 4000ms**，超时即降级/返回 none（不在自动路径等待国外 lrclib 的长预算）；
  - 手动路径 `searchOnline`（按钮触发）：保留较宽预算（netease 7000 / lrclib 8000）以保证命中率。
  - 目标：切歌到无歌词歌曲时，自动检索 UI 无歌词状态的呈现延迟显著下降（从最坏约 15s 降到 ≤ 约 4s）。

- **同步修正（可验证标准）**：
  - **「同步」定义**：在播放时间 `t`（秒）、歌词偏移 `offsetMs`（正数=歌词提前）下，当前高亮行索引 = 满足 `lines[i].time ≤ t + offsetMs/1000` 的最大 `i`；下一行时间严格大于该值。内嵌歌词（`LyricView` 用 `useLyricStore.currentIndex`）与桌面歌词（`LyricView` 用推送的 `currentIndex`）必须得出**同一个索引**。
  - **单一进度源**：`useLyrics.ts` 计算 `currentIndex` 用 `playerStore.progress`；`useAudioPlayer.ts` 的 `pushLyricState` 当前推送 `progress: audio.currentTime` 与 `currentIndex: lyricState.currentIndex`——两者来源不一致是潜在偏差源。要求统一：高亮索引基于同一播放进度计算（建议推送时以 `audio.currentTime` 与当前歌词重新计算索引，或让 `findLyricIndex` 成为唯一入口），消除双源偏差；`offsetMs` 正负语义在两处保持一致（沿用 `findLyricIndex` 的 `target = time + offsetMs/1000`）。
  - **可验证**：`findLyricIndex` 纯函数对「首行前 / 行内 / 行边界 / 末行后 / 有正负 offset」五类用例断言通过；内嵌与桌面歌词在相同 `t/offsetMs` 下高亮同一行；拖动进度条后 ≤ 300ms 内高亮切到正确行（150ms 推送节流 + timeupdate 频率）；强制重检索新歌词按当前进度立即重算高亮。

**验收标准**

- AC-3.1 有歌词时内嵌歌词区常驻可见「重新检索歌词」按钮，无歌词时显示「联网检索歌词」；点击均触发联网检索并显示 loading + Toast。
- AC-3.2 有歌词时点击按钮，新结果覆盖旧歌词（store 与双写缓存均更新），桌面歌词窗在 ≤ 300ms 内显示新歌词；检索失败保留原歌词不清空。
- AC-3.3 自动检索超时按 profile 生效：自动路径最坏 ≤ 约 4s 返回，手动路径保留 7s/8s 预算；有纯函数/超时单测覆盖。
- AC-3.4 给定 (lines, t, offsetMs)，内嵌与桌面歌词高亮同一行，且符合「同步」定义；`findLyricIndex` 五类用例单测通过。
- AC-3.5 拖进度条 / seek 后 ≤ 300ms 高亮切到正确行；正负 offset 下高亮方向正确（正数提前）。
- AC-3.6 桌面歌词窗形态不变（无检索按钮）、推送节流仍生效；上轮歌词相关测试回归通过。

### P1 — Should have

#### REQ-4 在线音乐页支持歌词检索（对应 US-6）

**变更点**

- 在 `OnlineSourcesPage.tsx` 顶部搜索条右侧新增「检索当前歌词」按钮（图标 + 文案），入口位置为**当前播放歌曲**的歌词检索：点击取 `usePlayerStore.current`，调用 `searchLyricOnline(current)`（复用 `IPC.LYRIC_SEARCH` 同一链路），Toast 反馈。
- 无当前播放歌曲时按钮 `disabled`（tooltip「请先播放一首歌曲」）；检索中禁用并显示 loading。
- 与首页右侧 `LyricView` 常驻按钮**共用同一 `searchLyricOnline` 实现**，不新增 IPC、不复制检索逻辑。

**验收标准**

- AC-4.1 「在线音乐」页顶部可见「检索当前歌词」按钮；切到各音源 Tab 仍可见（位于搜索条区，非 Tab 内部）。
- AC-4.2 有当前歌曲时点击触发 `LYRIC_SEARCH` 并更新歌词，Toast 提示成功/失败；无当前歌曲时按钮禁用。
- AC-4.3 检索链路与首页按钮一致（共用 `searchLyricOnline`），无重复实现；在线页检索结果同步反映到右侧歌词区与桌面歌词窗。

#### REQ-5 抖音热门随机播放（对应 US-7）

**变更点**

- **独立入口**：在 `RecommendPage.tsx` 顶部标题栏右侧新增「抖音热门随机播放」按钮（独立按钮，不改侧栏导航、不改播放模式）。**不改** `playerStore.mode`（保持用户原 `sequence/single-loop/list-loop/random` 设置）。
- **内容池获取**：点击后经新增 IPC（如 `RECOMMEND_DOUYIN_HOT`）在主进程调用 `SourceManager.search('抖音热门歌曲', 'douyin')`（可追加 1–2 个关键词如「抖音热歌」「抖音神曲」合并池），复用 `DouyinSource.search` 的公开搜索页解析；按 `douyinId/id` 去重；**上限 20 首**（Q-5）。不使用被风控的热搜接口。
- **随机策略**：对池做 Fisher–Yates 洗牌后 `playQueue(shuffled, 0)` 从队首顺序播放；**不改** `playerStore.mode`（洗牌即随机性来源，独立于现有「随机模式」）。按钮点击期间 loading + 禁用，避免重复触发。
- **异常降级**：抖音源被用户禁用 → Toast 提示去设置启用；检索返回空 / 触发风控 → Toast 中文提示、不打断当前播放、不修改队列；解析失败沿用现有中文提示规范。
- **播放链路**：`playQueue` 里的抖音曲 `remoteUrl` 为空，由 `useAudioPlayer` 切歌 effect 按 `douyinId` 走 `api.source.resolve` 拉真实音频（按现有机制，无需预解析整池）。

**验收标准**

- AC-5.1 「推荐音乐」页顶部有独立「抖音热门随机播放」按钮；点击后检索抖音热歌并播放，队列为洗牌后的池（≤ 20 首、按 douyinId/id 去重）。
- AC-5.2 点击前后 `playerStore.mode` 不变；播放顺序由洗牌决定（有单测覆盖洗牌函数与「不改 mode」断言）。
- AC-5.3 抖音源禁用 / 空结果 / 风控时给出中文 Toast，当前播放与队列不被破坏；无未捕获异常。
- AC-5.4 内容池来自关键词检索抖音源，未调用抖音热搜接口、未伪造签名（代码走 `SourceManager.search(keyword,'douyin')`）。
- AC-5.5 主进程抓取经 IPC 白名单 + `IpcResult`，渲染层无跨域失败。

### P2 — Nice to have（可选，不阻塞发布）

- REQ-1b 榜单「强制刷新」按钮（清缓存并立即重拉）。
- REQ-1c 榜单启用 stale-while-revalidate：命中缓存先渲染旧数据、后台静默刷新。
- REQ-1d 曲目来源标签（如「网易云·热歌榜」/「QQ·巅峰榜」）展示在榜单行。
- REQ-5b 抖音随机数量上限做成设置项（默认 20）。

---

## 5. UI 设计草稿

- **推荐音乐页**：顶部标题栏右新增「抖音热门随机播放」按钮；四个板块沿用现有卡片 + 列表布局，数据来自真实榜单（失败显示预置数据并可加「来源」caption，P2）。
- **播放列表页 · 我的曲库 Tab**：扫描条右侧新增「清空曲库」按钮（对齐队列 Tab 的「清空队列」）；列表每行新增删除按钮（复用 `SongList.onRemove`）。
- **内嵌歌词区（右侧 aside）**：顶部右侧信息栏常驻「联网检索歌词 / 重新检索歌词」按钮，紧邻「来源」标签；检索中显示 loading。
- **在线音乐页**：顶部搜索条右端新增「检索当前歌词」按钮。

---

## 6. 受影响代码面（供架构/开发快速定位）

| 需求 | 新增 | 修改 |
|---|---|---|
| REQ-1 | `src/main/services/RankingService.ts`；榜单配置（含 id/topid 映射）；IPC `RECOMMEND_GET_RANKINGS` 通道 + handler | `src/shared/types/ipc.ts`（通道 + `ElectronAPI` + 结果类型）、`src/preload/index.ts`、`src/renderer/src/api/index.ts`、`src/renderer/src/pages/RecommendPage.tsx`、`src/renderer/src/utils/recommendData.ts`（保留预置作回退）、`src/main/ipc/index.ts`、`src/main/index.ts`（注入 service） |
| REQ-2 | IPC `LIB_CLEAR` 通道 + handler；`DatabaseService.clearSongs()`（双适配器） | `src/renderer/src/pages/PlaybackPage.tsx`、`src/renderer/src/store/libraryStore.ts`（`clearAll`）、`src/renderer/src/api/index.ts`、`src/shared/types/ipc.ts`、`src/preload/index.ts`、`src/main/ipc/libraryHandlers.ts`、`src/main/services/DatabaseService.ts`；复用 `components/common/ConfirmDialog.tsx` |
| REQ-3 | 自动/手动超时 profile；`findLyricIndex` 五类用例单测 | `src/renderer/src/components/lyric/LyricView.tsx`、`src/renderer/src/hooks/useLyrics.ts`、`src/main/services/LyricService.ts`、`src/renderer/src/hooks/useAudioPlayer.ts`、`src/renderer/src/utils/lrcParser.ts`（如需统一索引计算） |
| REQ-4 | —（复用 REQ-3 的 `searchLyricOnline`） | `src/renderer/src/pages/OnlineSourcesPage.tsx` |
| REQ-5 | IPC `RECOMMEND_DOUYIN_HOT` 通道 + handler；洗牌纯函数 + 单测 | `src/renderer/src/pages/RecommendPage.tsx`、`src/main/services/SourceManager.ts`（若需按关键词批量检索入口）、`src/shared/types/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/api/index.ts`、`src/main/ipc/index.ts` |
| 回归 | 新增测试：榜单解析/回退/缓存、clearSongs、findLyricIndex 五类、超时 profile、洗牌与 mode 不变 | 全量 `npm test` 保证 350 基线 + 新增用例全绿；`npm run typecheck` 通过 |

---

## 7. 待确认问题（Open Questions）

> 均已给 PM 建议作为默认决策，不阻塞架构开工；若主理人/用户另有裁决以裁决为准。

| ID | 问题 | PM 建议 |
|---|---|---|
| Q-1 | 四板块具体榜单 id/topid 如何分配（尤其怀旧/歌单分享）？ | 混合分配；网易云热歌/新歌榜用 `toplist/detail` 的 id（飙升榜 id `19723756` 已验证），QQ 用 `topid=26`（已验证）兜底；具体可在实现时按实测微调，配置化不硬编码于 UI。 |
| Q-2 | 榜单缓存 TTL 设多久？ | 30 分钟；进程内内存缓存，失败保留旧缓存。 |
| Q-3 | 缩短自动检索超时的具体值？ | 自动路径 netease ≤ 4s 且不自动等 lrclib；手动按钮保留 7s/8s 宽预算保证命中率。 |
| Q-4 | 「重新检索歌词」失败时如何处理旧歌词？ | 保留旧歌词，仅 Toast 提示失败（不清空、不写坏缓存）。 |
| Q-5 | 抖音随机播放池上限？用哪些关键词？ | 上限 20 首；关键词「抖音热门歌曲」为主，可补「抖音热歌」；去重后洗牌。 |
| Q-6 | 清空曲库是否连带清理收藏/歌单/队列/历史？ | **不连带**：只清 `songs` 表；收藏/歌单/历史是独立快照，保持不动。 |
| Q-7 | 榜单缓存是否跨启动持久化？ | 否，内存缓存即可；重启后首次进首页重新拉取，失败回退预置数据。 |
| Q-8 | 抖音随机入口放首页还是侧栏？ | 放「推荐音乐」页顶部标题栏右侧的独立按钮（默认首页可见，且不动侧栏导航结构）。 |

---

## 8. 交付与回归

- **范围**：REQ-1 ~ REQ-5（P0 + P1）一次性完成；P2 视时间顺带。
- **回归基线**：现有 40 files / 350 tests 全绿；新增测试覆盖榜单解析/回退/缓存、clearSongs 双适配器、`findLyricIndex` 五类、超时 profile、洗牌与 mode 不变、歌词检索入口共用链路。
- **检查项**：`npm test`、`npm run typecheck` 通过；手动验证榜单真实数据与断网回退、曲库删除/清空不删磁盘文件、歌词强制重检索与高亮同步、在线页歌词检索、抖音随机不改模式。
