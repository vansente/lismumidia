# 增量 PRD —「lismumidia」歌词匹配 / 网络音源 / 音效提升（UPGRADE3）

> **文档性质**：增量 PRD。仅描述本次相对前两轮（`docs/PRD-UPGRADE.md`、`docs/PRD-UPGRADE2.md` 及对应架构文档）的变更，不重写既有文档、不改动已交付能力。
> **交付基线**：现有 40+ files / 350+ tests 全绿；Electron 28 + React 18 + TS + MUI + Tailwind + zustand，沿用既有技术栈，**零新增依赖**。
> **路径**：本文所有路径相对项目根 `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player`。

---

## 1. 项目信息

| 项 | 内容 |
|---|---|
| Language | 中文（与用户需求一致） |
| Programming Language | 沿用现有技术栈：Electron 28 + React 18 + TypeScript + MUI + Tailwind + zustand（不引入新框架/新依赖） |
| Project Name | `wuxin_player_upgrade3` |
| 基线 | 上轮（UPGRADE2）已交付；测试基线 40+ files / 350+ tests；主进程 / preload 白名单 IPC / 渲染进程架构 |

### 原始需求复述（4 项 + 已确认决策）

1. **歌词与播放不匹配、滚动过快**（还没唱到就滚了好几句）。**已确认**：检索到多份歌词时**弹出候选选择**让用户挑，选中最匹配那份后重新同步。
2. **网络音源检索无效**。**已确认**：网络音源**并入网易云等免费源**（解决 Wikimedia 超时 / ccMixter 仅英文的问题）。
3. **音效效果差**。**已确认**：**重新设计均衡器预设 + 加自定义增益**。
4. **歌词需与播放进度同步**（用户反复强调）。

---

## 2. 可行性依据（主理人实测，直接采用，无需重复验证）

| 结论 | 事实 | 对产品的影响 |
|---|---|---|
| 网易云公开歌词 API 可达 | `music.163.com/api/song/lyric` 返回 `lrc.lyric`（已有 `LyricService.fetchNetease` 在用） | 保留为国内歌词主源 |
| **滚动错位真根因** | 网易云歌词时间戳对应**网易云版本歌曲**；用户音频可能来自抖音/B站/其他源，**时长与起唱点不同** → 歌词与歌对不上、滚动错位 | 多候选选择让用户挑「真正匹配那份」是唯一可行解（标题/歌手/时长可辅助判断） |
| public-api 源（Wikimedia Commons）实测超时 | `commons.wikimedia.org/w/api.php` curl 15s 无响应 → 「网络音源检索无效」根因之一 | 缩短超时 + 失败静默，降级为聚合兜底 |
| ccMixter 源可达但英文/instrumental 为主 | 中文歌搜不到 | 保留为免费源补充，非中文主力 |
| 网易云搜索源（上轮已加 `netease-search`）实测能搜中文歌 | 作为聚合搜索源已生效 | 「网络音源」Tab 应并入它 |
| 现状缺口 | 「网络音源」单独 Tab 仍指向旧 public-api/ccmixter（`NetworkSourceView` 硬编码 `search(...,'public-api')`） | 重构该 Tab 为聚合免费源 |
| 音效现状 | 现有均衡器 = Web Audio `BiquadFilter` 三档（低Shelf 200 / 中Peaking 1000 / 高Shelf 4000）+ 6 档预设；预设增益区分度不足 | 重设计预设参数 + 加自定义增益 |

**关键约束（合规红线）**：只读公开歌词 / 公开搜索 / 公开榜单；不破解签名、不绕过风控、不碰 VIP/版权保护内容；网易云搜索源 `resolve` 只用公开免费直链（`music.126.net`）。

---

## 3. 产品定义

### 产品目标（3 个正交目标）

1. **歌词「对得上」**：让用户在检索到的多份歌词中选出与当前音频真正匹配的那份，消除「词不对歌、提前滚动」的错位。
2. **网络音源「搜得到」**：把「网络音源」从单一不可达的 Wikimedia 改为聚合网易云等免费源，中文歌可检索、失效源快速降级不拖慢页面。
3. **音效「听得出来」**：重设计均衡器预设提升辨识度，并允许用户自定义增益，让音效改变真实可感且可持久化。

### 用户故事

| ID | 用户故事 |
|---|---|
| US-1 | 作为用户，当我检索到的歌词与歌对不上时，我希望弹出一个候选列表（歌名/歌手/时长/来源），由我挑出真正匹配的那份。 |
| US-2 | 作为用户，我希望选中歌词后立刻重新同步，且下次再放这首歌不再重复弹窗。 |
| US-3 | 作为用户，我希望歌词高亮始终跟当前播放时间对得上，拖进度条后高亮立刻跟上，不再「还没唱到就滚了好几句」。 |
| US-4 | 作为用户，我希望「网络音源」Tab 能直接搜到中文歌，而不是超时或只有英文结果。 |
| US-5 | 作为用户，我希望音效预设之间有清晰差异，并能自己拉滑条调整低/中/高频增益。 |

---

## 4. 技术规范 — 需求池（P0 / P1 / P2）

> P0/P1 均在本发布范围，表示实现与回归优先顺序；P2 为可选优化，不阻塞发布。

### P0 — Must have

#### REQ-1 歌词多候选检索与选择（对应 US-1 / US-2）

**变更点**

- **候选检索（主进程一次性返回多份）**：`LyricService` 新增 `searchOnlineCandidates(song, profile = manual): Promise<LyricCandidate[]>`。
  - **网易云**：搜索 `limit` 从当前 5 提到 10，且**不再只取 id**，完整保留 `result.songs[]` 的 `id / name / artists[].name / album.name / duration(ms)`；对每个候选（去重后最多取前 5 个 id）并发/串行取 `/api/song/lyric?id=`，得到 `{lines, offsetMs}`；每条候选携带歌名/歌手/专辑/时长元数据。
  - **LRCLIB**：`/api/search` 本就返回 `trackName / artistName / duration`，复用为补充候选。
  - 合并去重（按 `source + id`，LRCLIB 按 `trackName|artistName`），统一为 `LyricCandidate` 列表；有歌词行才计入候选。
- **新增共享类型**（`src/shared/types/models.ts` 或 `ipc.ts`）：

```ts
export interface LyricCandidate {
  id: string;          // 稳定候选键，如 `netease:123` / `lrclib:abc`
  title: string;
  artist: string;
  album: string;
  duration: number;    // 秒（缺失为 0）
  source: 'netease' | 'lrclib';
  lines: LyricLine[];
  offsetMs: number;
}
```

- **新增 IPC 通道**（`ipc.ts` + `preload` + `api`）：
  - `LYRIC_SEARCH_CANDIDATES: 'lyric:search-candidates'` → `invoke(song)` → `LyricCandidate[]`（手动按钮专用，忽略缓存）。
  - `LYRIC_SELECT: 'lyric:select'` → `invoke(song, candidateId)` → `Lyric`（缓存所选并返回）。
  - **保留**现有 `LYRIC_GET` / `LYRIC_SEARCH` 语义不变（自动路径 `getForSong` 仍静默返回最优单份，**不弹窗**）。
- **前端选择流**：`useLyrics.ts` 新增 `searchLyricCandidates(song)`：`api.lyric.searchCandidates(song)` →
  - `0` 份 → Toast「未检索到歌词」；
  - `1` 份 → 直接 `api.lyric.select(song, c.id)` 应用（无弹窗）；
  - `>1` 份 → 打开候选弹窗。
- **候选弹窗 UI**（新增 `LyricCandidateDialog.tsx`，MUI Dialog）：每行展示 `歌名 — 歌手`、`时长`、`来源（网易云/LRCLIB）`；点击任一行 → `api.lyric.select(song, candidate.id)` → `useLyricStore.setLyric(result)` → 关闭弹窗；歌词区随 `pushLyricState` 的 `lyric` 订阅立即重算高亮。
- **缓存策略（避免下次又弹）**：`selectCandidate` 复用现有 `saveBoth`（按 `song.id` 与 `lyricIdentityCacheKey(song)` 双写）。下次播放同一首歌走 `getForSong` 命中身份键缓存，直接返回用户所选歌词，**不再弹窗**；用户主动再点「重新检索歌词」才重新进入候选流（忽略缓存）。

**验收标准**

- AC-1.1 对一首能检索到多份歌词的歌，点「重新检索歌词」后，若候选 >1 则弹出候选列表（含歌名/歌手/时长/来源），候选 ≤1 时不弹窗（0 提示、1 直接应用）。
- AC-1.2 选中的候选歌词写入歌词区与桌面歌词窗，高亮按当前进度立即重算（≤300ms）。
- AC-1.3 所选候选被缓存（songId 键 + 身份键双写）；重播同一首歌不再触发候选弹窗，直接使用所选歌词。
- AC-1.4 `LYRIC_SEARCH_CANDIDATES` / `LYRIC_SELECT` 走 IPC 白名单 + `IpcResult`，异常中文提示；`LYRIC_GET` 自动路径行为不变（仍静默单份、不弹窗）。
- AC-1.5 纯函数（候选解析/合并去重）有单测；候选选择端到端有测试覆盖（0/1/多份三态）。

#### REQ-2 歌词与播放进度严格同步（对应 US-3）

**变更点**

- **沿用 UPGRADE2 已交付的同步基础设施，不重写**：`findLyricIndex`（`shared/utils/lrc.ts`）为**唯一索引入口**；进度真值 = `audio.currentTime`（`useAudioPlayer.pushLyricState` 据此重算）；`seek` 走 `pushLyricState(true)` 绕过 150ms 节流。
- **本轮主要解法 = REQ-1 多候选选择**：时间轴错位的根因是「歌词版本 ≠ 音频版本」；用户挑对版本后，时间戳与音频对齐，错位自然消除。
- **偏移语义保持一致**：`target = time + offsetMs/1000`，`offsetMs` 正数=歌词提前；内嵌歌词与桌面歌词都基于同一时刻进度得出同一索引。

**验收标准（量化）**

- AC-2.1 正常播放时，当前高亮行索引 = 满足 `lines[i].time ≤ t + offsetMs/1000` 的最大 `i`，且高亮在音频**恰好越过下一行时间戳**时才切换（不提前、不滞后超过一个时间粒度）。
- AC-2.2 高亮行时间与音频当前时间误差 ≤ 0.3s（对齐时间戳粒度）；**不再出现「还没唱到就滚了好几句」**。
- AC-2.3 拖动进度条 / seek 后 ≤300ms 内高亮切到正确行（`pushLyricState(true)` 强推）。
- AC-2.4 内嵌歌词与桌面歌词在相同 `t/offsetMs` 下高亮同一行（`findLyricIndex` 单一入口）。
- AC-2.5 选择新候选后，高亮按当前播放进度立即重算（无「歌词换了、索引还是旧的」空窗）。

#### REQ-3 网络音源 Tab 聚合免费源（对应 US-4）

**变更点**

- **保留「网络音源」Tab（决策：保留，不合并进「搜索结果」）**：它与「搜索结果」（全源聚合，含 B站/抖音）职责不同——定位为「免费音乐源聚合」，满足中文歌检索。
- **聚合源集合**：`NetworkSourceView` 从「硬编码 `public-api` 单源」改为**并发聚合** `netease-search + ccmixter + public-api` 三个免费源，复用 `api.source.search(keyword, sourceId)` 逐源请求 + `Promise.allSettled` 渐进展示、按来源分组（复用 `groupSongsBySource` / `sourceBadgeLabel`）。播放链路沿用 `api.source.resolve`。
- **Wikimedia 超时处理**：`PublicApiSource.search` 显式传 `timeoutMs`（建议 `5000`，当前走 `httpJson` 默认 12s），失败/超时**静默返回 `[]`**（现已 catch 返回空，补短超时即可）；作为聚合中的兜底，不阻塞 `netease-search`/`ccmixter` 结果。
- **启用状态**：`NetworkSourceView` 的「禁用态」从只看 `public-api` 改为「三个源全禁用才提示禁用」；文案更新为「免费音乐源」。
- **结果为空提示**：更新为「换个关键词试试，或使用搜索结果（含 B站/抖音）」。

**验收标准**

- AC-3.1 「网络音源」Tab 输入中文关键词（如「周杰伦」）能返回网易云搜索源结果（含歌名/歌手），不再只有英文/instrumental。
- AC-3.2 三个免费源并发搜索，任一源失败/超时不影响其余源结果；Wikimedia 超时缩短（≤5s）且静默降级，页面无阻塞、无错误弹窗。
- AC-3.3 结果按来源分组展示（网易云搜索 / ccMixter / 公开音源），点击可 `resolve` 播放（免费直链）。
- AC-3.4 三个源全禁用时展示「请在设置 → 音源管理中启用」；单源禁用仅缺席该组结果。
- AC-3.5 「搜索结果」Tab（GlobalSearchPage 全源聚合）行为不变。

#### REQ-4 音效预设重设计 + 自定义增益（对应 US-5）

**变更点**

- **重设计预设参数**（集中在 `src/shared/utils/equalizer.ts`，实现时按试听微调，参数只在表内调整）：

| preset | low(dB) | mid(dB) | high(dB) | midQ | 听感方向 |
|---|---|---|---|---|---|
| `off` 关闭（原声） | 0 | 0 | 0 | 0.9 | 不调整 |
| `bass` 重低音 | +8 | −2 | +1 | 1.0 | 低频强劲、中频略收 |
| `surround` 环绕 | +2 | −5 | +5 | 0.6 | 宽中频凹陷 + 高频提升，空间感 |
| `pop` 流行 | +3 | −1 | +4 | 1.0 | 高低频微提，突出人声与节奏 |
| `rock` 摇滚 | +5 | 0 | +4 | 1.1 | V 型，冲击力 |
| `acoustic` 原声 | +1 | +3 | +2 | 0.8 | 中频人声靠前，自然 |
| `custom` 自定义 | 用户增益 | 用户增益 | 用户增益 | 0.9 | 三滑条直调 |

- **新增 `custom` 预设与自定义增益字段**：
  - `EqualizerPreset` 类型加 `'custom'`（`models.ts`）。
  - `Settings` 新增 `equalizerCustomGains?: { low: number; mid: number; high: number }`（−12 ~ +12 dB，默认全 0）。
  - `mergeSettingsWithDefaults` 归一化：非法/越界增益 clamp 到 [−12, +12]、缺失回退 0；`isEqualizerPreset` 加入 `custom`。
  - `defaultSettings` 补 `equalizerCustomGains: { low: 0, mid: 0, high: 0 }`。
- **引擎接线**：`equalizerEngine.applyPreset(preset)` 当 `preset === 'custom'` 时读取 `useSettingsStore.getState().settings.equalizerCustomGains` 写入三个 `gain.value`（节点与频点不变，仅增益）。`audioController.applyEqualizer(preset)` 在切到 `custom` 时同步读取/持久化 custom gains。
- **自定义增益交互（3 个滑条）**：`EqualizerSettings.tsx` 在预设卡片下方新增「自定义增益」区，3 个 Slider（低/中/高，范围 −12 ~ +12，步进 1，实时 `audioController.applyEqualizer('custom')` 预览 + 变更即 `patch({ equalizerCustomGains, equalizerPreset: 'custom' })` 持久化）；拖动任一滑条自动将 `equalizerPreset` 切为 `custom`。
- **持久化与兼容**：`equalizerPreset` 字段**保持不变**（仅新增 `'custom'` 枚举值），老配置 `'off'~'acoustic'` 零迁移；迷你窗 `PlayerStateSnapshot.equalizerPreset` 传递逻辑不变（`custom` 已是合法值）。

**验收标准**

- AC-4.1 六个预设（off/bass/surround/pop/rock/acoustic）切换后低频/中频/高频增益按新参数生效，各预设间听感差异可辨；选「关闭」恢复原声，音量与播放状态不变。
- AC-4.2 设置页出现「自定义增益」3 个滑条（低/中/高，−12 ~ +12）；拖动任一滑条 → 预设自动切到「自定义」并实时生效、即时持久化。
- AC-4.3 重启后保留上次预设与自定义增益；旧配置（无 `equalizerCustomGains`、`equalizerPreset` 为旧值）加载无崩溃、回退默认。
- AC-4.4 迷你窗/主窗口切换音效预设时 `custom` 与旧预设均可用；`isEqualizerPreset`/`mergeSettingsWithDefaults` 覆盖新枚举与越界值单测通过。
- AC-4.5 开启音效的远程流仍可播放（沿用 CORS 代理约定，不静音）。

### P1 — Should have

#### REQ-5 候选列表排序与「最匹配」提示（对应 US-1 体验）

- 候选弹窗按「歌手名匹配度 + 时长接近度」排序，并在行尾标注「时长接近当前音频」徽标，帮助用户快速定位正确版本。
- 验收：排序纯函数单测；弹窗首条为「歌手名与当前曲歌手相似且时长差最小」的候选。

### P2 — Nice to have（可选，不阻塞发布）

- REQ-2b 手动歌词偏移微调（对已选歌词整体 ± 秒），覆盖「候选选对但仍有小偏移」的残余场景（持久化到 `lyric.offsetMs` 之上）。
- REQ-3b 「网络音源」Tab 支持分页/加载更多。
- REQ-4b 均衡器 pre-amp（主增益）防低音提升削波；或扩到 5 频段。

---

## 5. UI 设计草稿

- **内嵌歌词区（LyricView）**：检索按钮行为不变；检索命中多份时弹出「选择歌词」Dialog：标题「发现多份歌词，请选择匹配的一份」，列表每行 `歌名 — 歌手` + 副标题 `专辑 · 时长 · 来源`，末尾可选「时长接近」徽标；点击即选中并关闭。
- **在线音乐页 → 网络音源 Tab（NetworkSourceView）**：顶部说明改为「聚合网易云搜索 / ccMixter / 公开音源等免费音乐」；结果按来源分组成块展示（复用搜索结果页分组样式），每行「播放/加入队列」；空态文案更新。
- **设置 → 音效（EqualizerSettings）**：六档预设卡片（含「自定义」卡片）+ 下方「自定义增益」区三滑条（低/中/高，带当前 dB 值显示与「重置」按钮）。

---

## 6. 受影响代码面（供架构/开发快速定位）

| 需求 | 新增 | 修改 |
|---|---|---|
| REQ-1 | `LyricCandidateDialog.tsx`；`LYRIC_SEARCH_CANDIDATES`/`LYRIC_SELECT` 通道 + handler；候选解析/合并纯函数 + 测试 | `shared/types/models.ts`、`shared/types/ipc.ts`、`preload/index.ts`、`renderer/src/api/index.ts`、`main/services/LyricService.ts`（`searchOnlineCandidates`/`selectCandidate`）、`main/ipc/lyricHandlers.ts`、`renderer/src/hooks/useLyrics.ts`、`components/lyric/LyricView.tsx` |
| REQ-2 | —（沿用 UPGRADE2 同步设施；主要靠 REQ-1 消除错位） | 回归验证 `useAudioPlayer.ts` / `shared/utils/lrc.ts`；如需 P2 偏移微调则改 `Lyric`/`useAudioPlayer` |
| REQ-3 | — | `main/sources/PublicApiSource.ts`（短超时）、`renderer/src/components/sources/NetworkSourceView.tsx`（聚合三源）、可能 `components/sources/*.tsx` 复用分组工具 |
| REQ-4 | `custom` 预设 + 滑条 UI（`EqualizerSettings.tsx` 内） | `shared/types/models.ts`、`shared/utils/equalizer.ts`、`shared/utils/settings.ts`、`renderer/src/utils/defaultSettings.ts`、`hooks/useEqualizer.ts`、`hooks/useAudioPlayer.ts`、`store/settingsStore.ts`（如需）、`components/settings/EqualizerSettings.tsx` |
| 回归 | 新增测试：候选三态、候选排序、候选缓存、Wikimedia 短超时、三源聚合降级、均衡器新参数 + custom 增益持久化 | 全量 `npm test` 保证基线 + 新增全绿；`npm run typecheck`、`npm run dist` 通过 |

---

## 7. 待确认问题（Open Questions）

> 均已给 PM 建议作为默认决策，不阻塞架构开工；若主理人/用户另有裁决以裁决为准。

| ID | 问题 | PM 建议 |
|---|---|---|
| Q-1 | 候选弹窗的触发阈值：几份以上才弹？ | >1 份即弹；1 份直接应用；0 份提示失败（不弹空窗）。 |
| Q-2 | 候选列表每次取几个 id / 多少条候选？ | 网易云搜索 `limit=10`、最多取前 5 个 id 逐条取歌词；合并 LRCLIB 后候选上限 8，弹窗按匹配度排序。 |
| Q-3 | 自动检索（切歌 `getForSong`）是否也弹候选？ | **不弹**：自动路径保持静默单份（避免打断播放）；只有用户点「重新检索歌词」才进入候选流。 |
| Q-4 | 选中候选后，`getForSong` 自动路径会不会又覆盖成错误版本？ | 不会：`selectCandidate` 双写身份键缓存，`getForSong` 命中身份键缓存优先返回，不再联网重选。 |
| Q-5 | 「网络音源」Tab 保留还是合并进「搜索结果」？ | **保留**：定位为「免费音乐源聚合」（网易云搜索 + ccMixter + 公开音源），与「搜索结果」（全源，含 B站/抖音）区分。 |
| Q-6 | Wikimedia（public-api）默认是否禁用？ | 默认**保留启用**，但缩短超时（5s）作聚合兜底；用户可在设置禁用（避免影响 GlobalSearchPage 的既有源集合）。 |
| Q-7 | 自定义增益滑条数量与范围？ | 3 个（低/中/高），−12 ~ +12 dB，步进 1；拖动即切到 `custom` 并持久化。 |
| Q-8 | 预设具体参数值是否可试听微调？ | 是：参数集中在 `equalizer.ts` 的 `EQUALIZER_PRESETS` 表内，实现时以试听为准微调，不硬编码在 UI。 |

---

## 8. 交付与回归

- **范围**：REQ-1 ~ REQ-4（P0）一次性完成；REQ-5（P1）顺带；P2 视时间。
- **回归基线**：现有 40+ files / 350+ tests 全绿；新增测试覆盖：候选检索三态（0/1/多）、候选选择缓存（身份键）、候选排序、Wikimedia 短超时降级、网络音源三源聚合、均衡器新预设参数与 custom 增益持久化、歌词同步 seek ≤300ms 回归。
- **检查项**：`npm test`、`npm run typecheck`、`npm run dist` 通过；手动验证歌词候选选择 + 同步、网络音源中文检索、音效预设/自定义增益听感与重启保留。
