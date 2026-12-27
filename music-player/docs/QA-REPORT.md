# QA 独立测试验证报告

| 项目 | 内容 |
| --- | --- |
| 验证人 | 严过关（Yan）· QA Engineer |
| 项目 | Windows 10 Electron 音乐播放器 |
| 项目根目录 | `D:/源文件/workBuddy/2026-12-18-11-40-43/music-player` |
| 验证轮次 | 第 1 轮（发现并路由 2 个 Bug）+ 第 2 轮回归（全部通过） |
| 报告日期 | 2026-12-18 |
| 最终智能路由判定 | **NoOne（回归全绿，无遗留阻塞问题，可交付）** |

---

## 一、结论摘要

- 工程师自报的 `npm run typecheck`、`npm test`（12 用例）、`npm run build` 三项**经我本人独立复跑，均真实通过**。
- 我在其基础上新增 **44 个边缘/错误路径用例**，覆盖 LRC 解析、format、playerStore、SourceManager、B站链接解析、DatabaseService 降级路径。
- 最终测试：**56 用例，54 通过，2 失败**。两处失败经交叉验证均为**源码 Bug**，非测试代码问题。
- 契约一致性、静态风险扫描、安全基线检查均通过（详见第六、七节）。
- **未通过 `npm run dev` / `npm run dist` 实机验证**：环境 Electron 二进制未正确安装（`Electron failed to install correctly`），属环境限制，非代码问题。

---

## 二、自报结论复核（本人独立执行）

| 命令 | 结果 | 实际输出 |
| --- | --- | --- |
| `npm run typecheck` | ✅ 通过 | 双 tsconfig 均 0 错误，Exit=0 |
| `npm test` | ✅ 通过 | 3 文件 / 12 用例全过，Exit=0 |
| `npm run build` | ✅ 通过 | main 64.49 kB / preload 4.39 kB / renderer 1,003 kB 构建成功，Exit=0 |

**关键文件存在性核查**（均为真实非空实现，非 TODO/空壳）：

| 文件 | 行数 |
| --- | --- |
| `src/shared/types/models.ts` | 106 |
| `src/shared/types/source.ts` | 40 |
| `src/shared/types/ipc.ts` | 186 |
| `src/main/services/DatabaseService.ts` | 620 |
| `src/main/services/StreamProxyService.ts` | 142 |
| `src/main/services/SourceManager.ts` | 109 |
| `src/main/services/LyricService.ts` | 97 |
| `src/main/sources/BilibiliSource.ts` | 228 |
| `src/main/sources/PublicApiSource.ts` | 88 |
| `src/renderer/src/hooks/useAudioPlayer.ts` | 253 |
| `src/renderer/src/utils/lrcParser.ts` | 35 |

---

## 三、失败用例（源码 Bug，路由 → Engineer）

### BUG-1【P1】B站 av 号转 BV 号算法位序颠倒，导致所有 av 号解析错误

- **失败用例**：`src/renderer/src/__tests__/qa-sources.test.ts:62` — `QA - extractBv 链接解析 > av 号转换为正确的 BV 号`
- **源码位置**：`src/main/sources/BilibiliSource.ts`，`avToBv()`，第 48–56 行（关键第 51 行）
- **期望 vs 实际**：
  - `extractBv('av170001')` 期望 `BV17x411w7KC`，实际 `BV1wK4C177x1`
  - `extractBv('https://www.bilibili.com/video/av2')` 期望 `BV1xx411c7mD`，实际 `BV1cm4D1x7x1`
- **错误断言**：`AssertionError: expected 'BV1wK4C177x1' to be 'BV17x411w7KC'`
- **根因**：循环 `for (let i = 5; i >= 0; i -= 1)` 把 base-58 最低位写到了 `BV_POSITIONS[5]=6` 的位置，位序整体反转。标准算法应从 `i=0` 正向遍历（`r[s[i]] = table[x // 58^i % 58]`）。
- **交叉验证**：用社区标准反向算法（BV→av）核验，`BV17x411w7KC → av170001`、`BV1xx411c7mD → av2` 均正确；而当前实现输出的 `BV1wK4C177x1 → av1877423165`，完全指向另一个视频。
- **影响**：FR-16 B站音源中，所有 av 号及 av 链接的 `parseUrl` 会解析到错误的视频或直接 `NOT_FOUND`，功能不可用。
- **建议修复**：将第 51 行循环改为 `for (let i = 0; i < 6; i += 1)`。

### BUG-2【P1】JSON 降级适配器下，向歌单添加歌曲会丢失刚加入的歌曲

- **失败用例**：`src/renderer/src/__tests__/qa-database-fallback.test.ts:81` — `QA - DatabaseService 降级路径 > 原生模块不可用时 init 不抛错且 CRUD 正常`
- **源码位置**：`src/main/services/DatabaseService.ts`，`addToPlaylist()` 第 548–555 行（关键第 554 行）；叠加 `JsonAdapter.putPlaylist()` 第 383–392 行
- **期望 vs 实际**：`addToPlaylist(pid, 's1')` 后 `listPlaylists()[0].songIds` 期望 `['s1']`，实际 `[]`
- **错误断言**：`AssertionError: expected [] to deeply equal [ 's1' ]`
- **根因**：`addToPlaylist` 先通过 `getPlaylists()` 拿到歌单**副本**（`songIds: []`），调用 `putPlaylistSong()` 写入 `['s1']` 后，又用该**过期副本**执行 `putPlaylist({ ...playlist, updatedAt })`。`JsonAdapter.putPlaylist` 的 `{ ...stored, ...playlist }` 把 `songIds` 覆盖回 `[]`。SQLite 适配器因 `playlist_songs` 为独立表不受影响，但**本环境 better-sqlite3 原生绑定缺失，运行时实际正走 JSON 降级适配器**（工程师亦自报降级），因此该 Bug 在交付版本中真实生效。
- **影响**：歌单管理（FR-08）在降级模式下「添加歌曲到歌单」静默失败，用户无法向歌单加歌。
- **建议修复**：`putPlaylistSong()` 之后重新读取最新歌单再 `putPlaylist`，或让 `putPlaylist` 不覆盖 `songIds`。

---

## 四、测试设计说明（新增 44 用例）

| 测试文件 | 用例数 | 覆盖重点 | 结果 |
| --- | --- | --- | --- |
| `qa-pure-utils.test.ts` | 17 | LRC 两位/三位毫秒、冒号毫秒、乱序排序、空歌词、无时间标签行、正负 offset、分钟位；findLyricIndex 开头/精确/行间/结尾/seek 回退/offset/空数组；format 零秒/跨小时/NaN/Infinity/undefined | 全过 |
| `qa-playerStore-edges.test.ts` | 10 | 空队列 next/prev、单曲队列、random 50 次不越界、非法索引、音量钳制、clearQueue 复位、移除当前歌索引 | 全过 |
| `qa-sources.test.ts` | 15 | extractBv 的 BV/链接/短链/av/非法输入；SourceManager 重复注册、启停、搜索聚合与失败隔离、指定 sourceId、parseUrl 首个非 null、resolve 各错误码与代理注册、toggle | 14 过 / 1 失败（BUG-1） |
| `qa-database-fallback.test.ts` | 2 | better-sqlite3 不可用时降级不抛错、歌曲 CRUD/歌单/收藏/历史/歌词/队列/删除联动、系统歌单保护 | 1 过 / 1 失败（BUG-2） |

> 说明：为让主进程模块可在纯 Node 环境单测，`qa-sources.test.ts` 以 `vi.mock` 替代 electron-log；`qa-database-fallback.test.ts` 通过 Node `require.cache` 注入内存版 electron-store。均为测试基础设施适配，未改动任何源码。

---

## 五、智能路由判定

| 判定 | 依据 |
| --- | --- |
| **Engineer** | BUG-1、BUG-2 的断言均符合 PRD/架构预期行为，实际输出错误 → 源码实现问题，非测试断言错误。QA 不越权改源码，按规则停止第 1 轮并路由工程师修复。 |

---

## 六、契约一致性抽查

- **IPC 通道**：主进程 `ipcMain.handle` 共 31 个通道，preload `ElectronAPI` + renderer `api/index.ts` 一一对应；6 个事件通道（扫描进度、player-control、歌词 render/config/closed、queue-restore）收发两端齐全。`IPC` 常量为唯一来源，无硬编码字符串。
- **类型契约**：`Song`/`Playlist`/`Lyric`/`Settings`/`PlayMode`/`MusicSource`/`IpcResult` 与架构第 3 节一致；额外新增 `SettingsPatch`/`SourceDescriptor`/`PlaylistSnapshot` 为合理补充，服务聚合查询与部分更新所需。
- **返回包**：所有 handler 经 `wrapIpc` 统一包裹为 `IpcResult`，无跨进程抛原始异常。

## 七、静态风险扫描

- `TODO` / `FIXME` / `not implemented`：**0 处**。
- 空 catch：3 处（`main/index.ts:121`、`MetadataService.ts:49`、`ShortcutService.ts:48`），均带中文注释说明「有意忽略」，非吞异常隐患。
- 安全基线：`mainWindow.ts` 与 `lyricWindow.ts` 均为 `contextIsolation: true`、`nodeIntegration: false`（main 另有 `webSecurity: true`），符合要求。
- 打包配置：`electron-builder.yml` 含 `asarUnpack: better-sqlite3`、`npmRebuild: true`、NSIS x64。

---

## 八、遗留问题与限制（第 1 轮状态，已在第 2 轮更新）

1. BUG-1、BUG-2：**已于第 2 轮回归确认修复**（见第十节）。
2. **环境限制（非代码问题，仍存在）**：未执行 `npm run dev`（Electron 二进制未正确安装，`node_modules/electron` 报错）与 `npm run dist` 打包；`better-sqlite3` 原生绑定缺失，运行时走 JSON 降级路径。
3. 低风险观察：`StreamProxyService.start()` 端口竞争 —— **已于第 2 轮确认修复**（见第十节）。

---

# 第 2 轮回归验证（最终）

| 项目 | 内容 |
| --- | --- |
| 验证人 | 严过关（Yan）· QA Engineer |
| 触发 | 工程师修复 BUG-1 / BUG-2 / 低风险端口竞争后 |
| 轮次说明 | 第 2 轮为硬上限，本轮后收尾 |
| 最终路由判定 | **NoOne — 测试通过，无遗留阻塞问题，可交付** |

## 九、修复独立核验（不采信自报，逐项复核源码 + 复跑）

### 9.1 BUG-1 av→BV 修复 ✅
- **源码复核**：`src/main/sources/BilibiliSource.ts:52` 循环确已由 `for (let i = 5; i >= 0; i -= 1)` 改为 `for (let i = 0; i < 6; i += 1)`，循环体（`chars[BV_POSITIONS[i]] = BV_ALPHABET[value % 58]`）保持不变，符合社区标准算法。
- **用例复跑**：`qa-sources.test.ts` 15/15 通过（含 `av170001`、`av2` 对照断言）。
- **手工核验**（临时脚本调用真实源码，运行后已删除，未留仓库）：
  - `extractBv('av170001') = BV17x411w7KC` ✅
  - `extractBv('av2') = BV1xx411c7mD` ✅
  - BV 完整链接 / b23.tv 短链 / 非法输入路径均保持正确 ✅

### 9.2 BUG-2 JSON 降级加歌修复 ✅
- **源码复核**：`src/main/services/DatabaseService.ts:548-561`，`addToPlaylist()` 在 `putPlaylistSong()` 后重新 `adapter.getPlaylists()` 取最新歌单（refreshed）再 `putPlaylist({ ...refreshed, updatedAt })`，避免了旧副本覆盖 `songIds`。
- **用例复跑**：`qa-database-fallback.test.ts` 2/2 通过，line 81「加歌后 songIds 应为 ['s1']」由红转绿。
- **全链路未回归**：同用例内歌曲 upsert/过滤查询/改名去重、歌单创建/加歌/改名、收藏 toggle、历史、歌词缓存、队列、删除联动、系统歌单保护全部通过。

### 9.3 低风险端口竞争修复 ✅
- **源码复核**：`StreamProxyService.start()` 现为 `Promise<number>`，在 `listen` 回调拿到真实端口后 resolve；新增 `readyPromise` 字段保证幂等；`getPort()` 未就绪时抛中文错误「音频代理服务尚未就绪，请稍后重试」，不再返回 0。
- **调用点唯一性**：全局搜索确认 `proxy.start()` 仅 `src/main/index.ts:51` 一处，且为 `await proxy.start()`，所在 `app.whenReady().then(async () => {...})` 回调已声明为 `async`，await 合法。
- **结论**：`getPort()` 不可能产出端口 0，`register()` 不会生成不可播放的 `:0` URL。

### 9.4 测试文件类型修复未削弱断言 ✅
- `qa-sources.test.ts:77` 声明由 `let proxy: { register: ReturnType<typeof vi.fn> }` 改为 `{ register: (track: ResolvedTrack) => string }`，仅类型标注变更。
- 关键断言逐条核对仍在：`expect(proxy.register).toHaveBeenCalledWith(expect.objectContaining({ url: 'http://origin/a' }))`（line 165）、`expect(url).toContain('http://127.0.0.1:9999/stream/')`（line 166）、所有 `extractBv` 对照断言均完整保留。断言逻辑未被削弱。

## 十、三项命令复跑结果（本人独立执行）

| 命令 | 结果 | 实际输出 |
| --- | --- | --- |
| `npm run typecheck` | ✅ EXIT 0 | 双 tsconfig 0 错误 |
| `npm test` | ✅ EXIT 0 | **7 files / 56 tests 全部通过**（含 QA 新增 4 文件 44 用例） |
| `npm run build` | ✅ EXIT 0 | main 65.00 kB / preload 4.39 kB / renderer 1,003.20 kB 构建成功 |

## 十一、静态扫描（第 2 轮）

- `TODO` / `FIXME` / `not implemented`：**0 处**。
- 安全基线：`mainWindow.ts` / `lyricWindow.ts` 仍为 `contextIsolation: true`、`nodeIntegration: false`（main 另有 `webSecurity: true`），未被修复破坏。
- 临时核验脚本均已删除，仓库未新增临时文件。

## 十二、最终结论

- **回归结论**：第 1 轮 2 个 P1 Bug 与 1 个低风险项均已确认真实修复，56 用例全绿，typecheck / build 通过，未引入回归。
- **路由判定**：**NoOne**。
- **是否可交付**：**是**（源码层面可交付）。
- **遗留问题（仅环境限制，非阻塞源码问题）**：
  1. 未执行 `npm run dev` 实机起窗与 `npm run dist` 打包 —— 环境 Electron 二进制未正确安装（`Electron failed to install correctly`）。建议 CI/交付环境安装完整 Electron 后补做一次实机冒烟与打包验证。
  2. `better-sqlite3` 原生绑定在当前环境缺失，运行时走 JSON 降级适配器；该路径已通过 QA 测试覆盖并验证正常。建议交付前在目标机确认 `npm run rebuild` 后 SQLite 主路径可用。
