# 系统架构设计 + 任务分解 —「无心播放器」推荐榜单 / 曲库管理 / 歌词同步 / 抖音随机（UPGRADE2）

> 文档性质：增量架构设计，基于 `docs/PRD-UPGRADE2.md`（5 项需求 REQ-1~5 + 8 个待确认问题的主理人最终裁决）。**不重写** `docs/ARCHITECTURE-UPGRADE.md`（上轮架构），仅描述本轮增量。
> 基线：Electron 28 + React 18 + TypeScript + MUI 5 + Tailwind 3 + zustand 4 + electron-store / better-sqlite3；沿用上轮技术栈，**零新增依赖**。
> 回归基线：现有 40 files / 350 tests 全绿；本轮新增用例一并全绿，`npm test` + `npm run typecheck` 通过。
> 本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 0. 设计总纲与裁决落地表

架构原则：**不引入新框架、不重写已交付能力**；所有升级以「复用既有基础设施 + 增量扩展」落地。下表为可直接复用的既有能力（均已逐行核对源码）：

| 既有能力 | 位置（源码实证） | 本轮如何复用 |
|---|---|---|
| `httpJson` / `httpRequest` / `httpText` | `src/main/utils/http.ts`：默认注入 `DEFAULT_USER_AGENT`、`timeoutMs` 中止、`SourceError` 归一化 | `RankingService` 抓取网易云/QQ 榜单直接复用，只追加 `Referer`；抖音搜索复用 `DouyinSource`（内部已用 `httpText`） |
| IPC 白名单 + `IpcResult` 包裹 | `src/shared/types/ipc.ts`（`IPC` 常量表 + `wrapIpc`/`ok`/`fail`）、`src/preload/index.ts`（`invoke`/`subscribe`）、`src/renderer/src/api/index.ts`（`unwrap`） | 3 个新通道一律进 `IPC` 表 + `ElectronAPI`，preload 只暴露白名单，handler 用 `wrapIpc`，api 层 `unwrap` |
| IPC 注册骨架 | `src/main/ipc/index.ts`（`registerAllIpcHandlers(deps)` + `IpcDeps`） | 新增 `registerRecommendHandlers` 一次注册；`RankingService` 由 `main/index.ts` 实例化后注入 |
| `SourceManager.search(keyword, sourceId?)` | `src/main/services/SourceManager.ts`：按 `sourceId` 定向、内部 `isEnabled` 过滤、`Promise.allSettled` 容错 | 抖音热歌池 = `sources.search('抖音热门歌曲', 'douyin')`，不改 `SourceManager` 契约 |
| `DouyinSource.search` | `src/main/sources/DouyinSource.ts`：公开搜索页解析、默认 `pageSize=20`、风控中文降级 | 内容池来自关键词检索，**不碰热搜接口、不伪造签名** |
| `findLyricIndex` 纯函数 | `src/renderer/src/utils/lrcParser.ts`：`target = time + offsetMs/1000`，正数=提前 | 作为内嵌歌词与桌面歌词**唯一索引计算入口** |
| `searchLyricOnline` 共享实现 | `src/renderer/src/hooks/useLyrics.ts`：调 `api.lyric.search` → 成功 `setLyric`、失败不覆盖 | 首页按钮与在线音乐页按钮共用，失败天然保留旧歌词（Q-4） |
| `LyricService.getForSong/searchOnline` | `src/main/services/LyricService.ts`：本地 lrc → 联网多源 → `saveBoth` 双写缓存 | 拆自动/手动超时 profile；`searchOnline` 已忽略缓存直连并覆盖 |
| `DatabaseService` 双适配器 | `src/main/services/DatabaseService.ts`：`StoreAdapter` 接口 + `SqliteAdapter`/`JsonAdapter` | 新增 `clearSongs()` 到接口与两适配器；收敛 `removeSong` 只动 songs 表 |
| `SongList.onRemove` + `ConfirmDialog` | `src/renderer/src/components/library/SongList.tsx`、`components/common/ConfirmDialog.tsx` | 曲库 Tab 传 `onRemove` 得行内删除按钮；清空用 `ConfirmDialog` 二次确认 |
| `AudioController` / `audioController.seek` | `src/renderer/src/hooks/useAudioPlayer.ts` | `pushLyricState` 内基于 `audio.currentTime` 重算索引；`seek` 强制推送 |
| `playerStore.playQueue` | `src/renderer/src/store/playerStore.ts`：`playQueue(queue, index)` 不改 `mode` | 抖音洗牌池直接 `playQueue(pool, 0)`，`mode` 天然不变 |

主理人 8 项裁决落地（**优先级高于 PRD 中 PM 建议**）：

| ID | 裁决 | 落地位置 |
|---|---|---|
| Q-1 | 四板块榜单映射配置化（网易云热歌/新歌榜 + QQ `topid=26` 兜底），id 集中一处便于调整 | `src/shared/config/rankings.ts` 的 `RANKING_SOURCE_CONFIG`（唯一配置源） |
| Q-2 | 榜单缓存 TTL 30 分钟，内存缓存，失败保留旧缓存 | `RankingService` 实例字段 `Map<sectionId, {tracks, fetchedAt}>` + `RANKING_CACHE_TTL_MS` |
| Q-3 | 自动检索 netease ≤4s、不自动等 LRCLIB；手动保留 7s/8s | `LyricService` 的 `LYRIC_TIMEOUT_PROFILES.auto/manual` |
| Q-4 | 重检索失败保留旧歌词 | `searchLyricOnline` 失败分支不 `setLyric`（源码已满足），UI 层 Toast 提示 |
| Q-5 | 抖音池上限 20、关键词「抖音热门歌曲」 | `recommendHandlers` 的 `DOUYIN_HOT_KEYWORDS` + `buildDouyinHotPool(..., 20)` |
| Q-6 | 清空曲库只清 songs 表，不删磁盘文件、不动收藏/歌单/队列/历史 | `DatabaseService.clearSongs()` + 收敛 `removeSong` 只 `DELETE FROM songs` |
| Q-7 | 榜单缓存不跨启动持久化（纯内存） | `RankingService` 内存 `Map`，无落盘、无 electron-store |
| Q-8 | 抖音随机入口在推荐页顶部独立按钮，不改 `playerStore.mode` | `RecommendPage` 顶部按钮 → `playQueue(pool, 0)`，不触碰 `setMode` |

---

## Part A — 系统设计

### 1. 实现方案与框架选型

#### 1.1 技术栈（沿用，零新增框架/依赖）

Electron 28（多 `BrowserWindow` + contextIsolation 白名单 IPC）、React 18、TypeScript、MUI 5、Tailwind 3、zustand 4、Node `fetch`（经 `src/main/utils/http.ts` 封装）、electron-store / better-sqlite3（双适配器持久化）。**依赖包：无新增**（详见第 6 节）。

#### 1.2 五大技术难点与决策

**难点一：榜单抓取放主进程 + 配置化映射 + 按板块独立失败回退（REQ-1）**

- **为何放主进程**：渲染页 origin 为 `file://`（打包）或 `http://localhost:5173`（开发），浏览器直连 `music.163.com` / `c.y.qq.com` 必跨域失败。主进程 `httpJson` 用 Node `fetch`（天然无 CORS）并统一注入 UA，经新增 IPC `RECOMMEND_GET_RANKINGS` 回传渲染层。渲染层不出现跨域日志（AC-1.5）。
- **配置化映射（Q-1）**：`src/shared/config/rankings.ts` 的 `RANKING_SOURCE_CONFIG` 是**唯一配置源**，四板块各自映射：
  - `hot` 热门金曲榜 → 网易云 `playlist/detail?id=19723756`（飙升榜，主理人实测 200，含「伞 - 江辰」）
  - `new` 新歌榜 → 网易云 `playlist/detail?id=3779629`（新歌榜，实现时按实测微调）
  - `classic` 怀旧歌曲专区 → QQ `fcg_v8_toplist_cp?topid=26`（已验证，含「一眼万年 - 林俊杰」）
  - `playlists` 热门歌单分享 → QQ `topid=26`（兜底，实现时可按实测换其它 topid）
  - 请求头：网易云 `Referer: https://music.163.com/`；QQ `Referer: https://y.qq.com/`（主理人实测）+ UA 由 `http.ts` 默认注入。
- **解析**：网易云读 `result.tracks[]` 的 `name` + `artists[0].name`；QQ 读 `songlist[].data.songname` + `singer[0].name`。统一映射为 `RecommendTrack{id,title,artist}`，`id` 用 `板块id-序号` 生成，保证稳定唯一。曲目只取身份信息，**不提供直链**。
- **缓存（Q-2/Q-7）**：`Map<sectionId, {tracks, fetchedAt}>`，TTL 30min，纯内存。首次进入/过期才联网；命中直接返回；失败**保留旧缓存**。不提供 stale-while-revalidate（P2，见 T05）。
- **失败判定（按板块独立）**：HTTP 非 200（`httpJson` 抛 `SourceError`）、超时、`JSON` 解析异常、`tracks.length===0` 任一命中 → **该板块**回退 `PRESET_SECTIONS` 预置数据，其余板块不受影响；写中文 `warn` 日志，不弹错、不阻塞首页；失败板块**不写入新缓存**（保留旧缓存，无旧缓存则用预置）。
- **播放链路不变**：点击曲目仍走 `recommendSearchQuery(item)` → `api.source.search(query)` → `api.source.resolve` → `play({...song, remoteUrl}, [song])` 单曲语义（AC-1.6）。

**难点二：曲库删除/清空只动 songs 表（REQ-2 / Q-6）**

- **关键源码事实**：现有 `SqliteAdapter.removeSong` 会级联删除 `playlist_songs` / `favorites` / `lyric_cache`，`JsonAdapter.removeSong` 也会清理 playlists/favorites/lyricCache。这与 Q-6「独立快照保持不动」和 AC-2.3「删除后 favorites/playlists 不受影响」**冲突**，本轮必须收敛。
- **决策**：
  - `StoreAdapter` 接口新增 `clearSongs(): void`；`SqliteAdapter` 实现 `DELETE FROM songs`，`JsonAdapter` 实现 `data.songs = []`。**只清 songs 表**，不碰磁盘文件、`favorites`、`playlists`、`lyric_cache`、`queue_state`、`history`。
  - **修改** `SqliteAdapter.removeSong` / `JsonAdapter.removeSong` 为只删 songs 表对应记录（移除级联删除），使单曲删除同样满足 Q-6；`DatabaseService.deleteSong` 门面无需改签名。
  - `libraryStore.removeSong` 现有实现只做本地过滤，保持不变；新增 `clearAll()` → `api.library.clear()` → `IPC.LIB_CLEAR` → `db.clearSongs()`。
- **UI 接线**：`PlaybackPage` 曲库 Tab 给 `SongList` 传 `onRemove`（得到行内删除按钮，复用播放队列已用的 `onRemove` mode），并在 `PlaybackPage` 层用 `ConfirmDialog` 做行内删除二次确认；新增「清空曲库」按钮（空列表 `disabled`），确认文案明确「**不会删除磁盘文件**」。当前播放歌曲不打断（不调 `playerStore.clearQueue()`，AC-2.4）。
- **回归风险提示**：改 `removeSong` 语义可能影响依赖级联删除的旧用例；工程师须跑全量 350 测试，若有断言级联删除的用例，以 Q-6 为准调整预期并在回归报告标注。

**难点三：歌词同步单一进度源 + 统一索引入口（REQ-3）**

- **偏差根因（源码实证）**：`useLyrics` 用 `playerStore.progress` 经 `findLyricIndex` 算 `currentIndex`；`useAudioPlayer.pushLyricState` 推给桌面歌词窗的 `progress` 是 `audio.currentTime`，而 `currentIndex` 却读 `lyricState.currentIndex`（上一次 React effect 的结果）。seek 时 `audio.currentTime` 已变、`lyricState.currentIndex` 还是旧值 → 桌面歌词高亮滞后；这是「双源」偏差。
- **统一策略（单一进度源 + 唯一入口）**：
  - **进度真值** = `audio.currentTime`（`HTMLAudioElement`）；`playerStore.progress` 是它的镜像（`onTimeUpdate` 与 `seek` 时写入）。
  - **唯一索引入口** = `findLyricIndex(lines, t, offsetMs)`，语义 `target = t + offsetMs/1000`，`offsetMs` 正数=歌词提前；内嵌与桌面**都基于同一时刻的进度镜像**调用它，得出同一索引。
  - `pushLyricState` 内**用 `audio.currentTime` 重新计算** `currentIndex`（不再直接读 `lyricState.currentIndex`），推送 `{lines, currentIndex, progress: audio.currentTime}`，并同步写回 `useLyricStore.setCurrentIndex`，使内嵌歌词与桌面歌词一致。
  - `findLyricIndex` 作为唯一入口保持纯函数，五类用例单测（首行前/行内/行边界/末行后/正负 offset）。
- **seek ≤300ms**：`pushLyricState(force = false)` 增加 `force` 参数；`audioController.seek` 在 `audio.currentTime = time` 后调用 `pushLyricState(true)` 绕过 150ms 节流立即推送；常规 `timeupdate` 仍 150ms 节流。端到端 < 300ms（AC-3.5）。
- **强制重检索覆盖 + 失败保留（Q-4）**：`LyricService.searchOnline` 忽略缓存直连并 `saveBoth` 双写覆盖；`searchLyricOnline` 成功 `setLyric`（`currentIndex` 归 -1，由 `useLyrics` 的 `[progress, lyric]` effect 立即按当前进度重算；桌面歌词下次 `pushState` ≤150ms 内拿到新行），失败不 `setLyric` 保留旧歌词，仅 Toast。

**难点四：自动/手动双超时 profile（REQ-3 / Q-3）**

- `LYRIC_SOURCE_TIMEOUTS`（现 netease 7000 / lrclib 8000）拆为：
  - `LYRIC_TIMEOUT_PROFILES.auto = { netease: 4000, lrclib: 4000, allowLrclib: false }`
  - `LYRIC_TIMEOUT_PROFILES.manual = { netease: 7000, lrclib: 8000, allowLrclib: true }`
  - 保留 `LYRIC_SOURCE_TIMEOUTS = LYRIC_TIMEOUT_PROFILES.manual` 导出别名兼容现有测试。
- `fetchNetease(song, trackName, budgetMs)` / `fetchLrclib(..., budgetMs)` 参数化预算（现有 deadline 共享机制沿用）。
- `getForSong(song)` 用 `auto`：netease 4s 内失败直接返回 `none`，**不自动等国外 LRCLIB** → 切歌到无歌词歌最坏 ~4s；`searchOnline(song)` 用 `manual`：保留 7/8s 保证命中率。
- 纯函数/超时单测覆盖 profile 选择与最坏耗时上界（AC-3.3）。

**难点五：抖音热歌成池 + Fisher-Yates 洗牌 + 不改 mode（REQ-5）**

- **入口**：`RecommendPage` 标题栏右侧独立按钮，点击调 `api.recommend.getDouyinHot()`（IPC `RECOMMEND_DOUYIN_HOT`）。
- **主进程成池**：handler 调 `sources.search('抖音热门歌曲', 'douyin')`（可追加「抖音热歌」合并扩池），复用 `DouyinSource.search` 公开搜索页解析；按 `douyinId || id` 去重；上限 20（Q-5）。
- **禁用检测**：`SourceManager.search` 对禁用源返回空、无法区分「禁用」与「空结果」；handler 先查 `sources.list()` 中 `douyin.enabled` 与 `getSource('douyin')?.isEnabled()`，禁用则抛中文错误「抖音音源已禁用，请在设置中启用后重试」。
- **洗牌**：`src/shared/utils/shuffle.ts` 的 `shuffleSongs` 用 Fisher-Yates（纯函数，单测覆盖分布与不改原数组）；`src/shared/utils/douyinHot.ts` 的 `buildDouyinHotPool` = 去重 + 上限 + 洗牌，返回洗牌后的池。渲染层 `playQueue(shuffled, 0)` 从队首顺序播放，**不触碰 `setMode`**（洗牌即随机性来源）。
- **异常降级**：空结果/风控/解析失败 → `wrapIpc` 中文错误 → UI Toast，不打断当前播放、不修改队列；按钮点击期间 loading + 禁用防重复。抖音曲 `remoteUrl` 为空，由 `useAudioPlayer` 切歌 effect 按 `douyinId` 走 `api.source.resolve` 拉真实流（现有机制，无需预解析整池）。

#### 1.3 架构模式

- 主进程：服务层（`RankingService` 新增）+ IPC handler 层（`recommendHandlers.ts` 新增，含榜单与抖音两通道）+ 既有 services 注入。
- 渲染进程：页面层（`RecommendPage` / `PlaybackPage` / `OnlineSourcesPage` / `LyricView`）+ hooks（`useLyrics` / `useAudioPlayer`）+ store（`libraryStore` / `playerStore` / `lyricStore`）+ api 封装（`api.recommend.*` / `api.library.clear`）。
- 数据流：榜单/抖音热歌 **主进程抓取 → IPC → 渲染层**；曲库操作 **渲染层 → IPC → 双适配器持久化**；歌词进度 **audio 元素 → 双歌词视图统一索引**。

---

### 2. 文件清单（相对路径 + 新增/修改 + 职责）

#### 2.1 新增文件

| 路径 | 职责 | 覆盖需求 |
|---|---|---|
| `src/shared/config/rankings.ts` | **榜单配置唯一源**：`RecommendTrack`/`RecommendSection` 类型、`RANKING_SOURCE_CONFIG`（四板块 provider/listId/topid/limit/referer）、`PRESET_SECTIONS`（四板块预置 tracks，作回退）、`RANKING_CACHE_TTL_MS` | REQ-1 |
| `src/shared/utils/shuffle.ts` | `shuffleSongs<T>(items): T[]` Fisher-Yates 洗牌纯函数（不改原数组） | REQ-5 |
| `src/shared/utils/douyinHot.ts` | `buildDouyinHotPool(songs, limit)`：按 `douyinId\|\|id` 去重 + 上限 + 洗牌；`DOUYIN_HOT_KEYWORDS` 常量 | REQ-5 |
| `src/main/services/RankingService.ts` | 榜单抓取/解析/内存缓存(TTL 30min)/按板块失败回退；`getRankings(): RecommendSection[]` | REQ-1 |
| `src/main/ipc/recommendHandlers.ts` | `RECOMMEND_GET_RANKINGS`（调 RankingService）+ `RECOMMEND_DOUYIN_HOT`（调 SourceManager + 纯函数 + 禁用检测）两 handler | REQ-1/REQ-5 |
| `src/renderer/src/__tests__/upgrade2-ranking.test.ts` | 榜单解析（网易云/QQ）、失败回退、缓存 TTL、配置完整性 | REQ-1 |
| `src/renderer/src/__tests__/upgrade2-douyin-hot.test.ts` | 洗牌纯函数、去重/上限、不改 mode 断言 | REQ-5 |
| `src/renderer/src/__tests__/upgrade2-library.test.ts` | `clearSongs` 双适配器只清 songs、`removeSong` 不级联、clearAll 流程 | REQ-2 |
| `src/renderer/src/__tests__/upgrade2-lyric-sync.test.ts` | `findLyricIndex` 五类用例、超时 profile、seek 强制推送、失败保留旧歌词 | REQ-3/REQ-4 |

#### 2.2 修改文件

| 路径 | 改动要点 | 覆盖需求 |
|---|---|---|
| `src/shared/types/ipc.ts` | 新增 `IPC.RECOMMEND_GET_RANKINGS`、`IPC.RECOMMEND_DOUYIN_HOT`、`IPC.LIB_CLEAR`；`ElectronAPI.recommend.*`、`ElectronAPI.library.clear`；从 `@shared/config/rankings` 引 `RecommendSection` | REQ-1/2/5 |
| `src/preload/index.ts` | 暴露 `recommend.getRankings/getDouyinHot`、`library.clear`（走白名单 `invoke`） | REQ-1/2/5 |
| `src/renderer/src/api/index.ts` | 新增 `api.recommend.getRankings/getDouyinHot`、`api.library.clear`（统一 `unwrap`） | REQ-1/2/5 |
| `src/main/ipc/index.ts` | `IpcDeps` 加 `ranking: RankingService`；注册 `registerRecommendHandlers({ ranking, sources })` | REQ-1/5 |
| `src/main/index.ts` | 实例化 `new RankingService()`，注入 `registerAllIpcHandlers` 的 `ranking` 字段 | REQ-1 |
| `src/renderer/src/utils/recommendData.ts` | `RecommendTrack`/`RecommendSection` 改为从 `@shared/config/rankings` re-export；`RECOMMEND_SECTIONS = PRESET_SECTIONS`；保留 `recommendSearchQuery`（现有测试/引用零改动） | REQ-1 |
| `src/renderer/src/pages/RecommendPage.tsx` | 挂载拉 `api.recommend.getRankings()` 渲染四板块（失败自动回退已在主进程完成）；顶部新增「抖音热门随机播放」按钮 + loading；播放链路不变 | REQ-1/REQ-5 |
| `src/main/services/DatabaseService.ts` | `StoreAdapter` 接口加 `clearSongs()`；两适配器实现；`DatabaseService.clearSongs()` 门面；`removeSong` 收敛为只删 songs 表 | REQ-2 |
| `src/main/ipc/libraryHandlers.ts` | 新增 `IPC.LIB_CLEAR` handler → `db.clearSongs()` + 中文日志 | REQ-2 |
| `src/renderer/src/store/libraryStore.ts` | 新增 `clearAll()` → `api.library.clear()` + 本地 `songs` 清空 | REQ-2 |
| `src/renderer/src/pages/PlaybackPage.tsx` | 曲库 Tab 传 `SongList.onRemove` + 行内删除二次确认；新增「清空曲库」按钮 + `ConfirmDialog` | REQ-2 |
| `src/main/services/LyricService.ts` | 新增 `LYRIC_TIMEOUT_PROFILES.auto/manual`、`LYRIC_SOURCE_TIMEOUTS` 别名；`fetchNetease/fetchLrclib/fetchOnline` 参数化预算；`getForSong` 用 auto、`searchOnline` 用 manual | REQ-3 |
| `src/renderer/src/hooks/useLyrics.ts` | 保持 `findLyricIndex` 唯一入口与失败保留旧歌词；`searchLyricOnline` 注释固化 Q-4 语义 | REQ-3/REQ-4 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | `pushLyricState(force)` 基于 `audio.currentTime` 重算索引并写回 store；`seek` 调 `pushLyricState(true)` | REQ-3 |
| `src/renderer/src/components/lyric/LyricView.tsx` | 检索按钮从空态移到常驻顶部右侧（紧邻「来源」），有/无歌词切换文案；`desktop` 时仍无按钮 | REQ-3 |
| `src/renderer/src/pages/OnlineSourcesPage.tsx` | 顶部搜索条右侧「检索当前歌词」按钮，取 `current`，复用 `searchLyricOnline`，无当前歌曲 `disabled` + tooltip | REQ-4 |

---

### 3. 数据结构与接口

#### 3.1 类图（Mermaid classDiagram）

```mermaid
classDiagram
    class RecommendTrack {
        +id: string
        +title: string
        +artist: string
    }
    class RecommendSection {
        +id: string
        +title: string
        +description: string
        +tracks: RecommendTrack[]
        +source?: "netease"|"qq"|"preset"
    }
    class RankingSourceConfig {
        <<module>>
        +RANKING_SOURCE_CONFIG: Record~string, SourceConfig~
        +PRESET_SECTIONS: RecommendSection[]
        +RANKING_CACHE_TTL_MS: number
    }
    class CachedRanking {
        -tracks: RecommendTrack[]
        -fetchedAt: number
    }
    class RankingService {
        -cache: Map~string, CachedRanking~
        -config: typeof RANKING_SOURCE_CONFIG
        +getRankings(): RecommendSection[]
        -getSection(id, config): RecommendTrack[]
        -parseNetease(payload): RecommendTrack[]
        -parseQq(payload): RecommendTrack[]
        -fetchWithFallback(id, config): RecommendTrack[]
    }
    class DouyinHotUtil {
        <<module>>
        +DOUYIN_HOT_KEYWORDS: string[]
        +buildDouyinHotPool(songs, limit): Song[]
    }
    class ShuffleUtil {
        <<module>>
        +shuffleSongs(items) T[]
    }
    class SourceManager {
        +search(keyword, sourceId?) Song[]
        +list(): SourceDescriptor[]
        +getSource(id): MusicSource
    }
    class IPC {
        <<module>>
        +IPC: Record~string,string~
        +wrapIpc(fn) IpcResult
        +ElectronAPI.recommend: RecommendApi
    }
    class RecommendApi {
        +getRankings(): Promise~IpcResult~
        +getDouyinHot(): Promise~IpcResult~
    }
    class LibraryStore {
        +songs: Song[]
        +removeSong(id) Promise
        +clearAll() Promise
    }
    class StoreAdapter {
        <<interface>>
        +getSongs() Song[]
        +removeSong(id) void
        +clearSongs() void
    }
    class SqliteAdapter {
        +removeSong(id) void
        +clearSongs() void
    }
    class JsonAdapter {
        +removeSong(id) void
        +clearSongs() void
    }
    class DatabaseService {
        -adapter: StoreAdapter
        +deleteSong(id) void
        +clearSongs() void
    }
    class LyricService {
        +getForSong(song) Promise~Lyric~
        +searchOnline(song) Promise~Lyric~
        -fetchOnline(song, profile) Promise~Lyric~
        -fetchNetease(song, name, budget) Promise~Lyric~
        -fetchLrclib(song, name, budget) Promise~Lyric~
    }
    class LyricTimeoutProfiles {
        <<module>>
        +LYRIC_TIMEOUT_PROFILES: {auto, manual}
        +LYRIC_SOURCE_TIMEOUTS: {netease, lrclib}
    }
    class useLyrics {
        <<module>>
        +searchLyricOnline(song) Promise~boolean~
        +useLyrics() void
    }
    class LrcParser {
        <<module>>
        +findLyricIndex(lines, time, offsetMs) number
    }
    class AudioController {
        +seek(time) void
        +pushLyricState(force) void
    }
    class LyricView {
        +onSearch() Promise
        +desktop: boolean
    }
    class PlayerStore {
        +mode: PlayMode
        +playQueue(queue, index) void
    }

    RankingService --> RecommendSection : returns
    RankingService --> RecommendTrack : parses
    RankingService --> CachedRanking : caches
    RankingService ..> RankingSourceConfig : reads config
    RankingService ..> IPC : via getRankings handler
    DouyinHotUtil --> ShuffleUtil : shuffles
    DouyinHotUtil ..> SourceManager : consumes search result
    IPC --> RecommendApi : exposes
    RecommendApi ..> RankingService : RECOMMEND_GET_RANKINGS
    RecommendApi ..> DouyinHotUtil : RECOMMEND_DOUYIN_HOT
    LibraryStore ..> IPC : clear
    DatabaseService --> StoreAdapter : delegates
    StoreAdapter <|.. SqliteAdapter
    StoreAdapter <|.. JsonAdapter
    DatabaseService ..> LibraryStore : via LIB_CLEAR
    LyricService ..> LyricTimeoutProfiles : uses profile
    LyricService ..> useLyrics : serves
    useLyrics --> LrcParser : findLyricIndex
    AudioController --> LrcParser : findLyricIndex (same input)
    AudioController ..> LyricView : pushState currentIndex
    PlayerStore ..> DouyinHotUtil : playQueue(pool,0), mode unchanged
```

> 独立 Mermaid 源文件：`docs/class-diagram-upgrade2.mermaid`。

#### 3.2 关键接口签名（TypeScript）

```ts
// ---- shared/config/rankings.ts（新增，唯一配置源）----
export interface RecommendTrack { id: string; title: string; artist: string }
export interface RecommendSection {
  id: string; title: string; description: string;
  tracks: RecommendTrack[];
  source?: 'netease' | 'qq' | 'preset';   // P2 展示用
}
export type RankingProvider = 'netease' | 'qq';
export interface SourceConfig {
  provider: RankingProvider;
  listId: number;         // 网易云 playlist id 或 QQ topid
  limit: number;          // 每板块曲目上限
  referer: string;        // 请求头 Referer
}
export const RANKING_SOURCE_CONFIG: Record<string, SourceConfig> = {
  hot:      { provider: 'netease', listId: 19723756, limit: 20, referer: 'https://music.163.com/' },
  new:      { provider: 'netease', listId: 3779629,  limit: 20, referer: 'https://music.163.com/' },
  classic:  { provider: 'qq',      listId: 26,       limit: 20, referer: 'https://y.qq.com/' },
  playlists:{ provider: 'qq',      listId: 26,       limit: 20, referer: 'https://y.qq.com/' },
};
export const RANKING_CACHE_TTL_MS = 30 * 60 * 1000;   // Q-2
export const PRESET_SECTIONS: RecommendSection[] = [ /* 四板块预置 tracks，来源 recommendData 原有数据 */ ];

// ---- shared/types/ipc.ts（新增通道与 API）----
export const IPC = {
  // ...现有
  RECOMMEND_GET_RANKINGS: 'recommend:get-rankings',  // invoke → RecommendSection[]
  RECOMMEND_DOUYIN_HOT: 'recommend:douyin-hot',      // invoke → Song[]
  LIB_CLEAR: 'library:clear',                        // invoke → void
} as const;

export interface ElectronAPI {
  // ...现有
  recommend: {
    getRankings: () => Promise<IpcResult<RecommendSection[]>>;
    getDouyinHot: () => Promise<IpcResult<Song[]>>;
  };
  library: {
    // ...现有
    clear: () => Promise<IpcResult<void>>;
  };
}

// ---- renderer/src/api/index.ts ----
export const api = {
  // ...现有
  recommend: {
    getRankings: () => unwrap(bridge().recommend.getRankings()),
    getDouyinHot: () => unwrap(bridge().recommend.getDouyinHot()),
  },
  library: { /* ...现有 */ clear: () => unwrap(bridge().library.clear()) },
};

// ---- main/services/RankingService.ts ----
export class RankingService {
  private readonly cache = new Map<string, { tracks: RecommendTrack[]; fetchedAt: number }>(); // Q-7 纯内存
  getRankings(): RecommendSection[];                       // 四板块聚合，供 IPC
  private getSection(id: string, config: SourceConfig): RecommendTrack[];
  private fetchWithFallback(id: string, config: SourceConfig): RecommendTrack[];
}

// ---- main/ipc/recommendHandlers.ts ----
// RECOMMEND_GET_RANKINGS → wrapIpc(() => ranking.getRankings())
// RECOMMEND_DOUYIN_HOT → 禁用检测 → sources.search('抖音热门歌曲','douyin')
//                       → buildDouyinHotPool(results, 20)

// ---- shared/utils/douyinHot.ts ----
export const DOUYIN_HOT_KEYWORDS = ['抖音热门歌曲', '抖音热歌'];
export function buildDouyinHotPool(songs: Song[], limit = 20): Song[];  // 去重(douyinId||id)+上限+洗牌
export function shuffleSongs<T>(items: T[]): T[];                        // Fisher-Yates，不改原数组

// ---- main/services/DatabaseService.ts ----
interface StoreAdapter {
  // ...现有
  clearSongs(): void;                 // SQLite: DELETE FROM songs / JSON: data.songs=[]
  removeSong(id: string): void;       // 收敛：只删 songs 表记录
}
export class DatabaseService {
  clearSongs(): void;                 // 门面，不动 favorites/playlists/queue/history/磁盘
}

// ---- renderer/src/store/libraryStore.ts ----
clearAll(): Promise<void>;            // api.library.clear() → songs:[]

// ---- main/services/LyricService.ts ----
export const LYRIC_TIMEOUT_PROFILES = {
  auto:   { netease: 4000, lrclib: 4000, allowLrclib: false },  // Q-3 自动路径
  manual: { netease: 7000, lrclib: 8000, allowLrclib: true },   // 手动按钮
} as const;
export const LYRIC_SOURCE_TIMEOUTS = LYRIC_TIMEOUT_PROFILES.manual; // 兼容旧导出

// ---- renderer/src/utils/lrcParser.ts（保持不变，成为唯一入口）----
export function findLyricIndex(lines: LyricLine[], time: number, offsetMs = 0): number;
// target = time + offsetMs / 1000，正数=歌词提前

// ---- renderer/src/hooks/useAudioPlayer.ts ----
pushLyricState(force = false): void;   // 基于 audio.currentTime 重算 currentIndex
                                       // seek 时 force=true 绕过 150ms 节流
```

---

### 4. 程序调用流程（时序图）

> 独立 Mermaid 源文件：`docs/sequence-diagram-upgrade2.mermaid`。以下为合并视图（4 个场景）。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant RP as RecommendPage<br/>(renderer)
    participant API as api/index.ts<br/>(unwrap)
    participant Pre as preload
    participant Main as 主进程<br/>(recommendHandlers)
    participant RS as RankingService
    participant SM as SourceManager<br/>+DouyinSource
    participant PS as playerStore

    Note over U,PS: 场景 A — 进入推荐页 → 榜单缓存未命中 → 抓取 → 渲染
    U->>RP: 进入推荐音乐页
    RP->>API: recommend.getRankings()
    API->>Pre: invoke(RECOMMEND_GET_RANKINGS)
    Pre->>Main: ipcRenderer.invoke
    Main->>RS: getRankings()
    loop 四个板块
        RS->>RS: 查 cache[id]，fetchedAt 在 30min 内?
        alt 缓存命中
            RS-->>RS: 用缓存 tracks
        else 缓存未命中/过期
            RS->>RS: httpJson(榜单URL, {Referer, timeoutMs})
            alt 解析成功且 tracks>0
                RS->>RS: 写 cache[id] = {tracks, fetchedAt=now}
            else 非200/超时/解析异常/空
                RS->>RS: warn 日志 + 用 PRESET_SECTIONS[id] 回退<br/>（不写新缓存，保留旧缓存）
            end
        end
    end
    RS-->>Main: RecommendSection[4]
    Main-->>API: IpcResult(ok)
    API-->>RP: Section[]
    RP->>RP: 渲染四板块（歌名+歌手）

    Note over U,PS: 场景 B — 点「抖音热门随机播放」→ 成池 → 洗牌 → 播放（不改 mode）
    U->>RP: 点击抖音随机按钮（loading+禁用）
    RP->>API: recommend.getDouyinHot()
    API->>Pre: invoke(RECOMMEND_DOUYIN_HOT)
    Pre->>Main: ipcRenderer.invoke
    Main->>SM: list() 检查 douyin.enabled
    alt 抖音源已禁用
        SM-->>Main: enabled=false
        Main-->>API: IpcResult(fail 中文提示)
        API-->>RP: 抛错 → Toast「请在设置中启用抖音音源」
    else 已启用
        Main->>SM: search('抖音热门歌曲','douyin')
        SM-->>Main: Song[]（公开搜索页，≤20）
        Main->>Main: buildDouyinHotPool：去重(douyinId||id)+上限20+Fisher-Yates
        Main-->>API: IpcResult(ok, shuffled)
        API-->>RP: Song[]
        RP->>PS: playQueue(shuffled, 0)
        Note over PS: mode 保持不变；洗牌即随机性来源
        RP->>RP: 取消 loading
    end

    Note over U,PS: 场景 C — 清空曲库（只清 songs 表，不删磁盘/不动其它）
    U->>RP: PlaybackPage 曲库 Tab 点「清空曲库」
    RP->>RP: ConfirmDialog 二次确认（文案强调不删磁盘文件）
    RP->>API: library.clear()
    API->>Pre: invoke(LIB_CLEAR)
    Pre->>Main: ipcRenderer.invoke
    Main->>Main: db.clearSongs() → adapter.clearSongs()<br/>SQLite: DELETE FROM songs / JSON: songs=[]
    Main-->>API: IpcResult(ok)
    API-->>RP: void
    RP->>RP: libraryStore.songs = []（当前播放/队列不动）

    Note over U,PS: 场景 D — 歌词同步：seek 后 ≤300ms 内嵌与桌面高亮一致
    U->>PS: 拖动进度条 seek(t)
    PS->>PS: audio.currentTime=t; setProgress(t)
    PS->>PS: pushLyricState(force=true) 绕过 150ms 节流
    PS->>PS: index=findLyricIndex(lines, audio.currentTime, offsetMs)<br/>setCurrentIndex(index)
    PS->>Main: api.lyric.pushState({lines, currentIndex:index, progress:t})
    Main->>Main: sendLyricState → 桌面歌词窗
    Note over Main: 内嵌歌词 useLyrics 用同一 findLyricIndex<br/>基于 progress 镜像 → 同一行高亮
```

---

### 5. 待明确事项与默认决策（不阻塞实现）

| # | 歧义点 | 默认决策 |
|---|---|---|
| 1 | 网易云新歌榜 / QQ 歌单分享榜的具体 id/topid 未全部实测 | `RANKING_SOURCE_CONFIG` 配置化；hot 用实测 `19723756`、classic/playlists 用实测 `topid=26`，new 用常见新歌榜 id `3779629`；实现时按实测微调配置即可，无需改代码结构 |
| 2 | 改 `removeSong` 只删 songs 表可能改变上轮级联删除行为 | 以 Q-6 / AC-2.3 为准（收藏/歌单独立快照不动）；跑全量测试，个别依赖级联的旧用例按新语义调整预期并标注 |
| 3 | 行内删除按钮与右键删除的确认框归属 | 右键删除沿用 `SongList` 内部 `ConfirmDialog`；行内删除按钮由 `PlaybackPage` 层 `ConfirmDialog` 确认；两处文案均强调「不删磁盘文件」 |
| 4 | 抖音热歌关键词是否只用一个 | 主关键词「抖音热门歌曲」+ 可选「抖音热歌」合并扩池；去重后上限 20；若扩池触发风控则只用主关键词的返回 |
| 5 | `RECOMMEND_GET_RANKINGS` 触发时机 | 推荐页挂载时拉一次；页面切换回来不重复请求（缓存 30min 内命中即返回，联网请求仍在但被缓存拦截）；P2 可加「强制刷新」按钮清缓存 |
| 6 | 桌面歌词窗是否显示检索按钮 | 不显示（`desktop=true` 分支保持无按钮），沿用上轮形态（AC-3.6） |
| 7 | `LYRIC_SOURCE_TIMEOUTS` 旧导出被测试引用 | 保留为 `LYRIC_TIMEOUT_PROFILES.manual` 的别名，签名 `{netease:7000, lrclib:8000}` 不变，旧测试零改动 |
| 8 | P2 项是否本轮实现 | REQ-1b/1c/1d/5b 均不阻塞发布；T05 视时间顺带（强制刷新按钮、来源标签），不纳入 P0/P1 验收 |

---

## Part B — 任务分解

### 6. 依赖包清单

**无新增依赖。** 说明与替代方案：

- 榜单抓取：复用 `src/main/utils/http.ts` 的 `httpJson`（Node `fetch`），零新增。
- 抖音成池/洗牌：纯 TypeScript 实现（Fisher-Yates），零新增。
- 曲库清空/删除：复用既有 `better-sqlite3` / `electron-store` 双适配器，零新增。
- 二次确认：复用 `components/common/ConfirmDialog.tsx`，零新增。
- 超时 profile：复用 `AbortController`（`http.ts` 已有），零新增。

### 7. 任务列表（5 项，按依赖顺序；T02/T03/T04 均只依赖 T01，可并行）

> 规则约束：≤5 任务、每任务 ≥3 文件、T01 为基础设施（共享契约/IPC/配置/预置底座一次性落地）。

#### T01 — 基础设施与共享契约（P0，依赖：无）

- **对应需求**：REQ-1/2/5 的公共底座（REQ-3/4 复用既有契约，无新增底座）。
- **源文件**：`src/shared/config/rankings.ts`（新）、`src/shared/utils/shuffle.ts`（新）、`src/shared/utils/douyinHot.ts`（新）、`src/shared/types/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/api/index.ts`、`src/renderer/src/utils/recommendData.ts`、`src/main/index.ts`。
- **要点**：一次性定义全部新类型/通道/配置/预置数据/纯函数；`recommendData.ts` 改为 re-export shared 预置保持现有引用零改动；`ElectronAPI.recommend.*` / `library.clear` 暴露；`RankingService` 实例化（`main/index.ts`，实现在 T02，可由 T01 先建空壳或 T02 补全）。
- **验收点**：`npm run typecheck` 通过；`recommend-data.test.ts` 全绿；洗牌/去重纯函数单测（`upgrade2-douyin-hot.test.ts` 部分）通过；配置四板块齐全、id/topid 可调整。

#### T02 — 推荐页：真实榜单 + 抖音随机（P0，依赖：T01）

- **对应需求**：REQ-1（P0）、REQ-5（P1）。
- **源文件**：`src/main/services/RankingService.ts`（新）、`src/main/ipc/recommendHandlers.ts`（新）、`src/main/ipc/index.ts`、`src/renderer/src/pages/RecommendPage.tsx`、测试 `upgrade2-ranking.test.ts`、`upgrade2-douyin-hot.test.ts`。
- **要点**：榜单抓取/解析/缓存(TTL 30min)/按板块失败回退；抖音成池+洗牌+禁用检测；推荐页渲染四板块 + 顶部抖音按钮 + loading；播放链路沿用 `play({...song, remoteUrl}, [song])` 单曲语义。
- **验收点**：AC-1.1~1.6、AC-5.1~5.5；榜单解析/回退/缓存单测 + 洗牌与「不改 mode」断言通过；渲染层无跨域日志。

#### T03 — 曲库：单曲删除 + 清空（P0，依赖：T01）

- **对应需求**：REQ-2（P0）。
- **源文件**：`src/main/services/DatabaseService.ts`、`src/main/ipc/libraryHandlers.ts`、`src/renderer/src/store/libraryStore.ts`、`src/renderer/src/pages/PlaybackPage.tsx`、测试 `upgrade2-library.test.ts`。
- **要点**：`StoreAdapter.clearSongs()` 双适配器；收敛 `removeSong` 只删 songs 表；`LIB_CLEAR` 白名单 + `IpcResult`；曲库 Tab `onRemove` + 行内确认 + 清空按钮确认；当前播放不打断。
- **验收点**：AC-2.1~2.5；`clearSongs`/`removeSong` 双适配器单测；全量 350 测试回归（重点核对曲库/收藏/歌单相关用例）；文件存在性校验（不删磁盘文件）。

#### T04 — 歌词：同步修正 + 常驻按钮 + 在线检索 + 超时（P0，依赖：T01）

- **对应需求**：REQ-3（P0）、REQ-4（P1）。
- **源文件**：`src/main/services/LyricService.ts`、`src/renderer/src/hooks/useLyrics.ts`、`src/renderer/src/hooks/useAudioPlayer.ts`、`src/renderer/src/components/lyric/LyricView.tsx`、`src/renderer/src/pages/OnlineSourcesPage.tsx`、测试 `upgrade2-lyric-sync.test.ts`。
- **要点**：双超时 profile（auto ≤4s 不等 LRCLIB / manual 7s+8s）；`pushLyricState` 基于 `audio.currentTime` 重算索引 + seek 强制推送；按钮常驻（有/无歌词切换文案，desktop 无按钮）；在线页复用 `searchLyricOnline`；失败保留旧歌词。
- **验收点**：AC-3.1~3.6、AC-4.1~4.3；`findLyricIndex` 五类用例 + profile + seek 强制推送单测；内嵌与桌面同 `t/offsetMs` 高亮同一行；上轮歌词测试回归通过。

#### T05 — 统一回归 + P2 增强（P1，依赖：T02、T03、T04）

- **对应需求**：全量回归 + 可选 P2（REQ-1b/1c/1d、REQ-5b）。
- **源文件**：`src/renderer/src/__tests__/upgrade2-*.test.ts`（全量补测）、`src/renderer/src/pages/RecommendPage.tsx`（P2 强制刷新/来源标签，与 T02 串行不冲突）、`src/shared/config/rankings.ts`（P2 抖音上限设置项偏移）。
- **要点**：跑 `npm test`（350 基线 + 新增）、`npm run typecheck`、`npm run dist`；视时间加榜单强制刷新按钮（清缓存重拉）、来源 caption；P2 不阻塞发布。
- **验收点**：全部测试全绿；打包产物可启动；交付清单齐全。

> 并行说明：T02/T03/T04 文件集合互不重叠（关键切分：共享契约/`ipc.ts`/`preload`/`api`/`main/index.ts` 仅 T01；`RecommendPage` 仅 T02；`DatabaseService`/`PlaybackPage` 仅 T03；`LyricService`/`useAudioPlayer`/`LyricView`/`OnlineSourcesPage` 仅 T04），可在 T01 完成后并行实现；T05 为最后集成回归，依赖前三者。

### 8. 共享知识（跨文件约定）

1. **榜单配置唯一源**：四板块 id/provider/listId/topid/limit/referer 只在 `src/shared/config/rankings.ts` 的 `RANKING_SOURCE_CONFIG` 定义，主进程的配置消费与渲染层预置（re-export）均引用它，禁止在 UI 或 handler 内硬编码 id/topid。
2. **IPC 命名与包裹**：新增通道统一进 `IPC` 表（`recommend:*`、`library:clear`）；所有 handler 用 `wrapIpc` 包 `IpcResult{code,data,message}`；api 层统一 `unwrap`（非 0 抛中文错误）；通道常量只在 `IPC` 表定义；preload 只暴露白名单。
3. **缓存 TTL 与失败回退**：榜单缓存 30min、纯内存、失败保留旧缓存且回退预置；失败判定 = HTTP 非 200 / 超时 / 解析异常 / 空数组；按板块独立，失败不写新缓存。
4. **歌词进度源与索引约定**：进度真值 = `audio.currentTime`，`playerStore.progress` 为其镜像；**唯一索引入口** = `findLyricIndex(lines, t, offsetMs)`，`target = t + offsetMs/1000`，正数=歌词提前；内嵌歌词（`useLyrics`）与桌面歌词（`pushLyricState`）必须基于同一时刻进度调用它得出同一索引；seek 时 `pushLyricState(true)` 绕过 150ms 节流。
5. **歌词超时 profile**：自动 `getForSong` 用 `auto`（netease 4s，不自动等 LRCLIB）；手动 `searchOnline`/按钮用 `manual`（7s/8s）；`LYRIC_SOURCE_TIMEOUTS` 保留为 manual 别名兼容旧测试。
6. **曲库删除语义**：单曲删除与清空都只动 `songs` 表；**绝不删磁盘文件**；不动 `favorites`/`playlists`/`queue_state`/`history`/`lyric_cache`；当前播放歌曲不打断、不调 `clearQueue()`；二次确认文案必须含「不会删除磁盘文件」。
7. **抖音随机约定**：内容池来自 `SourceManager.search(keyword,'douyin')` 公开搜索页，不碰热搜接口、不伪造签名、不绕过风控；去重键 `douyinId || id`，上限 20；洗牌用 Fisher-Yates（不改原数组）；`playQueue(pool, 0)` 不改 `playerStore.mode`。
8. **身份与去重键**：沿用上轮 `songIdentityKey`（`shared/utils/libraryIdentity.ts`），抖音曲按 `douyinId` 与历史/缓存同一语义；禁止新增第四套规则。
9. **测试基线**：新增 4 组用例（榜单/抖音/曲库/歌词同步）必须全绿，且 350 基线不可回归；`npm run typecheck`、`npm run dist` 通过。
10. **既有能力不重写**：不重写 `ARCHITECTURE-UPGRADE.md` 与上轮任何已交付能力；本轮只做增量扩展。

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 基础设施与共享契约<br/>P0 · 配置/类型/IPC/preload/api/预置底座"]
    T02["T02 推荐页：真实榜单 + 抖音随机<br/>P0/P1 · REQ-1/REQ-5"]
    T03["T03 曲库：单曲删除 + 清空<br/>P0 · REQ-2"]
    T04["T04 歌词：同步 + 常驻按钮 + 在线检索 + 超时<br/>P0/P1 · REQ-3/REQ-4"]
    T05["T05 统一回归 + P2 增强<br/>P1 · 全量回归"]

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T02 --> T05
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

- 本文：`docs/ARCHITECTURE-UPGRADE2.md`
- 类图：`docs/class-diagram-upgrade2.mermaid`
- 时序图：`docs/sequence-diagram-upgrade2.mermaid`
- 回归：350 基线 + 新增 4 组用例全绿；`npm run typecheck`、`npm run dist` 通过；断网榜单回退、曲库删除/清空不删磁盘文件、歌词强制重检索与高亮同步、在线页歌词检索、抖音随机不改模式均手动验证通过。
