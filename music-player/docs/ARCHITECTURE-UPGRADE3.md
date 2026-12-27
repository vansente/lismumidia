# 系统架构设计 + 任务分解 —「lismumidia」歌词多候选 / 网络音源聚合 / 音效提升（UPGRADE3）

> **文档性质**：增量架构设计，基于 `docs/PRD-UPGRADE3.md`（5 项需求 REQ-1~5 + 8 个待确认问题的主理人最终裁决）。**不重写** `docs/ARCHITECTURE-UPGRADE.md` / `docs/ARCHITECTURE-UPGRADE2.md`，仅描述本轮增量。
> **基线**：Electron 28 + React 18 + TypeScript + MUI 5 + Tailwind 3 + zustand 4 + electron-store / better-sqlite3；沿用既有技术栈，**零新增依赖**。
> **回归基线**：50 files / 445 tests 全绿（主理人实测）；本轮新增用例一并全绿，`npm test` + `npm run typecheck` + `npm run dist` 通过。
> 本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 0. 设计总纲与主理人裁决落地表

架构原则：**不引入新框架、不重写已交付能力**；所有升级以「复用既有基础设施 + 增量扩展」落地。下表为可直接复用的既有能力（均已逐行核对源码）：

| 既有能力 | 位置（源码实证） | 本轮如何复用 |
|---|---|---|
| `LyricService` 双写缓存 + 身份键 | `src/main/services/LyricService.ts`：`saveBoth`（songId + `lyricIdentityCacheKey` 双写）、`getForSong` 命中身份键优先返回 | 候选选中 `selectCandidate` 复用 `saveBoth`；`getForSong` 命中身份键缓存后不再弹窗、不覆盖（Q-4） |
| 网易云公开歌词 API | `fetchNetease`：`/api/search/get/web` + `/api/song/lyric?id=` | 候选检索扩展为 limit=10 + 保留 `songs[]` 全量元数据 + 取前 5 id |
| LRCLIB 兜底 | `fetchLrclib`：`/api/get` + `/api/search`（`LrclibSearchResult` 已含 `trackName/artistName/duration`） | 候选检索复用 `/api/search` 结果作为补充候选 |
| `parseLrc` / `findLyricIndex` / `getActiveLyricIndex` | `src/shared/utils/lrc.ts`（唯一解析/索引入口） | 候选 LRC 文本统一走 `parseLrc`；进度同步沿用 UPGRADE2，**不重写** |
| IPC 白名单 + `IpcResult` 包裹 | `src/shared/types/ipc.ts`（`IPC` 表 + `wrapIpc`/`ok`/`fail`）、`preload/index.ts`、`renderer/src/api/index.ts`（`unwrap`） | 2 个新通道进 `IPC` 表 + `ElectronAPI.lyric.*`，preload 只暴露白名单，handler 用 `wrapIpc`，api 层 `unwrap` |
| `SourceManager.search(keyword, sourceId?)` | `src/main/services/SourceManager.ts`：按 sourceId 定向、`isEnabled` 过滤、`Promise.allSettled` 容错 | 网络音源 Tab 并发聚合三免费源，逐源 `search(keyword, sourceId)`，不改 `SourceManager` 契约 |
| `groupSongsBySource` / `sourceBadgeLabel` | `src/renderer/src/utils/searchUtils.ts` | 网络音源 Tab 按来源分组展示，复用既有分组工具 |
| `equalizerEngine`（Web Audio 三频段） | `src/renderer/src/hooks/useEqualizer.ts`：lowShelf 200 / peaking 1000 / highShelf 4000，节点常驻链路 | 重设计预设参数 + `custom` 增益直接写三个 `gain.value`，频点不变 |
| `audioController.applyEqualizer` / `pushLyricState` | `src/renderer/src/hooks/useAudioPlayer.ts`：`applyEqualizer`、`pushLyricState(force)` 唯一 currentIndex 写入点 | `applyEqualizer` 扩展 `custom` 增益透传；`pushLyricState` **本轮不改**（REQ-2 仅回归验证） |
| `mergeSettingsWithDefaults` / `defaultSettings` | `src/shared/utils/settings.ts`、`src/renderer/src/utils/defaultSettings.ts` | 归一化 `equalizerCustomGains`（clamp [−12,+12]）+ `equalizerPreset` 加入 `custom` |

主理人 8 项裁决落地（优先级高于 PRD 中 PM 建议）：

| ID | 裁决 | 落地位置 |
|---|---|---|
| Q-1 | >1 个候选即弹；1 个直接应用；0 个提示无结果 | `decideCandidateAction(count)` 纯函数 + `useLyrics.searchLyricCandidates` 三态流 |
| Q-2 | 网易云 search limit=10、取前 5 id 逐取 lrc；合并 LRCLIB 后上限 8 | `LyricService.searchOnlineCandidates` + `mergeCandidates(..., 8)` |
| Q-3 | 仅手动「检索歌词」按钮弹候选；自动 `getForSong` 不弹 | `LYRIC_SEARCH_CANDIDATES` 手动专用、忽略缓存；`getForSong`/`searchOnline` 语义不变 |
| Q-4 | 选中写身份键缓存，`getForSong` 命中不弹/不覆盖 | `selectCandidate` 复用 `saveBoth`；`getForSong` 现有身份键优先逻辑不变 |
| Q-5 | 保留「网络音源」Tab，与全源搜索区分（Tab 内按来源分组） | `NetworkSourceView` 只聚合三免费源，不并入 B站/抖音 |
| Q-6 | public-api 保留默认启用；Wikimedia 超时 5s、失败静默 | `PublicApiSource.search` 显式 `timeoutMs: 5000` |
| Q-7 | 自定义增益 3 滑条（low/mid/high）−12~+12dB，拖动即切 'custom' 并持久化 | `EqualizerSettings` 三 Slider + `patch({equalizerCustomGains, equalizerPreset:'custom'})` |
| Q-8 | 预设参数集中 `shared/utils/equalizer.ts`，可试听微调 | `EQUALIZER_PRESETS` 重设计值集中在表内，UI 不硬编码 |

---

## Part A — 系统设计

### 1. 实现方案与框架选型

#### 1.1 技术栈（沿用，零新增框架/依赖）

Electron 28（contextIsolation 白名单 IPC）、React 18、TypeScript、MUI 5、Tailwind 3、zustand 4、Node `fetch`（经 `src/main/utils/http.ts` 封装，默认注入 UA + `timeoutMs` 中止 + `SourceError` 归一化）、electron-store / better-sqlite3 双适配器持久化。**依赖包：无新增**（详见第 6 节）。

#### 1.2 四大技术难点与决策

**难点一：歌词多候选检索 + 选择 + 身份键缓存（REQ-1 / REQ-5）**

- **为何候选要「一次性返回多份 + 完整元数据」**：歌词错位根因是「网易云歌词时间戳对应网易云版本，用户音频可能来自抖音/B站/其他源，时长与起唱点不同」。单一「最优」判定（标题/歌手）无法区分版本，必须把候选交给用户按「歌名/歌手/时长/来源」挑出真正匹配那份。
- **候选数据结构**（`src/shared/types/models.ts` 新增，PRD 已给定，仅补 `offsetMs` 语义说明）：

```ts
export interface LyricCandidate {
  id: string;          // 稳定候选键：'netease:<id>' / 'lrclib:<trackName>|<artistName>'（归一化小写去空白）
  title: string;
  artist: string;
  album: string;
  duration: number;    // 秒（缺失为 0）
  source: 'netease' | 'lrclib';
  lines: LyricLine[];  // 已 parseLrc 的歌词行
  offsetMs: number;    // LRC offset 元数据（正数=歌词提前）
}
```

- **主进程 `searchOnlineCandidates(song)`**：
  1. `cleanTitleForLyricSearch(song.title)` 清洗噪声标题。
  2. **网易云**：`/api/search/get/web?limit=10`，完整保留 `result.songs[]` 的 `id/name/artists[].name/album.name/duration(ms)`；按 `id` 去重后取前 5 个 id，逐个 `/api/song/lyric?id=` 取 LRC → `parseLrc` → `LyricCandidate`（有歌词行才计入）。
  3. **LRCLIB**：`/api/search?track_name=` 已返回 `trackName/artistName/duration` + `syncedLyrics/plainLyrics`，映射为补充候选（plain 转 `[00:00.00]...` 单行后复用 `parseLrc`）。
  4. **合并去重 + 上限 8**（Q-2）：网易云按 `id`、LRCLIB 按 `trackName|artistName` 去重；`mergeCandidates` 纯函数控制上限 8。
  5. **排序（REQ-5 P1）**：`rankLyricCandidates` 纯函数按「歌手名匹配度 + 时长接近度」降序，`isDurationClose` 阈值 5s 供弹窗打「时长接近」徽标。
  6. **短生命周期缓存**：`LyricService` 内存 `candidateById = Map<string, LyricCandidate>`，每次 `searchOnlineCandidates` 前重置；`selectCandidate` 据此重建 `Lyric`（避免把完整 `lines` 二次经 IPC 回传）。
- **选择与缓存（Q-4）**：`selectCandidate(song, candidateId)` 从 `candidateById` 取候选 → 组装 `Lyric{songId, lines, offsetMs, source:'online'}` → `saveBoth(song, lyric)`（songId + 身份键双写）→ 返回。下次 `getForSong` 命中身份键缓存优先返回，**不再联网重选、不再弹窗**；用户再点「重新检索歌词」才重新进入候选流（忽略缓存）。
- **前端三态流（Q-1）**：`useLyrics.searchLyricCandidates(song)` 调 `api.lyric.searchCandidates` →
  - `0` 份 → Toast「未检索到歌词」；
  - `1` 份 → `api.lyric.select(song, c.id)` 直接应用（无弹窗）；
  - `>1` 份 → 打开 `LyricCandidateDialog`。
  - 三态判定抽为纯函数 `decideCandidateAction(count)` 便于单测。
- **弹窗与同步**：`LyricCandidateDialog`（MUI Dialog）每行 `歌名 — 歌手` + 副标题 `专辑 · 时长 · 来源` + 可选「时长接近」徽标；点击 → `api.lyric.select` → `useLyricStore.setLyric(result)` → 关闭。`useAudioPlayer` 已订阅 `lyricStore.lyric` 变化并 `pushLyricState(true)` 强制重算，**内嵌/桌面歌词立即按当前进度重算高亮（≤300ms）**，无需改同步链路（REQ-2 复用）。
- **缓存身份键策略不变**：继续复用 `lyricIdentityCacheKey(song)`（`songIdentityKey` 全应用统一身份键），**不新增第四套规则**。

**难点二：网络音源 Tab 从「硬编码单源」改为「并发聚合三免费源」（REQ-3）**

- **现状问题**：`NetworkSourceView` 硬编码 `search(keyword, 'public-api')`，而 Wikimedia 实测 15s 无响应 → Tab 表现为「检索无效」。且它不能用 `api.source.search(keyword)`（无 sourceId）聚合，因为那会把 B站/抖音也混进来，违背「免费音乐源聚合」的定位（Q-5）。
- **聚合源集合**：`FREE_SOURCE_IDS = ['netease-search', 'ccmixter', 'public-api']`。渲染层对每个**已启用**免费源并发 `api.source.search(keyword, sourceId)`（`Promise.allSettled`），完成一组追加一组（渐进展示），复用 `groupSongsBySource`/`sourceBadgeLabel` 按来源分组成块。播放链路沿用 `api.source.resolve`。
- **Wikimedia 短超时（Q-6）**：`PublicApiSource.search` 显式传 `timeoutMs: PUBLIC_API_SEARCH_TIMEOUT_MS = 5000`（当前走 `httpJson` 默认 12s）；失败/超时已 catch 返回 `[]`，作为兜底不阻塞网易云/ccMixter。
- **禁用态**：从「只看 public-api」改为「三个免费源全禁用才提示」；文案「免费音乐源」+ 空态「换个关键词试试，或使用搜索结果（含 B站/抖音）」。
- **结果为空/分组**：`groupSongsBySource` 按 `sourceId` 分组；`sourceBadgeLabel` 已内置 `netease-search→网易云`、`ccmixter→ccMixter`、`public-api→Wikimedia`。

**难点三：均衡器预设重设计 + 自定义增益（REQ-4）**

- **现状问题**：6 档预设增益区分度不足（如 bass 与 rock 都 low 高、mid 略收），且无自定义。节点/频点不动（lowShelf 200 / peaking 1000 / highShelf 4000），只重设计**增益参数**。
- **参数重设计（集中在 `equalizer.ts`，Q-8）**：

| preset | low(dB) | mid(dB) | high(dB) | midQ | 旧值(low/mid/high/midQ) → 新值 | 听感方向 |
|---|---|---|---|---|---|---|
| `off` | 0 | 0 | 0 | 0.9 | 0/0/0/0.9 → 不变 | 原声 |
| `bass` | +8 | −2 | +1 | 1.0 | 9/−1/1/0.9 → 8/−2/1/1.0 | 低频强劲、中频略收 |
| `surround` | +2 | −5 | +5 | 0.6 | 3/−4/6/0.7 → 2/−5/5/0.6 | 宽中频凹陷 + 高频提升 |
| `pop` | +3 | −1 | +4 | 1.0 | 3/−2/4/1.0 → 3/−1/4/1.0 | 突出人声与节奏 |
| `rock` | +5 | 0 | +4 | 1.1 | 6/−2/5/0.9 → 5/0/4/1.1 | V 型冲击力 |
| `acoustic` | +1 | +3 | +2 | 0.8 | 2/2/4/0.8 → 1/3/2/0.8 | 中频人声靠前 |
| `custom` | 用户 | 用户 | 用户 | 0.9 | 新增 | 三滑条直调 |

- **类型扩展（零迁移）**：
  - `EqualizerPreset` 加 `'custom'`（`models.ts`）。
  - `Settings` 新增 `equalizerCustomGains?: { low; mid; high }`（−12~+12 dB，默认全 0）。
  - `EQUALIZER_PRESETS` 表加 `custom` 哨兵项（全 0 / midQ 0.9），使 `isEqualizerPreset('custom')` 走既有 `hasOwnProperty` 判定**天然通过**，无需改判定逻辑。
  - `EQUALIZER_LABELS` 加 `custom: '自定义'`。
- **纯函数**（`equalizer.ts`）：
  - `clampGain(value): number`（clamp [−12,+12]、非数回退 0、取整）。
  - `normalizeCustomGains(value): EqualizerCustomGains`（low/mid/high 各 clamp，缺失回退 0）。
  - `applyPresetToFilters(filters, preset, customGains?)`：`preset === 'custom'` 时用 `customGains` 覆盖 low/mid/high、midQ 取哨兵 0.9；否则读表。第三参可选，**旧测试 `applyPresetToFilters(filters,'rock')` 兼容**。
- **引擎接线**：`equalizerEngine.applyPreset(preset, customGains?)`：`custom` 时 `customGains ?? useSettingsStore.getState().settings.equalizerCustomGains`；`audioController.applyEqualizer(preset, customGains?)` 透传。`PlayerStateSnapshot.equalizerPreset` 传递 `custom` 已是合法值，迷你窗链路不变。
- **UI（3 滑条）**：`EqualizerSettings` 预设卡片加「自定义」卡 + 下方「自定义增益」区 3 个 Slider（低/中/高，−12~+12，step 1，实时显示 dB + 重置按钮）。拖动任一滑条：先 `audioController.applyEqualizer('custom', nextGains)` 实时预览，再 `patch({ equalizerCustomGains: nextGains, equalizerPreset: 'custom' })` 持久化。
- **归一化与兼容（AC-4.3）**：`mergeSettingsWithDefaults` 用 `normalizeCustomGains` 归一 `equalizerCustomGains`、用 `isEqualizerPreset` 校验 `equalizerPreset`（含 custom）；`defaultSettings` 补 `equalizerCustomGains: { low: 0, mid: 0, high: 0 }`。老配置无该字段自动回退默认，`off~acoustic` 老值零迁移。

**难点四：歌词同步「严格对齐」的真相——本轮以候选选择为主解，不重写同步设施（REQ-2）**

- 上轮（UPGRADE2）已把 `pushLyricState` 收敛为唯一 `currentIndex` 写入点（`audio.currentTime` + `getActiveLyricIndex`），seek `force=true` 绕过 150ms 节流。本轮**不改**该链路。
- 本轮错位根因是「歌词版本 ≠ 音频版本」；用户挑对版本后时间戳与音频对齐，错位自然消除。REQ-2 交付物 = **回归验证**：候选切换后 `lyricStore.lyric` 变化 → `useAudioPlayer` 订阅 → `pushLyricState(true)` → 内嵌/桌面同一行高亮；seek ≤300ms 回归。
- 偏移语义保持一致：`target = time + offsetMs/1000`，`offsetMs` 正数=歌词提前（`findLyricIndex`/`getActiveLyricIndex` 已实现）。

#### 1.3 架构模式

- 主进程：服务层（`LyricService` 扩展候选/选择）+ IPC handler 层（`lyricHandlers` 增 2 通道）+ 既有 `SourceManager`/`PublicApiSource`（超时微调）。
- 渲染进程：hooks（`useLyrics` 增三态候选流、`useEqualizer`/`useAudioPlayer` 扩 custom）+ store（`lyricStore`/`settingsStore`）+ 组件（`LyricView`/`LyricCandidateDialog`/`NetworkSourceView`/`EqualizerSettings`）+ api 封装（`api.lyric.searchCandidates/select`）。
- 数据流：候选 **主进程抓取 → IPC → 渲染层弹窗 → IPC 回选 → 主进程缓存 → 返回 Lyric**；网络音源 **渲染层逐源并发 → SourceManager → 分组展示**；音效 **settings 持久化 ↔ equalizerEngine 实时写 gain.value**。

---

### 2. 文件清单（相对路径 + 新增/修改 + 职责）

#### 2.1 新增文件

| 路径 | 职责 | 覆盖需求 |
|---|---|---|
| `src/shared/utils/lyricCandidates.ts` | **候选纯函数唯一源**：`NeteaseCandidateInput`/`LrclibCandidateInput` 类型、`toNeteaseCandidate`/`toLrclibCandidate`（经 `parseLrc` 解析文本→lines/offsetMs）、`mergeCandidates(list, limit=8)` 去重+上限、`rankLyricCandidates`（歌手匹配+时长接近度排序）、`isDurationClose`（阈值 5s）、`decideCandidateAction(count)`（0/1/>1 三态） | REQ-1/REQ-5 |
| `src/renderer/src/components/lyric/LyricCandidateDialog.tsx` | MUI Dialog 候选列表：每行 `歌名 — 歌手` + `专辑 · 时长 · 来源` + 「时长接近」徽标；点击 `onSelect(candidate)` | REQ-1/REQ-5 |
| `src/renderer/src/__tests__/upgrade3-lyric-candidates.test.ts` | 候选映射/合并去重/上限 8/排序纯函数单测 + `decideCandidateAction` 三态 + 候选选择端到端（mock api） | REQ-1/REQ-5 |
| `src/renderer/src/__tests__/upgrade3-network-sources.test.ts` | 三免费源聚合/单源失败降级/Wikimedia 短超时常量/全禁用提示/分组展示 | REQ-3 |
| `src/renderer/src/__tests__/upgrade3-equalizer.test.ts` | 新预设参数表、`clampGain`/`normalizeCustomGains`、`applyPresetToFilters(custom)`、`isEqualizerPreset('custom')`、`mergeSettingsWithDefaults` 越界/缺失回退 | REQ-4 |
| `src/renderer/src/__tests__/qa-upgrade3-regression.test.ts` | 跨需求回归：候选选择后 ≤300ms 同步、custom 增益持久化、三源降级不阻塞 | REQ-2/全量 |

#### 2.2 修改文件

| 路径 | 改动要点 | 覆盖需求 |
|---|---|---|
| `src/shared/types/models.ts` | 新增 `LyricCandidate`、`EqualizerCustomGains`；`EqualizerPreset` 加 `'custom'`；`Settings` 增 `equalizerCustomGains?` | REQ-1/REQ-4 |
| `src/shared/types/ipc.ts` | `IPC.LYRIC_SEARCH_CANDIDATES='lyric:search-candidates'`、`IPC.LYRIC_SELECT='lyric:select'`；`ElectronAPI.lyric.searchCandidates/select`；import `LyricCandidate` | REQ-1 |
| `src/preload/index.ts` | 暴露 `lyric.searchCandidates(song)`、`lyric.select(song, candidateId)`（白名单 `invoke`） | REQ-1 |
| `src/renderer/src/api/index.ts` | `api.lyric.searchCandidates(song)`、`api.lyric.select(song, candidateId)`（统一 `unwrap`） | REQ-1 |
| `src/main/services/LyricService.ts` | 新增 `searchOnlineCandidates(song)`、`selectCandidate(song, candidateId)`、内存 `candidateById` Map；扩网易云搜索响应结构（保留 name/artists/album/duration）；复用 `saveBoth`/`lyricIdentityCacheKey`；`fetchNetease`/`getForSong`/`searchOnline` 既有语义不变 | REQ-1/REQ-5 |
| `src/main/ipc/lyricHandlers.ts` | 增 `LYRIC_SEARCH_CANDIDATES`（手动专用、忽略缓存）、`LYRIC_SELECT`（缓存所选并返回）两 handler | REQ-1 |
| `src/renderer/src/hooks/useLyrics.ts` | 新增 `searchLyricCandidates(song)` 三态流（0=提示/1=直接选/>1=返回 candidates 供弹窗）；保留 `searchLyricOnline`（自动/静默路径不变） | REQ-1 |
| `src/renderer/src/components/lyric/LyricView.tsx` | 「重新检索歌词」按钮改走 `searchLyricCandidates` 三态；挂 `LyricCandidateDialog`；desktop 仍无按钮 | REQ-1 |
| `src/main/sources/PublicApiSource.ts` | `PUBLIC_API_SEARCH_TIMEOUT_MS = 5000`，`httpJson(..., { timeoutMs })`；失败静默 `[]` 不变 | REQ-3 |
| `src/renderer/src/components/sources/NetworkSourceView.tsx` | 重写为并发聚合 `netease-search + ccmixter + public-api`；按 sourceId 分组；三源全禁用提示；空态文案更新 | REQ-3 |
| `src/shared/utils/equalizer.ts` | 重设计 `EQUALIZER_PRESETS` 六档值 + `custom` 哨兵；`EQUALIZER_LABELS` 加 custom；新增 `clampGain`/`normalizeCustomGains`/`EQUALIZER_CUSTOM_DEFAULTS`/`EQUALIZER_GAIN_MIN/MAX`；`applyPresetToFilters` 加可选 `customGains`；`isEqualizerPreset` 经哨兵表天然覆盖 custom | REQ-4 |
| `src/shared/utils/settings.ts` | `mergeSettingsWithDefaults`：`equalizerPreset` 校验改走 `isEqualizerPreset`（覆盖 custom）、新增 `equalizerCustomGains` 归一化（`normalizeCustomGains`） | REQ-4 |
| `src/renderer/src/utils/defaultSettings.ts` | `defaultSettings` 补 `equalizerCustomGains: { low: 0, mid: 0, high: 0 }` | REQ-4 |
| `src/renderer/src/hooks/useEqualizer.ts` | `equalizerEngine.applyPreset(preset, customGains?)`：custom 读 `useSettingsStore.settings.equalizerCustomGains`；`useEqualizer` 返回 `applyPreset(preset, customGains?)` | REQ-4 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | `audioController.applyEqualizer(preset, customGains?)` 透传给引擎；`buildPlayerSnapshot` 与 `pushLyricState` 不变（REQ-2 仅回归） | REQ-4/REQ-2 |
| `src/renderer/src/components/settings/EqualizerSettings.tsx` | 预设卡加「自定义」卡 + 3 个 Slider（低/中/高，−12~+12，step 1）+ 重置按钮；拖动即切 custom 并 `patch` 持久化 | REQ-4 |
| `src/renderer/src/__tests__/upgrade-equalizer.test.ts` | **既有测试需更新断言**：`EQUALIZER_PRESETS`/`EQUALIZER_LABELS` 由 6 键 → 7 键（加 custom） | REQ-4 回归 |

---

### 3. 数据结构与接口

#### 3.1 类图（Mermaid classDiagram）

```mermaid
classDiagram
    class LyricCandidate {
        +id: string
        +title: string
        +artist: string
        +album: string
        +duration: number
        +source: "netease"|"lrclib"
        +lines: LyricLine[]
        +offsetMs: number
    }
    class EqualizerCustomGains {
        +low: number
        +mid: number
        +high: number
    }
    class Settings {
        +equalizerPreset: EqualizerPreset
        +equalizerCustomGains?: EqualizerCustomGains
    }
    class LyricCandidateUtil {
        <<module>>
        +toNeteaseCandidate(input): LyricCandidate
        +toLrclibCandidate(input): LyricCandidate
        +mergeCandidates(list, limit): LyricCandidate[]
        +rankLyricCandidates(cands, song): LyricCandidate[]
        +isDurationClose(a, b): boolean
        +decideCandidateAction(count): "none"|"apply"|"choose"
    }
    class LyricService {
        -db: DatabaseService
        -candidateById: Map~string, LyricCandidate~
        +getForSong(song): Promise~Lyric~
        +searchOnline(song): Promise~Lyric~
        +searchOnlineCandidates(song): Promise~LyricCandidate[]
        +selectCandidate(song, candidateId): Promise~Lyric~
        -saveBoth(song, lyric): void
    }
    class IPC {
        <<module>>
        +IPC.LYRIC_SEARCH_CANDIDATES: string
        +IPC.LYRIC_SELECT: string
        +wrapIpc(fn): IpcResult
    }
    class ElectronAPI_lyric {
        +searchCandidates(song): Promise~IpcResult~LyricCandidate[]~~
        +select(song, candidateId): Promise~IpcResult~Lyric~
    }
    class useLyrics {
        <<module>>
        +searchLyricOnline(song): Promise~boolean~
        +searchLyricCandidates(song): Promise~"none"|"applied"|"choose"~
    }
    class LyricCandidateDialog {
        +candidates: LyricCandidate[]
        +onSelect(candidate): void
    }
    class LyricView {
        +onSearch(): Promise
        +desktop: boolean
    }
    class NetworkSourceView {
        +FREE_SOURCE_IDS: string[]
        +search(value): Promise
        -results: Song[]
    }
    class SourceManager {
        +search(keyword, sourceId?): Song[]
        +list(): SourceDescriptor[]
    }
    class PublicApiSource {
        +search(keyword): Song[]
        +PUBLIC_API_SEARCH_TIMEOUT_MS: number
    }
    class EqualizerPresets {
        <<module>>
        +EQUALIZER_PRESETS: Record
        +EQUALIZER_LABELS: Record
        +EQUALIZER_CUSTOM_DEFAULTS: EqualizerCustomGains
        +clampGain(v): number
        +normalizeCustomGains(v): EqualizerCustomGains
        +applyPresetToFilters(filters, preset, customGains?): void
        +isEqualizerPreset(v): boolean
    }
    class equalizerEngine {
        +runtime: EqualizerRuntime
        +applyPreset(preset, customGains?): void
    }
    class EqualizerSettings {
        +select(preset): void
        +onGainChange(band, value): void
    }
    class mergeSettingsWithDefaults {
        <<module>>
        +mergeSettingsWithDefaults(defaults, stored): Settings
    }

    LyricService --> LyricCandidate : returns
    LyricService ..> LyricCandidateUtil : merge/rank
    LyricService ..> Settings : (无直接依赖，仅说明 saveBoth 缓存)
    LyricService ..> IPC : via lyricHandlers
    ElectronAPI_lyric ..> IPC : exposes channels
    useLyrics ..> ElectronAPI_lyric : searchCandidates/select
    useLyrics --> LyricCandidateUtil : decideCandidateAction
    LyricView --> useLyrics : searchLyricCandidates
    LyricView --> LyricCandidateDialog : opens on >1
    LyricCandidateDialog ..> LyricCandidate : renders
    NetworkSourceView ..> SourceManager : search(keyword, sourceId)
    SourceManager ..> PublicApiSource : delegates (5s timeout)
    EqualizerPresets --> EqualizerCustomGains : normalize
    equalizerEngine ..> EqualizerPresets : applyPresetToFilters
    EqualizerSettings ..> equalizerEngine : applyPreset(custom)
    EqualizerSettings ..> mergeSettingsWithDefaults : patch
    Settings --> EqualizerCustomGains : field
    Settings --> EqualizerPreset : field
```

> 独立 Mermaid 源文件：`docs/class-diagram-upgrade3.mermaid`。

#### 3.2 关键接口签名（TypeScript）

```ts
// ---- shared/types/models.ts ----
export type EqualizerPreset = 'off' | 'bass' | 'surround' | 'pop' | 'rock' | 'acoustic' | 'custom';
export interface EqualizerCustomGains { low: number; mid: number; high: number }
export interface LyricCandidate {
  id: string; title: string; artist: string; album: string;
  duration: number; source: 'netease' | 'lrclib';
  lines: LyricLine[]; offsetMs: number;
}
// Settings 增：
equalizerCustomGains?: EqualizerCustomGains;

// ---- shared/utils/lyricCandidates.ts（新增，纯函数）----
export interface NeteaseCandidateInput { id: number; title: string; artist: string; album: string; durationMs: number; lrcText: string }
export interface LrclibCandidateInput { trackName: string; artistName: string; duration: number; text: string }
export function toNeteaseCandidate(input: NeteaseCandidateInput): LyricCandidate | null;
export function toLrclibCandidate(input: LrclibCandidateInput): LyricCandidate | null;
export function mergeCandidates(netease: LyricCandidate[], lrclib: LyricCandidate[], limit = 8): LyricCandidate[];
export function rankLyricCandidates(candidates: LyricCandidate[], song: Song): LyricCandidate[];
export function isDurationClose(a: number, b: number, tolerance = 5): boolean;
export function decideCandidateAction(count: number): 'none' | 'apply' | 'choose';

// ---- shared/types/ipc.ts ----
export const IPC = {
  // ...现有
  LYRIC_SEARCH_CANDIDATES: 'lyric:search-candidates',  // invoke(song) → LyricCandidate[]
  LYRIC_SELECT: 'lyric:select',                        // invoke(song, candidateId) → Lyric
} as const;
export interface ElectronAPI { lyric: {
  // ...现有
  searchCandidates: (song: Song) => Promise<IpcResult<LyricCandidate[]>>;
  select: (song: Song, candidateId: string) => Promise<IpcResult<Lyric>>;
} }

// ---- main/services/LyricService.ts ----
async searchOnlineCandidates(song: Song): Promise<LyricCandidate[]>;  // 手动专用，忽略缓存
async selectCandidate(song: Song, candidateId: string): Promise<Lyric>; // 缓存所选并返回

// ---- renderer/src/hooks/useLyrics.ts ----
export async function searchLyricCandidates(song: Song): Promise<'none' | 'applied' | 'choose'>;

// ---- shared/utils/equalizer.ts ----
export const EQUALIZER_GAIN_MIN = -12;
export const EQUALIZER_GAIN_MAX = 12;
export const EQUALIZER_CUSTOM_DEFAULTS: EqualizerCustomGains = { low: 0, mid: 0, high: 0 };
export function clampGain(value: unknown): number;
export function normalizeCustomGains(value: unknown): EqualizerCustomGains;
export function applyPresetToFilters(filters: EqualizerFilterNodes, preset: EqualizerPreset, customGains?: EqualizerCustomGains): void;

// ---- shared/utils/settings.ts ----
// mergeSettingsWithDefaults 增：equalizerPreset 用 isEqualizerPreset 校验；
// equalizerCustomGains 用 normalizeCustomGains 归一化（clamp [−12,+12]、缺失回退 0）

// ---- renderer/src/hooks/useEqualizer.ts / useAudioPlayer.ts ----
equalizerEngine.applyPreset(preset: EqualizerPreset, customGains?: EqualizerCustomGains): void;
audioController.applyEqualizer(preset: EqualizerPreset, customGains?: EqualizerCustomGains): void;
```

---

### 4. 程序调用流程（时序图）

> 独立 Mermaid 源文件：`docs/sequence-diagram-upgrade3.mermaid`。以下为合并视图（2 个主场景）。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant LV as LyricView<br/>(renderer)
    participant UL as useLyrics<br/>searchLyricCandidates
    participant API as api/index.ts<br/>(unwrap)
    participant Pre as preload
    participant LH as 主进程<br/>lyricHandlers
    participant LS as LyricService
    participant DB as DatabaseService
    participant LD as LyricCandidateDialog
    participant LYS as useLyricStore
    participant AP as useAudioPlayer<br/>(audioController)

    Note over U,AP: 场景 A — 点「重新检索歌词」→ 多候选弹窗 → 选择 → 缓存 → 同步
    U->>LV: 点击「重新检索歌词」
    LV->>UL: searchLyricCandidates(song)
    UL->>API: api.lyric.searchCandidates(song)
    API->>Pre: invoke(LYRIC_SEARCH_CANDIDATES, song)
    Pre->>LH: ipcRenderer.invoke
    LH->>LS: searchOnlineCandidates(song)
    LS->>LS: 重置 candidateById<br/>cleanTitleForLyricSearch
    LS->>LS: 网易云 search limit=10 → 取前5 id 逐取 lrc<br/>LRCLIB /api/search 补充<br/>mergeCandidates(上限8) + rankLyricCandidates
    LS-->>LH: LyricCandidate[]
    LH-->>API: IpcResult(ok, candidates)
    API-->>UL: LyricCandidate[]
    UL->>UL: decideCandidateAction(count)
    alt count === 0
        UL-->>LV: 'none' → Toast「未检索到歌词」
    else count === 1
        UL->>API: api.lyric.select(song, candidates[0].id)
        API->>Pre: invoke(LYRIC_SELECT, song, id)
        Pre->>LH: ipcRenderer.invoke
        LH->>LS: selectCandidate(song, id)
        LS->>DB: saveBoth(song, lyric)（songId+身份键双写）
        LS-->>LH: Lyric
        LH-->>API: IpcResult(ok, Lyric)
        API-->>UL: Lyric
        UL->>LYS: setLyric(result)
    else count > 1
        UL-->>LV: 'choose' + candidates → 打开弹窗
        LV->>LD: 渲染候选列表（歌名/歌手/专辑/时长/来源/时长接近徽标）
        U->>LD: 点击某候选
        LD->>LV: onSelect(candidate)
        LV->>API: api.lyric.select(song, candidate.id)
        API->>Pre: invoke(LYRIC_SELECT, song, id)
        Pre->>LH: ipcRenderer.invoke
        LH->>LS: selectCandidate(song, id)
        LS->>DB: saveBoth(song, lyric)
        LS-->>LH: Lyric
        LH-->>API: IpcResult(ok, Lyric)
        API-->>LV: Lyric
        LV->>LYS: setLyric(result) → 关闭弹窗
    end
    Note over AP: lyricStore.lyric 变化订阅 → pushLyricState(true)<br/>按 audio.currentTime + getActiveLyricIndex 重算<br/>内嵌/桌面歌词 ≤300ms 高亮一致

    Note over U,AP: 场景 B — 网络音源 Tab 并发聚合三免费源
    participant NSV as NetworkSourceView
    participant SM as SourceManager
    participant NSS as NeteaseSearchSource
    participant CC as CcmixterSource
    participant PA as PublicApiSource

    U->>NSV: 输入关键词回车 / 点搜索
    NSV->>NSV: enabledFree = 已启用的<br/>netease-search/ccmixter/public-api
    alt 三个免费源全禁用
        NSV-->>NSV: EmptyState「请在设置 → 音源管理中启用」
    else 至少一个启用
        NSV->>API: 对每个免费源 api.source.search(kw, sourceId)（Promise.allSettled 并发）
        API->>SM: search(kw, 'netease-search')
        API->>SM: search(kw, 'ccmixter')
        API->>SM: search(kw, 'public-api')
        par 三源并发
            SM->>NSS: search(kw) → Song[]（中文歌）
            SM->>CC: search(kw) → Song[]（英文/instrumental）
            SM->>PA: search(kw, {timeoutMs:5000}) → Song[] | 超时静默 []
        end
        SM-->>NSV: 各源结果（任一失败/超时不阻塞其余）
        NSV->>NSV: groupSongsBySource 按来源分组 + sourceBadgeLabel 渲染
        U->>NSV: 点击某行播放 → api.source.resolve(song)
    end
```

---

### 5. 待明确事项与默认决策（不阻塞实现）

| # | 歧义点 | 默认决策 |
|---|---|---|
| 1 | `OnlineSourcesPage` 顶部「检索当前歌词」按钮是否也走候选弹窗？ | **不走**：PRD 第 6 节 REQ-1 只改 `LyricView`；该按钮沿用 `searchLyricOnline` 静默单份（Q-3 精神）。若产品希望两处一致，属小改动（同换 `searchLyricCandidates`），不阻塞。 |
| 2 | `LYRIC_SELECT` 只传 `candidateId`，主进程如何拿到完整歌词行？ | `LyricService.candidateById` 内存 Map，`searchOnlineCandidates` 每次重置；仅当次检索会话有效，选中时据此重建 `Lyric`，避免把 `lines` 二次过 IPC。 |
| 3 | 候选弹窗「时长接近」徽标阈值 | 5s（复用 `DURATION_MATCH_TOLERANCE_SECONDS` 语义），仅当双方 `duration > 0` 且差 ≤5s 显示。 |
| 4 | `public-api` 分组徽标文案 | 复用 `sourceBadgeLabel` 现有映射（`public-api → Wikimedia`）；PRD 写「公开音源」，可接受差异，如需统一可在 `SOURCE_BADGE_LABELS` 改为「公开音源」（不影响逻辑）。 |
| 5 | 预设新参数是否按试听最终定值 | 是：参数只存在于 `EQUALIZER_PRESETS` 表，实现时以试听微调，UI 不硬编码（Q-8）。 |
| 6 | `equalizerCustomGains` 类型必填还是可选 | `Settings` 字段**可选**（老配置零迁移）；`defaultSettings`/`mergeSettingsWithDefaults` 归一化后运行期恒存在。 |
| 7 | 候选选择后自动路径是否可能再次覆盖 | 不会：`selectCandidate` 双写身份键缓存，`getForSong` 身份键命中优先返回（Q-4）。 |
| 8 | P2 项（REQ-2b 手动偏移、REQ-3b 分页、REQ-4b pre-amp）是否本轮实现 | 均不阻塞发布；T05 视时间顺带，不纳入 P0/P1 验收。 |

---

## Part B — 任务分解

### 6. 依赖包清单

**无新增依赖。** 说明与替代方案：

- 候选检索/合并/排序：纯 TypeScript + 复用 `httpJson`/`parseLrc`，零新增。
- 候选弹窗：复用 MUI `Dialog`/`List`，零新增。
- 网络音源并发聚合：复用 `Promise.allSettled` + `groupSongsBySource`/`sourceBadgeLabel`，零新增。
- 均衡器：复用 Web Audio `BiquadFilterNode`（`equalizerEngine`），零新增。
- 增益钳制/归一化：纯函数，零新增。
- 持久化：复用 electron-store（`SettingsService`）+ better-sqlite3（歌词缓存），零新增。

### 7. 任务列表（5 项，按依赖顺序；T02/T03/T04 仅依赖 T01，可并行）

> 规则约束：≤5 任务、每任务 ≥3 文件、T01 为基础设施（共享契约/IPC/纯函数/预设表一次性落地）。

#### T01 — 基础设施与共享契约（P0，依赖：无）

- **对应需求**：REQ-1/REQ-4 的公共底座（REQ-3 复用既有 `SourceManager`/`searchUtils`，无新增底座）。
- **源文件**：`src/shared/types/models.ts`、`src/shared/types/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/api/index.ts`、`src/shared/utils/lyricCandidates.ts`（新）、`src/shared/utils/equalizer.ts`、`src/shared/utils/settings.ts`、`src/renderer/src/utils/defaultSettings.ts`。
- **要点**：一次性定义全部新类型/通道/纯函数/预设表；`LyricCandidate` + 候选纯函数 + `EqualizerPreset` 加 `custom` + `equalizerCustomGains` 归一化；`ElectronAPI.lyric.searchCandidates/select` 暴露；`EQUALIZER_PRESETS` 重设计六档 + custom 哨兵；`applyPresetToFilters` 加可选 `customGains`（兼容旧调用）。
- **验收点**：`npm run typecheck` 通过；`lyric-candidates`/`equalizer`/`settings-merge` 相关纯函数单测通过；`isEqualizerPreset('custom')` 为 true；`mergeSettingsWithDefaults` 对缺失/越界增益正确回退与钳制。

#### T02 — 歌词多候选检索与选择（REQ-1 + REQ-5 排序）（P0，依赖：T01）

- **对应需求**：REQ-1（P0）、REQ-5（P1）。
- **源文件**：`src/main/services/LyricService.ts`、`src/main/ipc/lyricHandlers.ts`、`src/renderer/src/hooks/useLyrics.ts`、`src/renderer/src/components/lyric/LyricCandidateDialog.tsx`（新）、`src/renderer/src/components/lyric/LyricView.tsx`、`src/renderer/src/__tests__/upgrade3-lyric-candidates.test.ts`（新）。
- **要点**：`searchOnlineCandidates`（网易云 limit=10/前 5 id/LRCLIB 补充/合并上限 8/排序）+ `selectCandidate`（`candidateById` + `saveBoth` 双写）+ 2 个 IPC handler；`useLyrics.searchLyricCandidates` 三态流；`LyricCandidateDialog` + `LyricView` 按钮三态；`getForSong`/`searchOnline` 语义不变（自动静默、不弹窗）。
- **验收点**：AC-1.1~1.5、AC-5.1；候选三态（0/1/多）端到端 + 选择缓存（身份键）单测；重播同一首不再弹窗；`LYRIC_SEARCH_CANDIDATES`/`LYRIC_SELECT` 走白名单 + `IpcResult` 中文异常。

#### T03 — 网络音源 Tab 聚合免费源（REQ-3）（P0，依赖：T01）

- **对应需求**：REQ-3（P0）。
- **源文件**：`src/main/sources/PublicApiSource.ts`、`src/renderer/src/components/sources/NetworkSourceView.tsx`、`src/renderer/src/__tests__/upgrade3-network-sources.test.ts`（新）。
- **要点**：`PublicApiSource` 显式 `timeoutMs: 5000`（失败静默 `[]`）；`NetworkSourceView` 重写为并发聚合 `netease-search + ccmixter + public-api`、按 sourceId 分组、三源全禁用提示、空态文案更新；播放沿用 `api.source.resolve`。
- **验收点**：AC-3.1~3.5；中文关键词命中网易云搜索源；任一源失败/超时不阻塞其余；Wikimedia ≤5s 静默降级；分组展示 + 全禁用提示；「搜索结果」Tab 行为不变。

#### T04 — 音效预设重设计 + 自定义增益（REQ-4）（P0，依赖：T01）

- **对应需求**：REQ-4（P0）。
- **源文件**：`src/renderer/src/hooks/useEqualizer.ts`、`src/renderer/src/hooks/useAudioPlayer.ts`、`src/renderer/src/components/settings/EqualizerSettings.tsx`、`src/renderer/src/__tests__/upgrade3-equalizer.test.ts`（新）。
- **要点**：`equalizerEngine.applyPreset(preset, customGains?)` custom 读 settings；`audioController.applyEqualizer` 透传；`EqualizerSettings` 加「自定义」卡 + 3 个 Slider（低/中/高 −12~+12 step 1）+ 重置；拖动即切 custom + `patch` 持久化；迷你窗 `custom` 透传不变。
- **验收点**：AC-4.1~4.5；六档预设听感差异可辨、off 恢复原声；3 滑条实时生效 + 即时持久化；重启保留；旧配置零迁移；`isEqualizerPreset`/`mergeSettingsWithDefaults` 覆盖 custom 与越界值单测通过。

#### T05 — 歌词同步回归 + 全量集成回归（REQ-2 验证 + 交付）（P0，依赖：T02、T03、T04）

- **对应需求**：REQ-2（回归验证）、全量回归 + 可选 P2。
- **源文件**：`src/renderer/src/__tests__/qa-upgrade3-regression.test.ts`（新，跨需求回归）、`src/renderer/src/hooks/useAudioPlayer.ts`（验证 `pushLyricState` 唯一入口 + seek ≤300ms，预期不改、仅候选切换后核对）、`src/shared/utils/lrc.ts`（验证 `findLyricIndex`/`getActiveLyricIndex` 唯一入口，预期不改）；并跑 `upgrade2-lyric-sync.test.ts`/`upgrade-equalizer.test.ts` 等既有用例。
- **要点**：候选选择后 `lyricStore.lyric` 变化 → `pushLyricState(true)` 立即重算（内嵌/桌面同一行、≤300ms）；seek force ≤300ms 回归；`npm test`（445 基线 + 新增）、`npm run typecheck`、`npm run dist`；视时间做 P2（手动偏移微调等，不阻塞发布）。
- **验收点**：AC-2.1~2.5 回归通过；全部测试全绿；打包产物可启动；交付清单齐全。

> 并行说明：T02/T03/T04 文件集合互不重叠（关键切分：共享契约/`ipc.ts`/`preload`/`api`/`models.ts`/纯函数/预设表仅 T01；`LyricService`/`LyricView`/`LyricCandidateDialog` 仅 T02；`PublicApiSource`/`NetworkSourceView` 仅 T03；`useEqualizer`/`useAudioPlayer`/`EqualizerSettings` 仅 T04），T01 完成后可并行实现；T05 为最后集成回归，依赖前三者。T04 与 T05 先后触及 `useAudioPlayer.ts`（T04 改 `applyEqualizer`、T05 仅验证 `pushLyricState`），串行不冲突。

### 8. 共享知识（跨文件约定）

1. **候选结构与身份**：`LyricCandidate.id` 稳定键 `netease:<id>` / `lrclib:<trackName>|<artistName>`（小写去空白）；`duration` 单位秒、缺失 0；`source` 仅 `netease|lrclib`。
2. **IPC 命名与包裹**：新通道统一进 `IPC` 表（`lyric:search-candidates`、`lyric:select`）；handler 用 `wrapIpc` 包 `IpcResult{code,data,message}`；api 层统一 `unwrap`（非 0 抛中文错误）；preload 只暴露白名单。
3. **候选三态阈值**：0=none（提示）、1=apply（直接应用）、>1=choose（弹窗）；判定统一走 `decideCandidateAction`，禁止在 UI 内散落 `if (count)`。
4. **候选缓存生命周期**：`candidateById` 为 `LyricService` 内存 Map，每次 `searchOnlineCandidates` 前重置；`selectCandidate` 仅当次会话有效，失效抛中文「候选歌词已失效，请重新检索」。
5. **选中缓存策略**：`selectCandidate` 复用 `saveBoth`（songId + `lyricIdentityCacheKey` 双写）；`getForSong` 命中身份键优先返回、不再联网、不弹窗；身份键规则沿用 `songIdentityKey`，**不新增第四套**。
6. **自动/手动路径语义**：`getForSong`（自动）与 `searchOnline`（手动静默）不变、不弹窗；仅 `LYRIC_SEARCH_CANDIDATES` 进入候选流并忽略缓存。
7. **网络音源聚合约定**：仅 `netease-search`/`ccmixter`/`public-api` 三免费源，禁用 B站/抖音混入；Wikimedia 超时 5s、ccMixter 8s、netease-search 8s；失败静默 `[]`；三源全禁用才提示。
8. **均衡器约定**：预设参数集中在 `EQUALIZER_PRESETS`；custom 增益范围 [−12,+12] 步进 1、midQ 固定 0.9；`clampGain` 越界钳制、非数回退 0；`equalizerPreset` 字段不变、仅增 `custom` 值；老配置零迁移。
9. **进度同步不变（REQ-2）**：进度真值 = `audio.currentTime`；`findLyricIndex`/`getActiveLyricIndex` 为唯一索引入口；`target = time + offsetMs/1000`（正数=提前）；`pushLyricState(true)` 绕过 150ms 节流；候选切换靠 `lyricStore.lyric` 订阅 → `pushLyricState(true)` 自动跟上。
10. **测试基线**：445 tests 基线不可回归；新增 3 组专项 + 1 组回归用例全绿；`npm run typecheck`、`npm run dist` 通过；既有 `upgrade-equalizer.test.ts` 需同步 6→7 键断言（custom）。

### 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 基础设施与共享契约<br/>P0 · 类型/IPC/preload/api/纯函数/预设表"]
    T02["T02 歌词多候选检索与选择<br/>P0/P1 · REQ-1/REQ-5"]
    T03["T03 网络音源 Tab 聚合免费源<br/>P0 · REQ-3"]
    T04["T04 音效预设重设计 + 自定义增益<br/>P0 · REQ-4"]
    T05["T05 歌词同步回归 + 全量集成回归<br/>P0 · REQ-2 + 交付"]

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

- 本文：`docs/ARCHITECTURE-UPGRADE3.md`
- 类图：`docs/class-diagram-upgrade3.mermaid`
- 时序图：`docs/sequence-diagram-upgrade3.mermaid`
- 回归：445 基线 + 新增用例全绿；`npm run typecheck`、`npm run dist` 通过；歌词候选选择 + 同步、网络音源中文检索、音效预设/自定义增益听感与重启保留均手动验证通过。
