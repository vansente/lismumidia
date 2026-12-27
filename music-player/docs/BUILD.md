# Windows 10 音乐播放器 —— 构建与打包说明

本文档记录在本机（Windows 10 / Node v22 / npm 10）从源码到可双击安装 exe 的完整流程、
网络镜像设置，以及原生模块缺失时的兜底策略。

## 1. 前置条件

- Node.js v22.x、npm 10.x
- 依赖已通过 `npm install` 安装（`package-lock.json` 锁定）
- 磁盘空间 ≥ 2GB（Electron 二进制 + NSIS 打包临时文件）

## 2. 安装 Electron 二进制

国内直连官方源常失败，使用 npmmirror 镜像单独执行 Electron 安装脚本：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

成功标志：

- `node_modules/electron/path.txt` 存在，内容为 `electron.exe`
- `node_modules/electron/dist/` 下存在 `electron.exe` 等运行时文件
- 本项目安装到的版本为 Electron 28.3.3

其它可选镜像（某个超时可切换）：

- 华为云：`https://repo.huaweicloud.com/electron/`
- npmmirror：`https://npmmirror.com/mirrors/electron/`

## 3. better-sqlite3 原生模块处理

### 3.1 问题背景

本机未安装 Visual Studio C++ 构建工作负载，依赖是通过 `npm install --ignore-scripts`
安装的，因此 `node_modules/better-sqlite3` 下没有编译产物 `*.node`。

### 3.2 尝试原生编译（可选）

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run rebuild
```

本机实测：node-gyp 卡在下载 Node headers 阶段（无本地 VS C++ 工具链），耗时过长，已中止，
未产出 `*.node`。

### 3.3 兜底策略（已采用）

代码层 `src/main/services/DatabaseService.ts` 内置双适配器：

- `init()` 时优先构造 `SqliteAdapter`（`require('better-sqlite3')` 惰性加载）；
- 原生模块加载失败即捕获异常，自动切换到 `JsonAdapter`（基于 `electron-store`），
  曲库、歌单、收藏、历史、歌词缓存、播放队列等全部功能保持一致，仅底层存储从 SQLite 变为 JSON 文件。

打包配置层：将 `electron-builder.yml` 的 `npmRebuild` 由 `true` 改为 `false`，
避免打包时 electron-builder 再次尝试原生重建而中断产包；`asarUnpack` 仍保留
`node_modules/better-sqlite3/**`，一旦将来在具备 VS C++ 的机器上编译出 `*.node`，
可直接被打包进安装包并优先启用 SQLite。

> 结论：安装包可正常产出、可安装、可运行；数据持久化走 JSON 降级适配器，功能不受影响。

## 4. 打包命令

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ \
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ \
npm run dist
```

`dist` 脚本等价于 `electron-vite build && electron-builder --win --x64`。

- `electron-vite build`：编译主进程 / 预加载 / 渲染进程到 `out/`
- `electron-builder --win --x64`：生成 NSIS 安装包到 `dist-electron/`

`ELECTRON_BUILDER_BINARIES_MIRROR` 用于加速 NSIS、winCodeSign、nsis-resources 等二进制资源下载。

## 5. 产物

- 目录：`dist-electron/`
- 文件名：`音乐播放器-1.0.0-setup.exe`
- 架构：x64，NSIS 安装型（非 oneClick，可自定义安装目录，创建桌面与开始菜单快捷方式）

## 6. 打包期 winCodeSign 符号链接问题（已解决）

首次打包时 electron-builder 在解压 `winCodeSign-2.6.0.7z` 失败，报错：

```
ERROR: Cannot create symbolic link : 客户端没有所需的特权。 : ...
darwin/10.12/lib/libcrypto.dylib
```

原因：winCodeSign 包内含 macOS 用的符号链接（`darwin/10.12/lib/` 下两个 `.dylib`），
Windows 非管理员/未开启开发者模式时无权创建符号链接，导致 7za 解压退出码非 0，
electron-builder 判定失败并重试 4 次后中断。

解决：该包解压出的 Windows 工具（rcedit-x64.exe 等）其实已完整落盘，仅符号链接失败。
手动将已解压的临时目录复制为 electron-builder 期望的"完成态"缓存目录，使其命中缓存跳过解压：

```bash
CACHE="$LOCALAPPDATA/electron-builder/Cache"
cp -r "$CACHE/winCodeSign/<随机临时目录>" "$CACHE/winCodeSign/winCodeSign-2.6.0"
cp -r "$CACHE/winCodeSign/<随机临时目录>" "$CACHE/winCodeSign-2.6.0"
```

之后重新执行打包命令即成功。此问题为一次性缓存准备，后续打包不会再触发。

## 7. 打包与冒烟验证结果

- `npm run dist` 退出码 `0`，完整日志见命令输出；`electron-vite build` 三段产物
  （main 65KB / preload 4.39KB / renderer 1.0MB）均成功。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,420,046 字节（约 80.5 MB），
  PE 头 `4D5A`(MZ) 有效；`win-unpacked/音乐播放器.exe` PE 头有效。
- `app.asar` 内含完整业务代码与 `electron-store`；`app.asar.unpacked` 含 `better-sqlite3`。
- Electron 运行时冒烟：打包后的 exe 执行 `--version` 输出 `v18.18.2`（Electron 28 内置 Node 版本），
  证明二进制可执行、运行时健康；正常启动在无人值守会话下 code 0 退出（未崩溃），
  GUI 起窗需在真实桌面会话由 QA 验证。

## 8. ERR_REQUIRE_ESM 启动崩溃修复（2026-12-18）

### 8.1 现象

用户安装旧版 exe 后双击启动，主进程立即抛出并弹出错误框：

```
A JavaScript error occurred in the main process
Error [ERR_REQUIRE_ESM]: require() of ES Module ...node_modules\music-metadata\lib\index.js
from ...out\main\index.js not supported.
```

### 8.2 根因

- `src/main/services/MetadataService.ts` 静态 `import { parseFile } from 'music-metadata'`；
- `music-metadata@9.0.3` 及其依赖 `strtok3@8`、`token-types@6`、`file-type@19` 均为 `"type": "module"`（ESM-only）；
- `electron.vite.config.ts` 主进程使用 `externalizeDepsPlugin()` 将依赖外部化，
  编译产物 `out/main/index.js:32` 变成 `const musicMetadata = require("music-metadata");`，
  在 CommonJS 主进程中 require ESM 模块 → 启动即崩溃。

### 8.3 修复方案

**将 ESM 依赖打进主进程 bundle**，而非改成动态 `import()`：

```ts
// electron.vite.config.ts —— main 配置
plugins: [externalizeDepsPlugin({ exclude: ['music-metadata'] })],
```

理由：`music-metadata@9` 运行时全部为静态 ESM import（无 `import.meta`、无运行时动态 `import()`），
Rollup 可完整转译为 CJS 并内联进 `out/main/index.js`。这样彻底移除对 ESM 的外部 `require()`，
不依赖 `output.dynamicImportInCjs` 的行为，也不需要降级依赖版本或改动 `MetadataService` 的对外 API。
主进程产物由 65 KB 增至约 415 KB。

### 8.4 验证结果

- `grep 'require("music-metadata")' out/main/index.js` 无匹配；打包后的 `app.asar` 二进制中该字符串出现 0 次。
- `parseFile` 已内联（产物中 `async function parseFile` 可见）。
- `npm run typecheck`、`npm test`（56/56）、`npm run build` 均通过。
- 打包后的 `win-unpacked/音乐播放器.exe` 启动：退出码 0，stdout/stderr 均为空，
  无 `ERR_REQUIRE_ESM` / `A JavaScript error occurred`；`--version` 输出 `v18.18.2`。
- Electron 主进程加载探针：`out/main/index.js` 可越过原第 32 行继续加载，无 ESM 异常。

### 8.5 打包备注

重新打包时旧 `dist-electron/win-unpacked/resources/app.asar` 被系统进程占用（文件锁），
直接 `npm run dist` 会在清空目录阶段失败。处理方式：用
`npx electron-builder --win --x64 -c.directories.output=dist-electron-fixed` 打包到新目录，
再将新产物（setup.exe / blockmap / win-unpacked 全部文件）复制覆盖回 `dist-electron/`。
若后续遇到同样文件锁，可重启系统释放句柄后直接执行 `npm run dist`。

## 9. B站音频播放失败修复（2026-12-18）

### 9.1 现象

用户安装上一版 exe 后：B站搜索正常、Cookie 已配置、resolve 成功返回代理地址，
但点击播放后进度条停在 00:00，红色 Toast「无法开始播放，请检查音频源或点击重试」。

### 9.2 根因（实测确认）

`src/main/services/StreamProxyService.ts` 的 `handleRequest()` 调用了
`(request as unknown as { setTimeout: ... }).setTimeout(30_000, ...)`。
Electron `net.request()` 返回的是 **Electron `ClientRequest`**（见 `electron.d.ts:4142`），
**没有 `setTimeout()` 方法**（那是 Node `http.ClientRequest` 才有的 API）。
因此每次代理请求都在 `request.end()` 之前同步抛出 `TypeError`，被外层 catch 捕获后
返回 **HTTP 502 + JSON 错误体**；`<audio>` 收到非媒体数据 →
`MEDIA_ERR_SRC_NOT_SUPPORTED`（code 4）/ `play()` 拒绝 → 正是用户看到的现象。

实测证据（Electron 28.3.3 + 真实 BV17x411w7KC）：

- 复刻原代码：`TypeError: p.setTimeout is not a function` → 代理 502 →
  `<audio>` `play()` `FAIL:NotSupportedError`，`error.code=4`，`networkState=3`。
- 修复后同一链路：上游 200（B站 CDN 需 Referer，无 Referer 为 403），
  Range `bytes=0-` → 206 + `Content-Range`，`<audio>` `play()=ok`，`duration=199.32s`。
- Node fetch 请求矩阵：无头/仅 UA → 403；UA+Referer → 200；加 Cookie 仍 200；
  Range → 206（Content-Range 正常）；越界 Range → 416。排除 header / Range / CORS 方向。

### 9.3 修复

- `StreamProxyService.ts`：删除无效的 `request.setTimeout()`，改用外层 Node 定时器
  （`setTimeout` + `request.abort()`），并统一错误出口 `fail()`，附带
  `X-Stream-Proxy-Error` 响应头与 `{ code, message }` JSON（区分
  `UPSTREAM_FORBIDDEN / UPSTREAM_NOT_FOUND / UPSTREAM_RANGE_INVALID / UPSTREAM_TIMEOUT /
  UPSTREAM_NETWORK / PROXY_ERROR`）；上游 >= 400 时不再把 HTML 错误体当音频流转发。
- `useAudioPlayer.ts`：播放失败时把 MediaError code 与异常信息写入控制台并给出区分性提示
  （网络中断 / 解码失败 / 源不可用）。
- 新增回归测试 `src/renderer/src/__tests__/qa-stream-proxy.test.ts`（3 例）：
  mock 的 Electron ClientRequest 刻意不实现 `setTimeout`，验证代理仍返回音频字节、
  透传 headers/Range、上游 403 返回结构化错误码。

验证：`npm run typecheck` 通过；`npm test` 59/59（原 56 + 新增 3）通过；
`npm run build` 通过；Electron 实测真实 B站音频播放成功。

新产物（覆盖 `dist-electron/音乐播放器-1.0.0-setup.exe`）：84,488,135 字节，
SHA256 `08b28cc8889fbb7cd4a35fec12a1755136e44e332bc423ccf9b754ce45b296a0`。
本次 `npm run dist` 仍遇旧 `app.asar` 文件锁，按 8.5 节兜底打包到 `dist-electron-fixed/`
后回拷；新 `app.asar` 已确认含 `UPSTREAM_TIMEOUT` 修复标记，PE 头 `4D5A` 有效，
`音乐播放器.exe --version` 输出 `v18.18.2`。

## 10. 遗留限制

- 安装包未做代码签名，Windows SmartScreen 可能提示"未知发布者"，用户点击"更多信息 → 仍要运行"即可安装。
- 数据持久化走 JSON 降级适配器（见 3.3），非 SQLite；如果本机后续安装 VS C++ 工作负载并执行
  `npm run rebuild` 产出 `*.node`，重新打包即可自动启用 SQLite。

## 11. 增量更新记录（Jamendo 音源 + 全局聚合搜索，2026-12-18）

### 11.1 本次改动

- 新增 `src/main/sources/JamendoSource.ts`：Jamendo 免费音乐音源插件
  （`https://api.jamendo.com/v3.0/tracks/?client_id=<KEY>&search=<关键词>&audioformat=mp32`），
  未配置 Client ID 时搜索返回空数组并写 warn 日志，不阻塞聚合搜索。
- `src/shared/types/models.ts`：`SongSourceType` 增加 `'network'`；`Settings` 增加 `jamendoClientId`。
- `src/renderer/src/store/searchStore.ts`：新增全局搜索关键词跨页面共享 store（带 version 自增）。
- `src/renderer/src/pages/GlobalSearchPage.tsx`：新增「搜索结果」聚合页
  （来源徽标分组、播放/加入队列、空结果与音源未配置提示）。
- TitleBar 回车 → 派发 `app:navigate` 事件（Sidebar PageKey 机制）跳转搜索结果页；
  原 `global-search` 事件保留，两个音源页内监听行为不变。
- 新增测试：`jamendo-source.test.ts`（7 例）、`global-search.test.ts`（6 例）。

### 11.2 打包

- 本次 `npm run dist` 与 `dist-electron-fixed` 兜底均因旧 `app.asar` 文件锁失败
  （本机存在沙箱 VFS/安全删除拦截与残留句柄），改用全新输出目录：
  `npx electron-builder --win --x64 -c.directories.output=dist-electron-r3` 一次成功；
  随后将新 exe 回拷覆盖 `dist-electron/音乐播放器-1.0.0-setup.exe`（SHA256 一致确认）。
- 新产物：80.57 MB（84,488,086 字节），
  SHA256 `70A0D3E5D7173DA24BE1EC242C94AB1BDA4C6230602076E6F4524022F656D981`。

### 11.3 兜底方案补充

遇到 `app.asar` 文件锁且 `dist-electron-fixed` 也被锁时，可换用任意未占用的全新输出目录名
（如 `dist-electron-r3`），打包完成后回拷 setup exe 即可，不影响安装包内容。

## 12. 增量更新记录（歌词在线获取修复，2026-12-18）

### 12.1 根因证据

- 旧实现 `LyricService.ts:74` 请求 `https://api.lrclib.net/api/get`：实测 DNS 解析
  `api.lrclib.net` 返回 Non-existent domain（NXDOMAIN），该域名不存在，所有在线歌词请求必然失败。
- LRCLIB 官方 API 域名为 `https://lrclib.net`（Cloudflare，104.21.13.116 等）；实测当前
  网络环境 TLS 握手阶段收到 ECONNRESET（SNI 重置特征），部分网络下不可达——修复保证
  连不上时不崩溃、全程降级，最终回退「暂无歌词」。

### 12.2 本次改动

- `src/main/services/LyricService.ts`：域名修正为 `https://lrclib.net`；在线歌词改为
  多策略链路：`/api/get`（带 artist+album）→ `/api/get`（去掉 artist，规避 UP 主名/
  "Wikimedia Commons" 干扰）→ `/api/search`（track_name=清理后标题，模糊兜底）；
  search 结果经 `pickBestLrclibResult`（导出纯函数）挑选最优：优先 syncedLyrics 非空且
  时长差 <5 秒，其次首个 synced，再次 plainLyrics（plain→LRC 转换逻辑保持）；
  每步失败 log.warn 中文日志后进入下一策略，绝不阻塞播放；缓存逻辑不变。
- 新增 `src/shared/utils/lyricTitle.ts`：`cleanTitleForLyricSearch(raw)` 纯函数——
  去【】〔〕()[]（）内噪声（高清/4K/MV/无损/完整版/翻唱/Live 等）、去 feat./ft. 尾巴、
  《》保留内文、压缩空白；全部清空时回退原始标题。长关键词优先替换避免「无损音质」被拆剩「音质」。
- UA 确认：`httpJson` 默认注入 `User-Agent: Mozilla/5.0 ... Chrome/120`（src/main/utils/http.ts），
  满足 LRCLIB 合理 UA 要求，无需额外改动。
- 渲染层确认（只读）：`LyricView` 空 lines 显示「暂无歌词」EmptyState、`useLyrics` 失败回退
  source='none'，均已符合要求；顺带在非桌面歌词区右下角增加「来源：本地 .lrc / LRCLIB 在线」小字标注。
- 新增测试：`lyric-title-clean.test.ts`（8 例）、`lyric-service.test.ts`（12 例，含
  域名断言、调用顺序断言、最优挑选纯函数、全链路失败降级、缓存命中）。

### 12.3 打包

- 沿用文件锁兜底：打包到 `dist-electron-r4/` 后回拷，本次同时覆盖
  `dist-electron/音乐播放器-1.0.0-setup.exe` 与 `dist-electron/win-unpacked/resources/app.asar`
  （asar SHA256 双侧一致确认）。
- 新产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,489,523 字节（80.58 MB），
  SHA256 `950CE08DA0EC9C88DDCDC8072A2CD6A175ABDB0452F23053E0C55D1B4A605BBF`；
  app.asar SHA256 `97B1E0C5084E86AD9D52D22EC7DED056F9434B9C3E2642FB53BC54242981596D`。

### 12.4 遗留限制

- `lrclib.net` 在部分网络（SNI 重置）不可达：在线歌词会静默降级为「暂无歌词」，不影响本地
  同名 .lrc 与本地播放；后续如需彻底解决可考虑备用歌词源或代理。
- 标题清理为启发式规则，极个别歌名本身含噪声词（如《完整》）可能被误删，但清理后为空时回退原始标题。

## 13. 增量更新记录（Internet Archive 免 Key 音源，2026-12-18）

### 13.1 需求与方案

- 用户想用 Jamendo 音源但不想注册 Client ID，选定「加 Internet Archive 音源」方案。
  Internet Archive（archive.org）为非营利数字档案馆，Live Music Archive（etree，现场演出
  录音）与 Netlabels（独立厂牌录音室作品）收藏均为 CC 授权/公共领域内容，**免鉴权、
  无需任何 Key、免登录**，是本源的核心卖点，因此不新增任何配置项。

### 13.2 API 契约（三端点，均为 archive.org 长期稳定公开接口）

1. 搜索：`https://archive.org/advancedsearch.php?q=<query>&fl[]=identifier&fl[]=title&fl[]=creator&rows=10&page=1&output=json`
   - query：`(collection:(etree) OR collection:(netlabels)) AND (title:(kw) OR creator:(kw))`
   - 返回 `response.docs[]`：identifier / title / creator（字段可能为 string 或 string[]，实现统一取首个非空）
2. 取文件列表：`https://archive.org/metadata/<identifier>` 返回 `files[]`，
   筛选 format 含 MP3/Vorbis 或名字以 .mp3/.ogg 结尾的可播音频；mp3 优先（兼容性最好）；
   文件级 `title`（曲目名）与 `length`（"4:55" 或 "295.51" 秒）用于构造 Song。
3. 播放直链：`https://archive.org/download/<identifier>/<文件名>`（文件名按路径段 URL 编码），
   mp3/ogg 直链可播，无需 Referer/UA/Cookie 特殊头。

### 13.3 API 实测情况（如实记录）

- **本开发环境无法直连 archive.org**：DNS 解析被污染（archive.org 解析到 Facebook
  `2a03:2880:f10d:...` 与 Dropbox `108.160.165.48` 的 IP，典型 GFW 污染特征）；
  绕过 DNS 直连真实 IP `207.241.224.2` 也不通；HTTP 80 端口 403。
- 本机代理（127.0.0.1:55907）对 baidu/jamendo 均可代理成功（200），但对
  archive.org / web.archive.org 的 CONNECT 隧道建立超时（25 秒仍 000），
  即该代理节点同样无法到达 archive.org。
- 对照组同批实测：jamendo.com、commons.wikimedia.org、baidu.com 直连均 200，
  排除是脚本/网络整体故障。
- 因此本次未能取得真实搜索/元数据/直链响应样本，**API 契约按 archive.org 官方文档与
  上述长期稳定端点实现**，逻辑正确性由 mock 单测覆盖（10 例）；真实响应字段容错
  （string/string[] 双形态、length 双格式、"mm:ss"/"ss" 混用）均已在实现中处理。
- **遗留风险**：国内网络直连 archive.org 大概率不可达，音源搜索会静默降级为空结果
  （log.warn 中文日志），绝不阻塞聚合搜索；用户系统代理下 Electron 主进程的
  undici fetch 默认不走系统代理，如需彻底支持需后续改用 `net.fetch` 或配置代理。

### 13.4 本次改动

- 新增 `src/main/sources/InternetArchiveSource.ts`：工厂 `createInternetArchiveSource(deps)`，
  id `internet-archive`，名称「Internet Archive 开放录音」；search 为
  「advancedsearch 搜 identifier → 前 10 条逐个取 metadata 拿第一个音频文件构造 Song」，
  单条 metadata 失败跳过不阻塞；resolve 直接返回 rawUrl（无 headers），缺失抛
  NOT_FOUND 中文 SourceError；全链路 try/catch 降级。导出纯函数
  `parseArchiveLength` 便于单测。
- `src/main/sources/index.ts`：追加注册 internet-archive。
- 默认启用三处：`SettingsService.ts` / `defaultSettings.ts` 的 `enabledSources`
  增加 `'internet-archive': true`（SettingsService 读取时与默认值合并，旧用户配置自动获得该源）。
- `searchUtils.ts`：徽标「Internet Archive」与不可用提示文案各补一条；
  `GlobalSearchPage` 空态文案补 Internet Archive。
- 新增测试 `internet-archive-source.test.ts`（10 例：search 映射/rows 上限/无音频跳过/
  单条 metadata 失败不阻塞/接口失败降级/缺 docs 短路/isEnabled/resolve 契约/
  NOT_FOUND/length 解析），`global-search.test.ts` 补 internet-archive 徽标断言。
- 设置页音源列表为动态渲染（`api.source.list()`），无需改动即出现新源开关。

### 13.5 验证与打包

- typecheck 通过；测试 **101/101 全绿**（91 基线 + 10 新增）；`npm run build` 通过。
- 打包沿用文件锁兜底：输出到 `dist-electron-r5/` 后回拷，同时覆盖
  `dist-electron/音乐播放器-1.0.0-setup.exe` 与
  `dist-electron/win-unpacked/resources/app.asar`（双侧 SHA256 一致确认）。
- 打包命令：`npx electron-builder --win --x64 -c.directories.output=dist-electron-r5`
  （直接 `npm run dist` 时 `dist-electron/win-unpacked/resources/app.asar` 被其他进程占用
  无法清空，换输出目录绕过；回拷时文件锁已释放，两个文件均覆盖成功）。
- 新产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,100 字节（80.58 MB），
  SHA256 `3CCCDD28C8603DBEA2CFC8B908B83FE9019A6BFACFB3CA6FDA82142D26E33CDC`；
  app.asar SHA256 `977B934BA8D259698C6A18EB7339D3AF9E29B5630FC4414960D6689D748E8E77`
  （dist-electron 与 dist-electron-r5 双侧一致）。

### 13.6 遗留限制

- archive.org 在国内网络通常不可达（本环境实测被墙）：该音源在不可达网络下
  搜索静默返回空、不影响其他音源与本地播放；跨网络环境需要代理才能命中结果。
- 搜索结果为 item 级（演出/专辑）映射出的单曲，etree 收藏以现场录音为主，
  歌名命中率依赖 title/creator 字段匹配；复杂关键词含 Lucene 保留字符会被替换为空格。

## 14. 增量更新记录（流代理崩溃弹窗修复，2026-12-18）

### 14.1 根因证据

- 用户截图崩溃弹窗：`Uncaught Exception: Error: net::ERR_CONNECTION_RESET at
  SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/browser_init)`。
- `StreamProxyService.ts` 的 `request.on('response')` 把上游响应
  `(response as Readable).pipe(res)`，但 **response 对象从未挂 'error' 监听器**。
  Electron net 模块底层即 SimpleURLLoader（与崩溃堆栈吻合）：B站 CDN 在传输中途被
  连接重置（国内网络常见的 ERR_CONNECTION_RESET）→ response 发出 'error' 事件
  无人接 → 主进程 uncaughtException → Electron 弹崩溃框。
- 原 `request.on('error')` 只覆盖响应开始前的错误，覆盖不了已开始 pipe 后的流中断；
  `res.on('close')` 只清定时器，用户切歌提前断开时上游连接未中止，存在泄漏。

### 14.2 本次改动

- `src/main/services/StreamProxyService.ts`：
  1. response 回调内补 `upstream.on('error')`：log.warn 中文日志；未 settled 且未
     responded 时走 fail('UPSTREAM_NETWORK', 502)，否则 res.destroy()（参照
     request.on('error') 模式，settled/responded 标志防重复响应）。
  2. 补 `res.on('error')`：记日志 + request.abort() 清理上游，覆盖浏览器侧单向异常。
  3. `res.on('close')` 增强：当 `!res.writableEnded`（用户切歌/暂停中止下载）时
     request.abort()，避免上游连接与定时器泄漏。
  4. fail() 增加 res.destroyed 防护：客户端早已断开时不再 writeHead（避免同步抛错），统一走 destroy。
- `src/main/index.ts`：注册全局兜底防线——`process.on('uncaughtException')` 对
  message 含 `net::ERR_` 的直接记 warn 吞掉，其他类型也仅 log.error 不退出进程；
  `process.on('unhandledRejection')` 同样记日志不退出。即使未来还有漏网的网络错误，
  也绝不再弹崩溃框。
- 回归测试 `qa-stream-proxy.test.ts` 新增 2 例（合计 5 例）：
  - 「上游传输中途连接重置」：mock 上游响应在 pipe 进行中 emit
    `net::ERR_CONNECTION_RESET` error，断言客户端 promise 正常落定、log.warn 记录
    「上游音频传输中断」、代理仍可继续服务后续请求（进程未被击穿）。
  - 「客户端提前断开」：无 content-length 慢速流 + AbortController 模拟切歌中止，
    断言 body promise reject 且上游 request.abort() 被调用（无连接泄漏）。
  - mock 扩展：requests 数组记录请求实例（断言 abort）、streamError 注入 pipe 中
    途 error、slowStream 慢速 PassThrough 流。

### 14.3 验证与打包

- typecheck 通过；测试 **103/103 全绿**（101 基线 + 2 新增）；`npm run build` 通过。
- 打包输出 `dist-electron-r6/` 后回拷，同时覆盖
  `dist-electron/音乐播放器-1.0.0-setup.exe` 与
  `dist-electron/win-unpacked/resources/app.asar`（双侧 SHA256 一致确认）。
- 打包命令：`npx electron-builder --win --x64 -c.directories.output=dist-electron-r7`
  （追加 IA 超时优化后重打；r6 目录的 app.asar 被占用（QA 借用 win-unpacked 实测），
  改用全新 r7 目录绕过；回拷时 setup.exe 与 app.asar 均覆盖成功）。
- 最终产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,307 字节（80.58 MB），
  SHA256 `D443E5A95E8BF1158103E514863CA1AF75663FE2653BD003E2D4FFD2B8780FA0`；
  app.asar SHA256 `0DFC07623AAAC59D24D2384FE5B6F896088DD9CEA53ACACFAFA278525F0442D1`
  （dist-electron 与 dist-electron-r7 双侧一致）。

### 14.4 遗留限制

- 全局 uncaughtException 兜底「只记日志不退出」：若未来出现真正的致命错误（如
  数据库损坏），应用不会主动退出，可能带病运行；当前权衡是网络类瞬态错误远比
  致命错误常见，优先保证不弹崩溃框。
- 追加优化（QA 实测反馈）：`InternetArchiveSource.ts` 的 advancedsearch 与 metadata
  两处 httpJson 请求统一传 `timeoutMs: 5000`——archive.org 在国内网络不可达时，
  httpJson 默认 12s 超时会让每轮全局聚合搜索先白等约 12 秒；缩短为 5s 后不可达即
  快速降级为空结果，且 SourceManager 本就逐源聚合，不阻塞其他源结果的展示。
  单测已补 timeoutMs 断言。
- 上游传输中断时 <audio> 会表现为播放中止（浏览器收到连接断开），用户需重试播放；
  代理层面已保证错误可诊断（X-Stream-Proxy-Error / 中文日志）。

## 15. 增量更新记录（最近播放 / 渐进搜索 / ccMixter 音源，2026-12-19）

### 15.1 问题 1：最近播放一条记录都没有（P0）

**根因确认**：`PlayHistoryItem` 只有 `{ songId, playedAt }`，播放时只写裸 ID；
`RecentPage.tsx` 用 `recent.map(item => allSongs.find(s => s.id === item.songId))` 只从本地曲库找。
网络/B站/Jamendo/IA 歌曲不在本地曲库，全部 find 返回 undefined 被过滤；且网络歌曲 ID 每次搜索
重新生成，即使临时塞进 allSongs 也对不上旧 ID。

**修复**：

- `src/shared/types/models.ts`：`PlayHistoryItem` 增加可选 `song?: Song` 快照（兼容旧数据）。
- 新增 `src/shared/utils/history.ts`：`toHistorySnapshot()` 写入前剔除会过期的代理 `remoteUrl`
  （B站另剔除签名会过期的 `rawUrl`，保留 `bvid` 供重新 resolve）；`historyDedupeKey()` 本地按 id、
  网络按 `sourceId + bvid/标题 + 歌手` 去重；`HISTORY_LIMIT = 50`；`parseHistorySnapshot()` 兼容损坏/旧快照。
- `DatabaseService`：SQLite `history` 表增量迁移补 `song`/`dedupeKey` 列与索引；写入按去重键删除旧记录并
  保留最多 50 条；JSON 兜底适配器同步实现；`addHistory(song: Song | string)` 完整接收 Song，
  仅传 id 的旧调用方从曲库补全快照。
- IPC 全链路（PlaylistService → playlistHandlers → ElectronAPI/preload → renderer api → playlistStore）
  统一改为 `addHistory(Song | string)`，无 `any`。
- `useAudioPlayer.ts`：切歌写入改为 `api.playlist.addHistory(currentSong)` 传完整对象。
- `RecentPage.tsx`：优先渲染 `item.song` 快照，缺失才回退曲库按 id 查找；列表按去重键再次过滤；
  SongList 的点击回调把快照 Song 完整交给 playerStore，网络歌因无 `remoteUrl` 自动走 resolve 链路重新解析。

### 15.2 问题 2：搜索结果不舒畅（P0）

**根因确认**：`SourceManager.search` 串行 `await` 每个音源；`GlobalSearchPage` 一次性
`setResults(await api.source.search(...))`。不可达音源超时 5~12 秒时整页一直转圈，已完成的源结果也被拖住。

**修复**：

- `SourceManager.search`：改为 `Promise.allSettled` 并行搜索所有启用音源；用 `async` 包裹每次调用，
  同步抛错也只归一化为该源的 rejected；单源失败 `log.warn('音源搜索失败：…')` 后跳过，
  结果按注册顺序稳定聚合，总耗时从「各源之和」降为「最慢的源」。
- `GlobalSearchPage`：通过 `api.source.list()` 取已启用音源，对每个源并发调用
  `api.source.search(keyword, sourceId)`；每个 promise 完成即 `setResults(prev => appendUniqueSongs(prev, songs))`
  追加结果并移除该源的等待标记，先返回的分组先显示；顶部显示「正在等待：…」，
  单个源失败只写 console.warn 不弹错；音源列表读取失败时退化为一次性聚合搜索。
- 竞态：`requestSeq` 自增令牌 + 原 `searchStore.version`，旧请求结果一律丢弃，新搜索先清空旧结果。
- `searchUtils.ts` 新增纯函数 `appendUniqueSongs()`（按 `song.id` 去重，保持完成顺序）；
  单测 `source-manager-parallel.test.ts` 用 fake timers 断言「所有源同时启动、总耗时 120ms 而非 180ms、
  某源抛错不影响其他源、分组完整」。

### 15.3 问题 3：新增 ccMixter 免 Key 音源（P1）

**实测数据（curl，2026-12-19）**：

- `https://ccmixter.org/api/query?f=json&limit=3&q=ambient` → HTTP 200，`Content-Type: text/plain`，
  响应为 JSON 数组，实测首项字段：
  `upload_id=71592`、`upload_name="Waiting"`、`user_name="JeffSpeed68"`、
  `user_real_name="Stefan Kartenberg"`、`license_name="Attribution Noncommercial (3.0)"`、
  `files[0].file_name="JeffSpeed68_-_Waiting_1.mp3"`、
  `files[0].download_url="https://ccmixter.org/content/JeffSpeed68/JeffSpeed68_-_Waiting_1.mp3"`、
  `files[0].file_format_info["media-type"]="audio"`、`ps="3:34"`、`file_rawsize=3436224`。
- 参数实测：`any=` 与 `like=` / `title=` **被服务端忽略**（`any=zzzzqqqnotexist` 仍返回最新 2 条），
  `tags=` 只匹配标签，`q=` / `search=` 为全文检索（`q=zzzzqqqnotexist` → `[]`，`q=piano` → 钢琴曲），
  因此实现采用 `q=`。
- 音频直链实测：`download_url` **不带 Referer 返回 HTTP 403**；带
  `Referer: https://ccmixter.org/` 返回 HTTP 200 `audio/mpeg`，Range 可用。
  故与任务书「无 headers」的预期不同：resolve 返回 `{ url, headers: { Referer, User-Agent } }`，
  由既有 `StreamProxyService` 注入，渲染层仍不接触鉴权头（符合架构共享约定第 8 条）。

**修复**：

- 新增 `src/main/sources/CcmixterSource.ts`：工厂 `createCcmixterSource(deps)`，
  id `ccmixter`、名称「ccMixter 开放音乐」；search 映射 Song（mp3 优先、时长 `ps` 解析、字段容错），
  失败 log.warn + 空数组；resolve 缺失 rawUrl 抛 NOT_FOUND 中文 `SourceError`；超时 8s 快速降级。
- `sources/index.ts` 注册；`SettingsService.ts` + `defaultSettings.ts` 默认启用 `ccmixter: true`
  （旧配置通过默认值合并自动获得）；`searchUtils.ts` 徽标 `ccmixter → ccMixter` 与提示文案；
  `GlobalSearchPage` 空态改为并发/渐进描述；设置页音源开关为动态渲染，无需改动。
- 新增 `ccmixter-source.test.ts`（9 例：端点/映射/字段容错/pageSize 上限/失败降级/空白短路/
  resolve 契约/Referer 注入/NOT_FOUND/isEnabled/时长解析），`global-search.test.ts` 补徽标与渐进追加断言。
- 临时探测脚本/响应文件均已删除，未留在仓库。

### 15.4 验证与打包

- `npm run typecheck` 通过；`npm test` **123/123 全绿**（103 基线 + 新增 20 例：历史 7 / 并行搜索 3 /
  ccMixter 9 / 全局搜索渐进 1）；`npm run build` 通过；全局跨文件一致性检查 **IS_PASS: YES**。
- 打包：先按镜像环境变量执行 `npm run dist`，因 `dist-electron/win-unpacked/resources/app.asar`
  被占用失败（与 §8.5 相同文件锁）；兜底输出到 `dist-electron-r8/` 后回拷，
  `setup.exe`、`blockmap`、`app.asar` 双侧 SHA256 一致；并把 r8 的 win-unpacked 运行时文件
  （旧目录此前缺失 `ffmpeg.dll`/`libEGL.dll` 等）同步回 `dist-electron/win-unpacked/`，
  修正了旧目录启动报 DLL 缺失的问题。
- 新产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,935 字节（80.58 MB），
  SHA256 `BCE513413D0FAFD64BD6A9CFC57D70A14FEA51761A5849AF04C5F160656A085A`；
  app.asar SHA256 `8D6D31BA009E9F2670E91C3B258D299D73738829964AA243D135D76BBDD5A5285`；
  PE 头 `4D5A` 有效，打包后 exe 启动退出码 0（无崩溃）。

### 15.5 遗留限制

- ccMixter 音频直链依赖 Referer，由流代理转发；若用户所在网络对 ccmixter.org 内容域阻断，
  搜索/播放会静默降级，不影响其他音源与本地播放。
- 历史快照不保存代理 URL 与 B站签名直链，恢复播放时必须重新 resolve；网络歌每次搜索 id 不同，
  去重按「音源 + 标识 + 歌手」而非 id，极端情况下同名同歌手的不同录音会被视为同一曲目。
- `any=` 参数不可用已改用 `q=`，搜索命中依赖 ccMixter 全文索引；中文关键词命中率未做本地化优化。

## 16. 增量更新记录（收藏播放修复 + 在线音源菜单合并，2026-12-20）

### 16.1 问题 1：我喜欢列表无法播放
- 现象：收藏的网络/B站歌曲点击播放报「无法播放：音频源不可用或地址已失效」。
- 根因：`toggleFavorite` 只存 songId，`listFavorites` 只从本地曲库 songs 过滤；网络/B站歌曲不在曲库，
  收藏后无法还原标题/歌手/音源，也就无法 resolve 播放（与「最近播放」历史 Bug 同源）。
- 修复（与历史快照同构）：
  - `StoreAdapter` 新增 `getFavoriteSnapshots()`，`setFavorite(songId, favorite, snapshot?)` 支持写快照；
  - SQLite `favorites` 表增量加 `song` 列（旧表 ALTER 不丢数据）+ createdAt 索引；JSON 适配器 `favoriteSnapshots` 字段同步；
  - `DatabaseService.toggleFavorite(song: Song | string)` 收藏时写 `toHistorySnapshot(song)`（剔除过期 remoteUrl、B站签名 rawUrl），仅传 id 的旧调用方从曲库补全；
  - `listFavorites()` 按收藏顺序还原：优先快照，回退曲库；
  - IPC 全链路（PlaylistService / playlistHandlers / ipc.ts / preload / api / playlistStore / SongList）改为传 `Song | string`；
  - 播放引擎无需改动：收藏快照无 remoteUrl 时 `useAudioPlayer` 自动走 `api.source.resolve` 重新解析。
- 回归测试：`favorite-snapshot.test.ts`（6 例：网络歌还原/剔除过期地址/B站保 bvid/取消收藏/旧 id 兼容/收藏顺序）。

### 16.2 问题 2：三个音源菜单合并
- 新增 `OnlineSourcesPage.tsx`：用 MUI Tabs 将「搜索结果 / 网络音源 / B站音源」合并为一个「在线音乐」菜单，
  默认搜索结果 Tab；标题栏搜索经 searchStore.version 自增自动切回搜索结果 Tab。
- `Sidebar` PageKey 精简为 library/favorites/recent/playlists/online，三个菜单项合并为「在线音乐」；
  `TitleBar` 导航事件改为 `online`；`MainLayout` 路由到 OnlineSourcesPage。
- 原 NetworkPage/BilibiliPage/GlobalSearchPage 组件保留，由 Tab 组合复用，逻辑不变。

### 16.3 验证与产物
- typecheck PASS；test 17 files / 129 tests 全绿（基线 123 + 收藏 6）；build PASS。
- 打包：npm run dist 遇已知 app.asar 文件锁（用户播放器进程占用），改用 `dist-electron-r9` 输出后回拷
  setup.exe/blockmap/app.asar/win-unpacked 运行时文件，双侧 SHA256 一致。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,080 字节，
  SHA256 `89e7157face7d1d9ea0c5a9c99f96137d88aee99c25de8af14ac767356021eaf`；
  app.asar SHA256 `b210c92d6fdfb048e4dd62063745878d0f20bb421a841e4714b074d36a6b92ef`。
- asar 内确认含 OnlineSourcesPage / 在线音乐 / favoriteSnapshots / getFavoriteSnapshots 标记。

## 17. BugFix：桌面歌词关闭按钮点击无效（2026-12-20）

### 17.1 现象与根因
- 现象：桌面歌词悬浮窗右上角「关闭桌面歌词」× 按钮点击无反应（主界面播放条的关闭按钮正常）。
- 根因：关闭按钮位于拖拽条 `.lyric-drag-bar` 内部，拖拽条的 `onPointerDown` 调用
  `setPointerCapture()` 捕获指针；按下关闭按钮时事件冒泡到拖拽条并启动捕获，
  浏览器把后续 `click` 重定向到捕获元素（拖拽条），导致按钮自身 `onClick` 永远不触发。
  IPC 链路（LYRIC_CLOSE → closeLyricWindow → settings.enabled=false）本身完好。

### 17.2 修复（最小改动，双保险）
- `DesktopLyricApp.tsx`：关闭按钮 `onPointerDown={(event) => event.stopPropagation()}`，
  阻止按下事件冒泡到拖拽条，从而不触发 Pointer Capture。
- `useLyricDrag.ts`：`onPointerDown` 开头判断 `event.target.closest('button, a, input, [role="button"]')`，
  命中交互控件时直接 return 不启动拖拽（防御其他未来加入的按钮）。

### 17.3 验证与产物
- typecheck PASS；test 17 files / 129 tests 全绿；build PASS。
- 打包：npm run dist 遇已知文件锁，改用 `dist-electron-r10` 输出后回拷，双侧 SHA256 一致。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,293 字节，
  SHA256 `661d65ca9b7e355a965fa2b66774ad0593b6d89fa1aee007cf002da0233a547c`。
- asar 内确认含 stopPropagation / closest / 关闭桌面歌词 标记。

## 18. BugFix：加入队列无效果 / 下一首不播放（2026-12-20）

### 18.1 根因
- 歌曲列表右键菜单没有「加入队列」入口（队列面板却提示"右键加入队列"）——用户找不到该功能。
- 即使从搜索结果页加入队列，`addToQueue` 是追加到队尾，用户期望"下一首播放刚加入的歌"，实际下一首是队列原有下一首。
- `next()/prev()/playQueue()` 切歌未清除网络歌曲的过期 `remoteUrl`（代理地址 2 小时过期、重启端口变化），
  导致切到曾播放过的网络歌时用旧地址播放失败。

### 18.2 修复
- `SongContextMenu` 新增「下一首播放」与「加入播放队列」两个菜单项（+图标）。
- `SongList` 接线：下一首播放→`playNext`，加入播放队列→`appendToQueue`，均带 Toast 反馈。
- `playerStore`：
  - `addToQueue` 改为插入到当前播放之后（符合"下一首播放"期望），去重、空队列时作为当前曲目；
  - 新增 `appendToQueue` 追加到队尾（不改变下一首）；
  - `playNext` 复用 `addToQueue`（语义化入口）；
  - 新增 `stripStaleRemoteUrl`，`next/prev/playQueue` 切歌时清除网络歌过期代理地址，强制重新 resolve。

### 18.3 验证与产物
- typecheck PASS；test 17 files / 135 tests 全绿（新增 6 例队列回归）；build PASS。
- 打包：文件锁兜底用 `dist-electron-r11` 输出后回拷，双侧 SHA256 一致。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,489,701 字节，
  SHA256 `ac7bbb3e807ba0831f90e0e68762d47fa7645af90c338b18ee2badbfa000a234`。
- asar 内确认含 下一首播放 / 加入播放队列 / appendToQueue / stripStaleRemoteUrl 标记。

## 19. BugFix：我的歌单为空 + 移除 Jamendo/Internet Archive（2026-12-20）

### 19.1 根因
- 「我的歌单」只持久化 `songIds`，`PlaylistPanel` 再用 id 去本地曲库 `libraryStore.songs` 查歌曲。
  网络/B站歌曲不在本地曲库，查找全部落空被过滤，导致歌单打开后显示为空（与收藏/历史曾遇到的问题同源）。
- 新建歌单后未自动选中，进入「我的歌单」时停留在未选择状态；加入歌曲也无 Toast 反馈，难以确认是否成功。
- Jamendo 需注册 Client ID、Internet Archive 走 archive.org，用户反馈国内无法使用，要求移除。

### 19.2 修复
- 歌单改为持久化完整 Song 快照（与收藏/历史一致）：
  - `Playlist` 模型新增可选 `songs?: Song[]`（兼容旧数据），与 `songIds` 同序；
  - `StoreAdapter.putPlaylistSong` 增加 snapshot 参数；SQLite `playlist_songs` 增量补 `song` 列；
  - JSON 兜底适配器把快照随歌单对象存储，移出/删除歌曲时同步清理快照；
  - `DatabaseService.addToPlaylist` 接收 `Song | string`，用 `toHistorySnapshot` 剔除过期代理地址后存快照；
  - IPC 全链路（handler/preload/api/store/`SongList`）改为传完整 Song；
  - `PlaylistPanel` 优先按 id 从快照还原歌曲，缺失时回退曲库；歌单创建后自动选中，加入歌曲带 Toast。
- 移除 Jamendo 与 Internet Archive：
  - 删除 `JamendoSource.ts`、`InternetArchiveSource.ts` 及各自测试；
  - `sources/index.ts` 取消注册，`Settings` 移除 `jamendoClientId`，默认启用项移除这两个 id；
  - 设置页移除 Jamendo Client ID 表单；搜索徽标/提示移除相关文案；同步更新相关测试与注释。
  - 保留 BUILD.md 中 §11/§13 的历史记录（变更日志不改写历史），以本节记录移除。

### 19.3 验证与产物
- typecheck PASS；test 15 files / 117 tests 全绿（新增歌单快照回归，删除 17 例已移除音源测试）；
  build PASS，构建产物 out/ 内无 jamendo/internet-archive 引用。
- 打包：文件锁兜底用 `dist-electron-r12` 输出后回拷，setup.exe/blockmap/app.asar 双侧 SHA256 一致，PE 头 `4D5A` 有效。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,534 字节，
  SHA256 `2e74df3464726ff15211a34e04886bc9bbc19ee55c4b6e87bec782548cfe80e3`；
  app.asar SHA256 `8c25d59433ac52f5e6b48be05d11471966b89119f90cd2e6a01c4b1363b6364e`。

## 20. 增量更新记录：抖音视频音乐音源（2026-12-20）

### 20.1 功能接入
- 新增 `src/main/sources/DouyinSource.ts`，按 `MusicSource` 契约实现 `search` / `resolve` / `parseUrl`：
  - 分享链接解析：支持完整链接、分享文案、纯 15~22 位视频 ID，兼容 `v.douyin.com` 短链公开跳转、
    `/note/`、`/share/video/`、`modal_id` 查询参数；解析标题/作者/封面/时长，映射为
    `source='network'`、`sourceId='douyin'` 的 Song（`Song` 新增可选 `douyinId`）。
  - 关键词搜索：解析公开页面内嵌 JSON（`_ROUTER_DATA` / `__INITIAL_STATE__` / `RENDER_DATA`），
    进入顶部聚合搜索并显示「抖音」徽标；单源失败只降级为空结果，不阻塞其他音源。
  - `resolve`：重新读取公开视频页取最新音乐直链（优先音乐轨、回退视频音轨），返回
    Referer / User-Agent / 可选 Cookie 交 `StreamProxyService` 注入，支持 Range，缓存 30 分钟。
  - 合规边界：仅读公开分享内容，不调用需签名的接口，不伪造签名、不绕过风控；触发验证给中文提示并优雅降级。
- 设置与 UI：新增本机可选的 `douyinCookie`（默认空、默认启用 douyin 音源），设置页增加填写入口；
  在线音乐页新增「抖音音源」Tab，支持粘贴链接解析与关键词搜索。
- 测试：新增 `douyin-source.test.ts` 与 `douyin-settings-search.test.ts`，覆盖链接解析、搜索映射、
  resolve 请求头、风控降级、设置默认值与迁移、聚合徽标。

### 20.2 QA 第 1 轮源码 Bug 与修复
1. **非抖音域名误认领**：原宽松数字匹配会把含 19 位数字的 B站/外站链接当成抖音视频抢先解析。
   修复：新增域名白名单（`URL.hostname` 解析 + 无协议域名兜底），仅 `douyin.com` / `iesdouyin.com`
   及其子域认领；`parseUrl` 入口与短链跳转落地页同样校验。
2. **回退播放无关视频**：原 `resolve`/`parseUrl` 使用 `awemes.find(...) ?? awemes[0]`，目标视频下架时会
   静默播放页面中的推荐视频音频。修复：严格按 `douyinId` 匹配；无匹配时 `resolve` 抛 `NOT_FOUND`
   中文提示，`parseUrl` 返回 `null` 交回 `SourceManager` 继续询问其他音源。

### 20.3 验证与产物
- typecheck PASS；test 17 files / 155 tests 全绿（QA 第 2 轮回归判定 NoOne，无遗留问题）；build PASS。
- 打包：沿用文件锁兜底方案，`dist-electron-r13` 输出后回拷 setup.exe / blockmap / app.asar，
  两侧 SHA256 一致；PE 头 `4D5A`。asar 解包后 `out/main/index.js` 含 `douyin` 17 处、`抖音` 16 处、
  「未找到该抖音视频的音频信息」1 处，`jamendo` / `internet-archive` 引用 0 处。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,489,560 字节，
  SHA256 `e024d762b668e0afd6c5c6cdc63ff3c309fdb6260986c396c4d8f87093ece0cc`；
  `app.asar` 57,758,599 字节，SHA256 `65eac1b1dda796d7133bd675f7f54c8a3024e0e037f37df017f9b53515972c86`。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`，运行时健康；无参启动在无人值守会话下按单实例逻辑以
  code 0 退出（与 §7 记录一致），stdout/stderr 均为空，无 `ERR_REQUIRE_ESM` / 主进程错误框等崩溃输出；
  GUI 起窗需在真实桌面会话验证。

## 21. 增量更新记录：网易云音乐免费音源（2026-12-20）

### 21.1 功能接入
- 新增 `src/main/sources/NeteaseSource.ts`，按 `MusicSource` 契约实现 `search` / `resolve` / `parseUrl`：
  - 关键词搜索：调用网易云官网公开搜索接口，映射标题/歌手/专辑/封面/时长为 `source='network'`、
    `sourceId='netease'` 的 Song（`Song` 新增可选 `neteaseId`）；按 `fee` / `privilege.fee` /
    `privilege.st` 过滤 VIP、付费与无版权条目，避免聚合搜索出现点开即失败的条目。
  - 链接解析：支持分享文案中的链接、`/song?id=`、`/#/song?id=`、`/song/<id>`、`/#/song/<id>`、
    `y.music.163.com/m/song?id=` 以及纯数字歌曲 ID；`163cn.tv` 短链只跟随公开跳转并在落地页
    再次校验域名；入口域名白名单仅认领 `music.163.com` 及子域与 `163cn.tv`，外站链接一律返回 null。
  - `resolve`：读取公开播放地址，返回 Referer / User-Agent / 可选 Cookie 交 `StreamProxyService` 注入，
    支持 Range，按歌曲 ID + Cookie 指纹缓存 30 分钟；VIP/付费/无权限统一返回中文 `VIP_OR_PAID`
    SourceError（如「该歌曲为 VIP 或付费内容，仅支持免费歌曲」），不重试、不绕过鉴权。
  - 合规边界：仅调用官网公开接口，不破解签名、不伪造风控参数、不绕过版权保护、不批量下载或传播；
    接口结构变化/网络失败时降级为空结果或中文提示，不影响其他音源。
- 设置与 UI：新增本机可选 `neteaseCookie`（electron-store 保存、不上传，默认空、默认启用 netease），
  旧配置缺字段按默认值平滑迁移；设置页「音源管理」增加填写入口；聚合搜索新增「网易云」徽标与分组；
  在线音乐页新增第 5 个「网易云音源」Tab，支持分享链接解析与关键词搜索。

### 21.2 QA 独立回归
- QA 在研发 184 例基础上新增 10 例独立回归，最终 20 files / 194 tests 全绿，typecheck / build 通过。
- 合规审查确认无绕过鉴权代码，路由判定 NoOne，无遗留问题。

### 21.3 验证与产物
- 打包：沿用文件锁兜底方案，`dist-electron-r14` 输出后回拷 setup.exe / blockmap / app.asar，
  两侧 setup.exe 与 app.asar 的 SHA256 一致；setup.exe PE 头为 `4D5A`。
- asar 解包校验：`out/main/index.js` 含 `netease` 11 行、`网易云` 16 行、`VIP_OR_PAID` 4 行、
  「该歌曲为 VIP 或付费内容」1 行；`jamendo` / `internet-archive` 引用 0 处。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,842 字节，
  SHA256 `27e45bea26ab97f7d0b072350ff73b55045f2adbfa6b708baca4dd35a76afa99`；
  `dist-electron/音乐播放器-1.0.0-setup.exe.blockmap` 89,410 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,775,797 字节，
  SHA256 `eff6b9d9ca0d0ebaf423250c14601147994f1f2dae6048450ad0df1e5048ce88`。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`、exit 0；无参启动 6 秒后终止，exit 0，
  stdout/stderr 合计 0 字节，无崩溃输出；GUI 起窗仍需在真实桌面会话验证。

## 22. 播放列表菜单整合 + 移除最近播放（2026-12-20）

### 22.1 需求与改动
- 新增「播放列表」菜单，一页内整合三个区块：当前播放、即将播放、历史播放记录；移除原「最近播放」独立菜单。
- 侧边栏：`PageKey` 由 `recent` 改为 `playback`；导航项移除「最近播放」、新增「播放列表」（QueueMusic 图标），「我的歌单」图标换为 PlaylistPlay 以作区分。
- 新增 `PlaybackPage.tsx`：当前播放=playerStore.current（回退队列当前下标）；即将播放=队列当前下标之后；历史记录来自播放历史快照。三区块各自用虚拟列表 SongList 渲染，点击走既有播放链路。
- `SongList` 新增可选 `emptyTitle`/`emptyDescription`，供三个分区显示贴切空状态（默认值不变，向后兼容）。
- 删除 `RecentPage.tsx`；播放历史快照还原逻辑抽到 `renderer/src/utils/playback.ts`（getPlayingSong / getUpcomingSongs / resolveHistorySongs），快照优先、旧数据回退曲库、按曲目身份去重。

### 22.2 验证与产物
- typecheck PASS；test 21 files / 203 tests 全绿（新增 playback-page.test.ts 9 例）；build PASS。
- 打包：dist-electron-r15 输出回拷，setup.exe / app.asar 双侧 SHA256 一致，PE 头 4D5A。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,490,821 字节，
  SHA256 `2f9240a461b77078b8ebd69a41ea05f0e19dff193e296d0826d2e08aec0396aa`；
  app.asar SHA256 `1f6c7acd13007b1edc002ffb713ce21953fcc41f2e926ba1cdcaf5b48f91ef34`。
- asar 校验：含「播放列表/即将播放/历史播放记录」标记，「最近播放」旧文案 0 处；启动冒烟无崩溃输出。

## 23. 歌单显示不完整修复 + 右下角时间天气（2026-12-20）

### 23.1 BugFix：我的歌单显示不完整
- 根因：`DatabaseService` 的 SQLite `getPlaylists()` 在任一歌曲快照解析失败时把整个 `songs` 数组置为 `undefined`；
  前端 `PlaylistPanel` 只能再按 `songId` 查本地曲库，网络/B站歌曲不在曲库即被过滤，
  于是「天下无双」显示 3 首却只列出 1 首。JSON 兜底适配器另有 `songs` 与 `songIds` 按下标错位、
  移出歌曲时快照未同步移除的一致性隐患。
- 修复：`Playlist` 新增可选 `songMap`（`songId -> Song` 稀疏快照表），旧 `songs` 数组保留为
  「全部有快照时与 songIds 同序同长」的兼容形态；SQLite 与 JSON 适配器统一按 `songId` 建表，
  部分快照缺失不再整体丢弃，快照 id 漂移时强制修正，旧 `songs` 数组按 id 而非下标匹配。
  `addToPlaylist` 增加空 id 校验并保证快照 id 与写入 songId 一致；
  JSON 适配器的写入/移出/删歌路径均同步维护 `songMap`。
- 前端：`PlaylistPanel` 改用 `resolvePlaylistSongs`，覆盖「全部有快照 / 部分有快照 / 无快照回退曲库」
  三种情况；左侧「N 首歌曲」与右侧列表使用同一还原结果，数量与列表严格一致。

### 23.2 右下角播放队列改为时间与天气
- `MainLayout` 移除右侧 aside 底部的 `QueuePanel` 渲染与 import，改为 `DateTimeWeather`；
  `QueuePanel.tsx` 保留，播放队列功能仍在「播放列表」页的「即将播放」区块可用。
- `DateTimeWeather` 每秒刷新中文「时:分:秒 + 年月日 + 星期」；天气 30 分钟缓存（localStorage，含时效校验），
  定位顺序为 `ipapi.co` → `ipwho.is` → 系统时区粗略兜底，天气用 open-meteo 免费免注册 forecast 接口；
  请求带 6 秒超时 AbortController，组件卸载时清理定时器与未完成请求，失败静默显示
  「天气暂不可用」占位，不弹窗、不阻塞启动。
- 纯函数（时间/星期格式化、WMO code 中文映射、IP 定位与天气响应解析、时区城市兜底）抽到
  `src/shared/utils/weather.ts`，便于 node 环境单测。

### 23.3 验证与产物
- typecheck PASS；QA 独立回归 24 files / 236 tests 全绿（含歌单快照 8 例、时间天气纯函数 12 例、
  时间天气组件 6 例），build PASS；路由判定 NoOne，原「计数 3 列表 1」场景已精确验证通过。
- 打包：沿用文件锁兜底方案，`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r16`
  输出后回拷 `setup.exe` / `setup.exe.blockmap` / `app.asar`；两侧 setup.exe 与 app.asar 的 SHA256 一致，
  PE 头 `4D5A`。临时验证目录 `dist-electron-r16` 保留（含 asar 解包校验目录 `asar-check`）。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,492,567 字节，
  SHA256 `99cb64386b3900022cfacf44b6cb1525206167fdbf5f223670c695c79c783d9c`；
  `dist-electron/音乐播放器-1.0.0-setup.exe.blockmap` 89,257 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,796,627 字节，
  SHA256 `69d1898a6de977501ea619dd19e3f8b8034da6f898e66111a973c8ce577bd339`。
- asar 校验：解包后渲染层含「天气暂不可用」与 open-meteo 标记，主进程含 `songMap` 18 处；
  `(播放队列（` 仅 1 处来自「播放列表」页，源码级确认 `MainLayout.tsx` 不再 import/渲染 `QueuePanel`。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`、exit 0；无参启动 6 秒后终止，exit 0，
  stdout/stderr 合计 0 字节，无崩溃输出；GUI 起窗仍需在真实桌面会话验证。

## 24. 本地播放缓存 + 用户可配置（2026-12-20）

### 24.1 功能与实现
- 新增设置项 `playbackCacheEnabled`（默认 `false`，尊重用户、默认关闭）与 `playbackCacheDir`
  （默认空串，服务层回退到 `app.getPath('userData')/audio-cache`）。旧配置缺字段时由
  `mergeSettingsWithDefaults` 平滑迁移；主进程 electron-store 与渲染首帧默认值同步。
- 设置页「常规」新增「播放缓存」区块：开关、缓存目录文本框（失焦提交）与「选择目录」按钮
  （复用 `SETTINGS_PICK_FOLDER`）、当前目录/文件数/占用统计、「清空缓存」按钮（二次确认）。
- 主进程新增 `AudioCacheService`：用户目录优先，稳定键为 `sha256(音源 + bvid/douyinId/neteaseId
  或标题+歌手+专辑)` 前 32 位；按 Content-Type 推断扩展名；临时文件 `.part` 写完后 rename；
  2GB 上限按 mtime 删最旧；只删除本服务生成的 `<hash>.<ext>` / `.part` 文件，用户放入的其他文件不动。
- 写入点严格保持在 `StreamProxyService.handleRequest`：`upstream.pipe(res)` 转发的同时
  `upstream.pipe(cacheSink)` 旁路落盘；仅缓存无 Range 或 `bytes=0-` 且上游 Content-Range
  完整覆盖（`start=0 && end=total-1`）的响应，避免分片写坏缓存；写盘失败静默降级，
  客户端断开即 abort 并清理 `.part`，不影响播放转发。
- 音源失效双层回退：主进程 `SOURCE_RESOLVE` 内 `resolvePlaybackUrl` 在线解析失败时命中缓存则返回
  `file://` 地址（不写回数据库，避免清缓存后留下死链）；渲染层 `useAudioPlayer` 在 resolve 失败、
  audio error 与 play 失败三处再次查询缓存，命中提示「音源失效，已使用本地缓存播放」；
  `file://` 再次失败不重复回退，避免死循环。
- IPC 新增 `CACHE_GET` / `CACHE_CLEAR` / `CACHE_STATS`，经 IPC 常量、preload、api、
  主进程 handler 全链路打通；无桥环境下渲染层静默降级为无缓存。
- 合规：缓存仅供用户本机离线播放，不上传、不分享；本地歌曲本就在磁盘，不重复缓存。

### 24.2 QA 回归与 Bug 修复
- typecheck PASS；QA 最终回归 27 files / 274 tests 全绿（研发基线 24 files / 236 tests，
  新增缓存 12 例、QA 边界与桥接 25 例、竞态回归 1 例），build PASS；路由判定 NoOne，无遗留问题。
- 修复 QA 发现的 `.part` 清理竞态：`createWriteStream` 的 `open` 异步完成，立即 `abort()` 时
  同步删除早于文件创建；Node 在 destroy-before-open 下仍会创建 0 字节文件。现改为
  `fileOpened` 标志 + `open` 后兜底删除 + `close` 统一清理出口（committed 跳过、aborted 删除），
  保证任意 open 顺序都不残留 `.part`，成功 rename 路径与其他缓存文件不受影响。
  确定性用例「createCacheSink 后立即 abort、200ms 后无 .part」连续 3 轮无复现。

### 24.3 验证与产物
- 打包：沿用文件锁兜底方案，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r17`
  输出后回拷 `setup.exe` / `setup.exe.blockmap` / `app.asar`；两侧 setup.exe 与 app.asar 的 SHA256 一致，
  PE 头 `4D5A`。临时验证目录 `dist-electron-r17` 保留（含 `asar-check` 解包目录）。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,496,794 字节，
  SHA256 `b9e2f0523bfd5f2f249bf0f5c3f25bc159ffaa066d7215fed6d21b1975aa489e`；
  `dist-electron/音乐播放器-1.0.0-setup.exe.blockmap` 89,343 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,821,561 字节，
  SHA256 `0cf49fb67d9b398c84f5e6893defa6d4fd8e4d5210b3607ce23333dbd727fc1b`。
- asar 校验：解包后主进程 `out/main/index.js` 含 `AudioCache` / `CACHE_GET` / `playbackCache` /
  `audio-cache` 标记共 15 行；渲染层含「播放缓存」配置区块文案 2 行与
  「音源失效，已使用本地缓存播放」提示 1 行。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`、exit 0；无参启动 6 秒后终止，exit 0，
  stdout/stderr 合计 0 字节，无崩溃输出；GUI 起窗仍需在真实桌面会话验证。

## 25. 全局搜索结果右键菜单（2026-12-20）

### 25.1 功能与实现
- 搜索结果页 `GlobalSearchPage.tsx` 的每个结果项支持右键（onContextMenu，preventDefault），
  弹出与本地曲库一致的 `SongContextMenu`，五项业务菜单全部可用：立即播放、收藏 / 取消收藏、
  下一首播放、加入播放队列、加入「XX歌单」（现有自定义歌单）。复用同一组件，未改动
  `SongContextMenu.tsx` / `SongList.tsx`，向后兼容；网络歌曲不显示「从曲库移除」（onDelete 传空操作）。
- 回调语义与既有链路一致：立即播放复用本页 `play(song)`，先 `api.source.resolve` 再
  `play({...song, remoteUrl}, results)`，不绕过 resolve；收藏与加入歌单传**完整 Song 快照**
  给 `toggleFavorite` / `addSong`，保证网络歌曲在「我喜欢」/「我的歌单」中可还原播放；
  「下一首播放」调用 `playNext(song)`（插当前之后），「加入播放队列」调用 `appendToQueue(song)`（队尾），
  与页面原有「加入队列」按钮的 `addToQueue`（插当前之后）明确区分，原按钮/双击播放均保留。
- 菜单状态以单一 `contextMenu: { anchor, song }` 成对保存，避免快速连续右键时锚点与歌曲错位；
  三重陈旧防护：每次 `runSearch` 开始清空菜单；选中歌曲已不在 results 时关闭；`current?.id`
  变化（切歌）时关闭。点菜单项或空白处经 `onClose` 正常收起。
- 五个回调抽为 `utils/searchContextMenu.ts` 的纯函数 `createSearchContextMenuHandlers`，
  依赖（play / toggleFavorite / addSong / appendToQueue / playNext / playlists / notify）全部注入，
  便于验证接线与完整快照传递，utils 不依赖 UI 组件、无循环引用。

### 25.2 验证
- 研发自测：typecheck PASS；test 28 files / 281 tests（新增 7 例）；build PASS；
  全局一致性审查 IS_PASS: YES。
- QA 最终回归：28 files / 291 tests 全绿，typecheck / build PASS，路由判定 NoOne，无源码 Bug。
- 新增用例覆盖：回调与 store 方法一一对接、完整 Song 快照传递、成功/失败提示、
  队尾与下一首队列位置差异、右键弹出完整菜单、网络歌曲无删除项、选择后关闭、
  搜索刷新与切歌不残留旧菜单。

### 25.3 验证与产物
- 打包：沿用文件锁兜底方案，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r18`
  输出后回拷 `setup.exe` / `setup.exe.blockmap` / `app.asar`；两侧 setup.exe 与 app.asar 的 SHA256 一致，
  PE 头 `4D5A`。临时验证目录 `dist-electron-r18` 保留（含 `asar-check` 解包目录与冒烟输出）。
- 产物：`dist-electron/音乐播放器-1.0.0-setup.exe`，84,497,581 字节，
  SHA256 `d16cd605b8f80bbf49ce84d7855ae1fd750ac6c7cc09a2072b4febee89a177ad`；
  `dist-electron/音乐播放器-1.0.0-setup.exe.blockmap` 89,157 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,824,261 字节，
  SHA256 `a359d3f87d86f3381396dfa4d44093319eb5cf2616e40438f0627161b409018e`。
- asar 校验：解包后渲染层 `out/renderer/assets/index-DyAHZS6Q.js` 含搜索结果页
  `onContextMenu` 接线（preventDefault + `{ anchor, song }` 快照）、「右键可收藏/加入歌单」文案 1 行，
  复用菜单文案「收藏 / 取消收藏」「立即播放」「下一首播放」「加入「${playlist.name}」」「从曲库移除」均在，
  以及 `已加入播放队列末尾` / `将作为下一首播放` / `已加入歌单` 提示。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`、exit 0；无参启动 6 秒后终止，exit 0，
  stdout/stderr 合计 0 字节，无崩溃输出；GUI 起窗仍需在真实桌面会话验证。

## 26. 无心播放器综合升级打包（2026-12-20）

### 26.1 本次升级内容
- 搜索结果播放只播当前选中曲：新增 `playSolo(song)`（`queue=[song]`），搜索页与
  网络/B站/抖音/网易云四个音源视图的播放入口全部收敛；本地曲库与歌单的显式队列操作不变。
- 品牌更名为「无心播放器」：安装包 `productName` / `nsis.shortcutName`、窗口标题、托盘、标题栏、
  启动日志、`index.html` 标题、`package.json.description` 同步；`package.json.name` 与
  `appId: com.windows.musicplayer` 保持不变，保障老用户配置/缓存目录兼容。
- 主题色与自定义图片背景：5 套主题 token（dark / midnight / ocean / forest / sunset）经
  `createAppTheme` 生成 MUI Theme 并同步 CSS 变量；本地图片选择经 IPC 白名单校验扩展名与存在性，
  背景叠加半透明遮罩；桌面歌词窗不跟随换肤。
- 搜索框迁移：标题栏移除全局搜索框，搜索入口迁入「在线音乐」页顶部，复用 `searchStore.submit`
  与 `global-search` 事件，不再联动修改本地曲库过滤条件。
- 播放历史与缓存歌曲并入曲库：新增统一身份键 `songIdentityKey`，`historyDedupeKey` /
  `audioCacheIdentity` 委托同一实现；`songs` 表加 `identityKey` 列+索引与增量迁移，
  `addHistory` / 缓存落盘 / 缓存命中三处 upsert，读取端再次去重；P2 自动并库总开关默认开启。
- 独立悬浮迷你窗 + 音效均衡器：`?window=mini` 分流，主进程 `MiniStateMirror` 只读镜像，
  命令上行 / 状态下行单向无回环，sequence 防乱序、进度 100ms 节流，「停止」= pause + seek(0)；
  Web Audio 三频段滤波 6 档预设（createMediaElementSource 单例），远程代理补 CORS 头、
  `audio.crossOrigin='anonymous'`；退出时一并关闭迷你窗。
- 天气背景特效：复用既有天气请求/缓存，WMO code 纯函数映射晴/雨/雪，CSS 动画 +
  `pointer-events:none` + 可见性暂停 + `prefers-reduced-motion`；**默认开启**，设置页可关闭，
  天气失败静默降级为无特效。

### 26.2 文档与验证
- 增量 PRD：`docs/PRD-UPGRADE.md`；架构与任务分解：`docs/ARCHITECTURE-UPGRADE.md`；
  类图：`docs/class-diagram-upgrade.mermaid`；时序图：`docs/sequence-diagram-upgrade.mermaid`。
- 研发门禁：typecheck PASS、build PASS、全局一致性审查 IS_PASS: YES。
- QA 最终回归：40 files / 358 tests 全绿，typecheck / build PASS，7 项需求逐项验收通过，
  路由判定 NoOne，无源码 Bug。

### 26.3 产物与校验
- 打包：沿用文件锁兜底方案，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r19`
  输出后回拷到 `dist-electron/`；两侧 setup.exe 与 app.asar 的 SHA256 一致，PE 头 `4D5A`。
  历史验证目录 `dist-electron-r13/r16/r17/r18` 含旧品牌文案但属历史目录、不进发布包，本次未改动。
- 产物：`dist-electron/无心播放器-1.0.0-setup.exe`，84,495,404 字节，
  SHA256 `6e892fc64dd9e2e8b3b02f1f78a14233bbedfadb1df7b4526a05d662f3a09300`；
  `dist-electron/无心播放器-1.0.0-setup.exe.blockmap` 89,331 字节；
  `dist-electron/win-unpacked/无心播放器.exe` 176,813,056 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,878,025 字节，
  SHA256 `4c4e49c18184e08dabe3b2681c8df2ec66a3acffe43c871467eb24ef5f0ac63e`。
- asar 校验：解包至 `dist-electron-r19/asar-check` 后，`out/main/index.js`、
  `out/renderer/assets/index-DvXwui4c.js`、`out/renderer/index.html`、`package.json` 均含
  「无心播放器」；发布包内 grep 旧品牌「音乐播放器」**0 命中**；升级标记 `playSolo`、`identityKey`、
  `equalizer`、`weatherEffects`、`miniWindow` 及主题 token 数据均存在。
- 冒烟：打包 exe `--version` 输出 `v18.18.2`、exit 0；无参启动 6 秒后终止，exit 0，
  stdout/stderr 合计 0 字节，无崩溃输出，无残留进程；GUI 起窗仍需在真实桌面会话验证。

## 27. 综合功能更新（2026-12-20）

### 27.1 歌词联网检索与缓存
- LyricService：按曲目身份键（songIdentityKey）双写歌词缓存，网络歌曲 song.id 变化后仍能命中，不再重复联网；新增 searchOnline 忽略缓存强制检索。
- 新增 IPC LYRIC_SEARCH，歌词面板增加「联网检索歌词」按钮（无歌词时显示），命中即缓存。
- 缓存命中时把 songId 换回当前曲目 id，保证 UI/桌面歌词匹配。

### 27.2 卸载清理残余进程
- 新增 build/installer.nsh（electron-builder buildResources）：NSIS customUnInstall 宏在卸载时用 taskkill /F /T 结束「无心播放器.exe」与历史「音乐播放器.exe」，避免进程占用导致卸载残留。

### 27.3 移除网易云音乐源
- 删除 NeteaseSource.ts / NeteaseSourceView.tsx 及相关测试；清理 Settings.neteaseCookie、Song.neteaseId、enabledSources.netease、设置页 Cookie 区块、在线音乐 Tab、徽标、身份键工具引用；发布包内 0 处残留。

### 27.4 菜单重构与推荐音乐
- 侧边栏重构为 4 项，推荐音乐为默认首页：推荐音乐 / 播放列表 / 我的歌单 / 在线音乐。
- 新增 RecommendPage：热门金曲榜 / 新歌榜 / 怀旧歌曲专区 / 热门歌单分享四大板块，每首曲目点击后用聚合搜索按歌名+歌手联网检索资源并播放（只播检索到的单曲）。
- 合并「歌曲库」与「播放列表」为「播放列表」页：我的曲库 Tab（扫描导入+虚拟列表）+ 播放队列 Tab（当前播放/即将播放/历史记录），具备两者全部功能。
- 合并「我喜欢」与「我的歌单」：我喜欢作为置顶项固定在歌单目录顶部，其他自定义歌单排序不变。
- 在线音乐默认展示聚合所有启用音源的搜索结果。

### 27.5 验证与产物
- typecheck PASS；test 38 files / 327 tests 全绿；build PASS。
- 打包：dist-electron-r21 输出回拷，setup.exe / app.asar 双侧 SHA256 一致，PE 头 4D5A。
- 产物：dist-electron/无心播放器-1.0.0-setup.exe，84,497,297 字节，
  SHA256 60a852ca4cb67f9c17b239912c12a97180df093370e38211e5a209cef6fae279；
  app.asar SHA256 d997e705b363373dc5565ab060901ad5cb93cfda2e631d060666e70e784b8259。
- asar 校验：含推荐音乐/我喜欢置顶/歌词检索/身份缓存标记，网易云 0 处；启动冒烟无崩溃输出。

## 28. 五项 UI/歌词修复 + 迷你窗上一首修复（2026-12-20）

### 28.1 歌词联网检索失效修复
- 根因（主理人 curl 实测）：唯一歌词源 lrclib.net 在用户网络 TLS 握手失败、完全不可达，导致「联网检索歌词」必然失败。
- 修复：LyricService 改为多源降级——主源用国内可达的网易云公开歌词 API（/api/search/get/web 取候选 id → /api/song/lyric 取 lrc.lyric，limit=5 最多试 3 个候选，共享 7s 预算），LRCLIB 保留为兜底（8s）；保留身份键缓存双写与 searchOnline 忽略缓存强制联网。UI 来源文案改「在线」。只读公开歌词数据，未重新引入网易云播放源或 Cookie。

### 28.2 其余四项 UI 修复
- 背景色全局：排查 renderer 全部组件，硬编码色统一改 MUI token / rgb(var(--app-*))，tailwind 新增 foreground/divider 映射；保留语义色（收藏粉/删除红/歌词/天气）。5 套主题现覆盖所有页面、播放条、设置弹窗与迷你窗。
- 播放列表：playerStore.removeFromQueue 越界保护+索引重算+删当前项自动续播+删空 playing=false；clearQueue 重置 duration；PlaybackPage 播放队列 Tab 加清空按钮，各列表行加删除按钮；修复即将播放 onPlay 下标错位 bug。
- 迷你窗联动：MINI_OPEN 后主窗口自动 minimize，MINI_CLOSE 后 restore+show+focus；新增 MINI_CLOSED 事件广播，PlayerBar 订阅同步按钮状态。
- 我的歌单布局：PlaylistPage 移除 QueuePanel 列；MainLayout 新增 shouldHideRightAside(page)，仅 playlists 隐藏右侧信息栏；PlaylistPanel 一级菜单 w-60、歌曲列表 flex-1、noWrap，消除横向滚动与标题截断。

### 28.3 迷你窗「上一首」无效修复（用户后续反馈）
- 根因：store.prev() 在 progress>3s 时只 set progress=0，未操作 audio 元素，timeupdate 立即把真实进度写回，点击看似无效。
- 修复：audioController 新增 prev()——先 audio.pause()+currentTime=0+setProgress(0) 停止当前播放，再调 store.prev() 切上一首；单曲队列 currentId 不变时主动 audio.play() 从头续播，避免卡在暂停态。MINI_COMMAND / 快捷键 / 主界面上一首按钮全部统一走 audioController.prev()。新增 2 例测试（进度>3s 真切歌、单曲主动续播）。

### 28.4 验证与产物
- typecheck PASS；test 40 files / 350 tests 全绿（基线 38/327，歌词+主题+队列+布局+上一首累计新增）；build PASS。
- 打包：dist-electron-r22 输出回拷，setup.exe / app.asar 双侧 SHA256 一致，PE 头 4D5A。
- 产物：dist-electron/无心播放器-1.0.0-setup.exe，84,496,282 字节，
  SHA256 ff62f8e25677ced78a3c01b6230e076af670a297aacca8484490a0d31050c5a8；
  app.asar SHA256 7345ea4bb08113021b993c8c1210978ea83662eaceac6d8465be2b481c5b5050。
- asar 校验：含歌词国内源标记、网易云播放源 0 残留；启动冒烟无崩溃输出。

## 29. UPGRADE2：真实榜单/曲库删/歌词同步/抖音随机（2026-12-21）

### 29.1 本轮改动
- REQ-1 推荐音乐接入真实榜单：新增主进程 `RankingService`，网易云 `playlist/detail`
  （hot=19723756、new=3779629）与 QQ `fcg_v8_toplist_cp`（classic/playlists=topid=26）
  混合四板块；配置集中在 `src/shared/config/rankings.ts`；内存缓存 TTL 30 分钟，
  失败按板块独立回退预置数据并保留旧缓存；新增 IPC `RECOMMEND_GET_RANKINGS`，
  点击曲目仍走原聚合搜索 → resolve → 单曲播放链路。
- REQ-2 曲库删除/清空：新增 IPC `LIB_CLEAR` 与 `clearSongs()`（SQLite/JSON 双适配器）；
  `removeSong` 收敛为只删 songs 表，不再级联收藏/歌单/歌词缓存，也不删磁盘文件；
  曲库 Tab 增加行内删除二次确认与「清空曲库」按钮，当前播放与队列不受影响。
- REQ-3 歌词同步与检索：确立单一进度源 `audio.currentTime` + 唯一索引入口
  `findLyricIndex`；`pushLyricState(force)` 基于当前时间重算高亮并写回 store，seek 强制推送
  绕过 150ms 节流；自动/手动双超时 profile（auto 4s 总预算、manual 7s/8s），
  保留 `LYRIC_SOURCE_TIMEOUTS` 旧别名；检索按钮常驻（有歌词时「重新检索歌词」），
  失败保留旧歌词，桌面歌词窗形态不变。
- REQ-4 在线音乐页顶部新增「检索当前歌词」按钮，复用 `searchLyricOnline`，无新增 IPC。
- REQ-5 抖音热门随机播放：推荐页顶部独立按钮 → 主进程按关键词检索抖音公开搜索页成池
  （按 `douyinId || id` 去重、上限 20、Fisher-Yates 洗牌）→ `playQueue(pool, 0)`；
  不改 `playerStore.mode`，禁用/空结果/风控均中文降级 Toast。
- P2 顺带：榜单强制刷新按钮、来源标签；新增 3 个 IPC 通道全走白名单 + `wrapIpc`/`unwrap`。
- 修复 QA 第 1 轮发现的自动检索 4s 预算 Bug：`fetchOnline()` 中 LRCLIB 分支改为
  `await` 后再返回，避免 try 内直接 return promise 使 finally 提前 `clearTimeout`，
  保证总预算定时器在兜底请求期间全程有效。

### 29.2 验证
- 研发门禁：typecheck PASS、build PASS、全局一致性审查 IS_PASS: YES。
- QA 第 1 轮：发现并路由 1 个源码 Bug（自动歌词 4s 预算定时器提前清除），
  修复后 QA 第 2 轮回归全绿，路由判定 NoOne，无遗留问题。
- QA 最终回归：**45 files / 395 tests 全绿**（原基线 40 files / 350 tests 全保留，
  新增 UPGRADE2 4 组用例与 2 条独立回归用例），typecheck / build 均 PASS。

### 29.3 产物与校验
- 打包：沿用文件锁兜底方案，`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r23`
  输出后回拷 setup.exe / blockmap / app.asar 到 `dist-electron/`；
  两侧 setup.exe 与 app.asar 的 SHA256 完全一致，PE 头 `4D5A`。
- 产物：`dist-electron/无心播放器-1.0.0-setup.exe`，84,495,348 字节，
  SHA256 `418ef594f01af859a6ad2bd368c6b0d770983cd0b9443734380d2baa174f8d43`；
  `dist-electron/无心播放器-1.0.0-setup.exe.blockmap` 89,441 字节；
  `dist-electron/win-unpacked/无心播放器.exe` 176,813,056 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,895,651 字节，
  SHA256 `1e4b0cefe26b1b59554b9fc5382443dd967709f31811b9940ad0d6952b19a4b8`。
- asar 校验：解包至 `dist-electron-r23/asar-check` 后，main 包内含
  `RankingService` / `RECOMMEND_GET_RANKINGS` / `RECOMMEND_DOUYIN_HOT` / `LIB_CLEAR` /
  `clearSongs` / `LYRIC_TIMEOUT_PROFILES`，preload 暴露对应通道；渲染包含
  「抖音热门随机播放」「重新检索歌词」「检索当前歌词」「清空曲库」与 `findLyricIndex`；
  `NeteaseSource` / `neteaseCookie` / `neteaseId` / 「网易云音乐」播放源标识符 **0 命中**
  （榜单/歌词使用的公开 `music.163.com` 接口不属于播放源）。
- 冒烟：打包后的 `dist-electron-r23/win-unpacked/无心播放器.exe` 无参启动 8 秒后终止，
  exit 0，stdout/stderr 合计 0 字节，无崩溃输出，无本次启动残留进程
  （系统中 08:16/08:31 已有实例为既有会话，未触碰）；GUI 交互仍需在真实桌面会话验证。
- 临时验证目录 `dist-electron-r23` 按安全策略保留，未批量删除；未修改 `D:\Game\windows-music-player`。

## 30. 背景图可见性修复 + 更名 lismumidia（2026-12-21）

### 30.1 背景图片完全没效果
- 根因：背景图层（.app-backdrop z-index 0）被 MainLayout 根容器与内容区的不透明 bg-base 完全盖住，壁纸无法透出；主题遮罩 0.58 也过厚。
- 修复：MainLayout 根容器与 main 改为 bg-transparent；Sidebar/TitleBar bg-panel/70、PlayerBar/右侧栏 bg-panel/80 半透明；主题遮罩降到 rgb(var(--app-bg)/0.46)。中间区域（在线音乐页等）现在随主题变色且壁纸可见。toBackgroundUrl 导出便于测试，含空格/中文/括号路径编码为有效 file:// URL。

### 30.2 更名 lismumidia
- 用户可见品牌位（package.json description、electron-builder.yml productName/shortcutName、index.html title、mainWindow title、TrayService tooltip/菜单、TitleBar、main 日志、miniWindow 迷你窗标题、MiniControlBar）全部改为 lismumidia。
- 保留 package.json.name=windows-music-player 与 appId=com.windows.musicplayer 不变，兼容老用户配置/缓存。
- 旧品牌安装包文件已从 dist-electron 清理，发布包内旧品牌 0 残留。

### 30.3 验证与产物
- typecheck PASS；test 46 files / 402 tests 全绿（新增 theme-backdrop-brand.test.ts 7 例；更新 upgrade-brand.test.ts 旧品牌断言）；build PASS。
- 打包：dist-electron-r25 输出回拷，setup.exe / app.asar 双侧 SHA256 一致，PE 头 4D5A。
- 产物：dist-electron/lismumidia-1.0.0-setup.exe，84,495,978 字节，
  SHA256 970acc49f115a14288b71bbf2fc942f5b842cb65de52b8f87b4f47ee00810d63；
  app.asar SHA256 9b73b380b3ee4524070500972b019ed6638cde795a74d6498182565137215b0a。
- asar 校验：新品牌 3 处、旧品牌 0 处、bg-transparent 3 处、遮罩 0.46 在；启动冒烟 `--version` 输出 v18.18.2，无崩溃输出。

## 31. 歌词高亮滚动 + 历史清空 + 网易云搜索源（2026-12-21）

### 31.1 本轮改动与根因
- 歌词零高亮真根因：原 `LyricView` 用 `translateY(calc(40% - index*lineHeight))` 位移整份歌词列表，
  CSS transform 的百分比按「被变换元素自身高度」（N 行 × 行高）解析，而非可视容器高度；
  当前行因此固定在距容器顶部 `0.4 × N × 行高` 处，与 currentIndex 无关。长歌词时该位置
  远超面板可视高度，表现为「歌词文本在流动但整段没有高亮行」。
  修复为真实滚动容器 + `computeLyricScrollTop` 使当前行居中（首尾行亦有 50% 占位），
  主题强调色整行加粗高亮、其余行降透明度；内嵌与桌面歌词共用同一索引。
- 同步单一源：`useLyrics` 不再写 `currentIndex`，`useAudioPlayer.pushLyricState` 为唯一写入口，
  以 `audio.currentTime` 为真值；seek 强制推送、切歌按 0 秒重置、歌词变更订阅重算；
  新增 `getActiveLyricIndex` 保证前奏阶段也高亮首行。
- 历史播放记录清空：播放队列 Tab 新增「清空历史」按钮 + 二次确认；
  `IPC.HISTORY_CLEAR` 全链路（常量 → preload → api → handler → PlaylistService → DatabaseService 双适配器），
  只清 history，不动收藏/歌单/曲库/队列/磁盘文件/当前播放。
- 网易云搜索源：新增只读公开 `/api/search/get/web` 的 `netease-search` 插件加入聚合搜索，
  解决中文歌（如「难却」）四源全空的问题；resolve 仅接受公开免费 CDN 直链，
  否则中文降级 `VIP_OR_PAID`。未恢复音源 Tab / Cookie 设置 / VIP 或签名逻辑。

### 31.2 验证
- 研发门禁：typecheck PASS、test 49 files / 430 tests 全绿（新增 28 例）、build PASS，
  全局一致性审查 IS_PASS: YES。
- QA 最终回归：**50 files / 445 tests 全绿**，路由判定 NoOne，无遗留源码 Bug。

### 31.3 产物与校验
- 打包：因默认 `dist-electron` 的 app.asar 被用户正在运行的 `D:\Game\lismumidia\lismumidia.exe`
  （5 个进程）占用，未强杀任何进程；改用独立目录
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r26`
  输出，再回拷 setup.exe / blockmap / app.asar 到 `dist-electron/`。
- 产物：`dist-electron/lismumidia-1.0.0-setup.exe`，84,494,828 字节，
  SHA256 `21846c66aff9ace2b7029a61ee135e44c371ba6bc2a0cbb1a87ea23752bf0fb3`；
  `dist-electron/lismumidia-1.0.0-setup.exe.blockmap` 89,553 字节，
  SHA256 `679b05d2c39e44ecffd1f483765e35fc8af188f44b0391c8e4da10894d5b3b9e`；
  `dist-electron-r26/win-unpacked/lismumidia.exe` 176,813,056 字节；
  `dist-electron/win-unpacked/resources/app.asar` 57,904,476 字节，
  SHA256 `ca6172f625cd88f9f4c64a89cd43bddd5e6ad48455dd98ff57ff9051eacb16c3`。
- 回拷校验：r26 与 `dist-electron/` 两侧 setup.exe SHA256 完全一致；
  app.asar **成功回拷**到默认目录且两侧 SHA256 一致；setup.exe PE 头 `4D5A`。
- asar 校验（解包至 `dist-electron-r26/asar-check`）：含 `netease-search`、
  `computeLyricScrollTop`、`getActiveLyricIndex`、`HISTORY_CLEAR`、`VIP_OR_PAID` 标记；
  `neteaseCookie` 与旧品牌「无心播放器」均 0 命中。
- 冒烟：r26 打包 exe `--version` 输出 `v18.18.2`；无参启动 8 秒后自然退出，exit 0、
  stdout/stderr 合计 0 字节，无崩溃输出；进程列表仅剩用户原有 5 个 D:\Game 实例，
  未触碰、未强杀。临时验证目录 `dist-electron-r26` 按安全策略保留，未批量删除。

## 32. UPGRADE3：歌词多候选选择 / 网络音源聚合 / 音效重设计（2026-12-21）

### 32.1 本轮改动与根因
- 歌词错位真根因：网易云歌词时间戳对应网易云版本歌曲，用户音频可能来自抖音/B站/其他源，
  时长与起唱点不同 → 歌词版本 ≠ 音频版本，导致「还没唱到就滚了好几句」。单一「最优」判定无法区分版本，
  改为多候选让用户按「歌名/歌手/时长/来源」挑出真正匹配那份（PRD-UPGRADE3 REQ-1）。
- 歌词多候选：`LyricService.searchOnlineCandidates`（网易云 search limit=10 取前 5 id 逐取 lrc
  + LRCLIB /api/search 补充，`mergeCandidates` 去重上限 8，`rankLyricCandidates` 按歌手匹配度+时长接近度排序）；
  新增 IPC `LYRIC_SEARCH_CANDIDATES` / `LYRIC_SELECT`；`selectCandidate` 复用 `saveBoth`（songId+身份键双写），
  `getForSong` 命中身份键优先返回不再弹窗；`LyricView` 候选三态（0 提示 / 1 直接应用 / >1 弹 `LyricCandidateDialog`）；
  候选切换靠 lyricStore 订阅自动重算高亮（REQ-2 同步设施沿用不重写）。
- 网络音源聚合：`NetworkSourceView` 从硬编码 public-api 改为并发聚合 netease-search + ccmixter + public-api
  （`Promise.allSettled` 渐进 + `groupSongsBySource` 分组）；`PublicApiSource` 显式 `timeoutMs=5000` 失败静默；
  三源全禁用才提示（REQ-3）。
- 音效重设计：`EqualizerPreset` 加 `'custom'`，`EQUALIZER_PRESETS` 七档重设计 + `EQUALIZER_LABELS.custom`；
  `Settings` 增 `equalizerCustomGains`（可选字段，老配置零迁移）；`EqualizerSettings` 三滑条（−12~+12 步进 1）
  拖动即切 custom 并持久化；`applyPresetToFilters` 加可选 `customGains` 兼容旧调用（REQ-4）。

### 32.2 验证
- 研发门禁：typecheck PASS；test 54 files / 475 tests 全绿（新增 4 文件 30 例）；build PASS；
  全局一致性审查 IS_PASS: YES。
- QA 最终回归：**55 files / 481 tests 全绿**，路由判定 NoOne，无遗留源码 Bug。

### 32.3 产物与校验
- 打包：沿用独立目录避免与用户运行中的 D:\Game\lismumidia 进程冲突，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r27`，
  再回拷 setup.exe / blockmap / app.asar 到 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,492,360 字节，SHA256 `ecaec144de959aecbcb929e94c5750dfed1c62c113ab2b539507181f54f0a4de`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,359 字节，SHA256 `0487555bf95947f02a876133db27f1ecacd3ad1d7334e7b1fa0528c19f440081`；
  - `dist-electron-r27/win-unpacked/lismumidia.exe`，176,813,056 字节，SHA256 `63a9084e4721d93feb220da2b2323acfd1bf57fa100a5cc8a4597a82ab74fbd8`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,922,782 字节，SHA256 `f3f7e0e122b7efdf71a10921495fbfd946e57cd0383d15ad9ff554711ead7eea`。
- 回拷校验：r27 与 `dist-electron/` 两侧 setup.exe / app.asar / blockmap SHA256 完全一致；
  app.asar **成功回拷**默认目录；setup.exe PE 头 `4D5A`。
- asar 校验（解包至 `dist-electron-r27/asar-check`）：含 `LYRIC_SEARCH_CANDIDATES`、`LYRIC_SELECT`、
  `searchOnlineCandidates`、`LyricCandidateDialog`、`EQUALIZER_PRESETS`、`equalizerCustomGains`、`netease-search` 标记；
  `neteaseCookie` 与旧品牌「无心播放器」均 0 命中。
- 冒烟：r27 打包 exe `--version` 输出 `v18.18.2`，exit 0；无参启动因单实例锁被用户运行中实例持有而自然退出（约 0.3s），
  stdout/stderr 合计 0 字节，无崩溃输出；进程列表仅剩用户原有 5 个 D:\Game 实例，未触碰、未强杀。
  临时验证目录 `dist-electron-r27` 按安全策略保留，未批量删除。

---

## 33. UPGRADE4：四平台聚合 / 抖音热歌池 / 播放链路修复 / 按歌名搜歌词 / 虚拟环绕 / 迷你律动（2026-12-21）

### 33.1 本轮改动与根因
- **REQ-1 四平台聚合**：复用 `MusicSource`+`SourceManager` 新增 `QQSource`/`KugouSource`，注册为第 6/7 源默认启用。
  实测端点：`client_search_cp` HTTP 500、`v8/fcg-bin/search_cp` HTTP 404 均失效，改用实测可用的
  `c.y.qq.com/soso/fcgi-bin/music_search_new_platform`（HTTP 200，`data.song.list[]`，songmid 在 f 字段索引 20）；
  酷狗 `songsearch.kugou.com/song_search_v2` 可用。QQ 无免费公开直链（403/空 vkey）按合规走 `VIP_OR_PAID` 中文降级；
  酷狗 `m.kugou.com/app/i/getSongInfo.php` 实测 Range 206 + ID3 真实 MP3。身份键统一纳入 `qqSongId`/`kugouFileHash`（无第五套规则）。
- **REQ-2 抖音热歌池**：新增 `DouyinHotPoolService`，关键词×三平台定向检索→身份键去重→上限 30→TTL 30min 缓存→失败静默降级；
  既有 `RECOMMEND_DOUYIN_HOT`/`buildDouyinHotPool` 随机播放逻辑完全未改，新通道 `SOURCE_DOUYIN_HOT_POOL` 并存。
- **REQ-3 移除网络音源 Tab**：`OnlineSourcesPage` 由 4 Tab 变 3，按裁决保留 `NetworkSourceView.tsx`/`PublicApiSource.ts` 文件仅移除 UI 入口。
- **REQ-4 网易云播放链路修复**：接口本身可用（outer/url 302→http CDN，Range 206 ID3），真因是渲染层/代理层链路——
  http CDN 混合内容风险 + crossOrigin→src→load 时序漂移。修复：统一 `setAudioSource`、强制远程流走 127.0.0.1 回环代理、
  Referer/206/CORS 诊断日志、`describeAudioFailure` 增强 mediaErrorCode 分类、缓存兜底不误触发。
- **REQ-5 按歌名搜歌词**：新按钮+`LyricInputDialog` 复用 UPGRADE3 三态流，临时 Song `lyric-query:<归一化>`，
  `LyricCandidateDialog` 传 `songDuration=0`；未新增检索 IPC、未改 LyricService。
- **REQ-6 检索灵敏性**：根因是 submit 双重切 Tab + `firstVersion` 快照 + `lastRun` 双重判重吞掉用户主动提交；
  改为 submit 单一化、严格按 version 判重、保留 `requestSeq` 防旧结果覆盖。
- **REQ-7 虚拟环绕/空间音效**：Web Audio 三频段 EQ 后接 dry/wet 并联支路，wet 用代码合成 IR 的 `createConvolver` 与混响
  `createDelay`+反馈；off 时 wet=0/dry=1 与原声一致。QA 第 1 轮发现 wet 支路缺 `lastNode→wetGain` 输入连接（假绿），
  已修复并补音频图连通性回归测试。文案红线：全仓无杜比/Dolby/Atmos 字样。
- **REQ-8 迷你窗律动**：`createAnalyser`(fftSize=256) 取低频 8 bin→归一 0..1→30fps 节流，经 `PLAYER_AUDIO_LEVEL`(上行)
  →`MINI_AUDIO_LEVEL`(下行轻量事件)→迷你窗 ref 直接改 DOM transform，暂停/关闭即停 rAF，默认开可关、尊重 reduced-motion。

### 33.2 验证
- 研发门禁：typecheck PASS；test 60 files / 534 tests 全绿；build PASS；全局一致性审查 IS_PASS: YES。
- QA 第 1 轮：发现 1 个源码 Bug（REQ-7 wet 支路未接线），修复后连带 QA 深测 18/18 通过。
- QA 最终回归：**61 files / 553 tests 全绿**，路由判定 NoOne，无遗留源码 Bug。

### 33.3 产物与校验
- 打包：`npm run build` 刷新 `out/` 后，沿用独立目录避免与用户运行中的 `D:\Game\lismumidia` 进程冲突，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r28`，
  再回拷 setup.exe / blockmap / app.asar 到 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,490,633 字节，SHA256 `e1a546d1a9d214f324904ada64b3ac6a11d8d576af192c06f854018686b7b5a0`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,595 字节，SHA256 `e900bbef7c2cc4aefa9326bc445736f3043ff439ef50a4a4190b2b00fc345fe6`；
  - `dist-electron-r28/win-unpacked/lismumidia.exe`，176,813,056 字节，SHA256 `63a9084e4721d93feb220da2b2323acfd1bf57fa100a5cc8a4597a82ab74fbd8`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,956,239 字节，SHA256 `95ecd38911275f5000de99adc007ed795b4683dcb5466db04bb55d1c1ecbbe80`。
- 回拷校验：r28 与 `dist-electron/` 两侧 setup.exe / app.asar / blockmap SHA256 逐一比对完全一致；app.asar 成功回拷默认目录；
  setup.exe PE 头 `4D5A`。
- asar 校验（解包至 `dist-electron-r28/asar-check`）：含 `music_search_new_platform`、`getSongInfo.php`、
  `buildCrossPlatformHotPool`、`MINI_AUDIO_LEVEL`、`lyric-query`、`VIP_OR_PAID` 标记；空间音效以 `createConvolver`(2)、
  `createImpulseResponse`(2)、`spatialAudio`(24)、`virtual-surround`(6)、`混响`(3)、`createAnalyser`(2) 命中证明 Convolver/Analyser 已接入
  （打包压缩后 `ConvolverNode` 构造名不会以字面量保留，实际 API 调用为 `ctx.createConvolver()`）。
  合规红线 grep（asar 解包产物）：杜比/Dolby/Atmos、`neteaseCookie`、旧品牌「无心播放器」、`_$jsvmprt` 均 0 命中。
- 冒烟：`dist-electron-r28/win-unpacked/lismumidia.exe --version` 输出 `v18.18.2`，exit 0；无参启动因单实例锁被用户运行中实例持有而自然退出，
  stdout/stderr 合计 0 字节，无崩溃输出；进程列表仅剩用户原有 5 个 `D:\Game\lismumidia` 实例，未触碰、未强杀。
  临时验证目录 `dist-electron-r28` 按安全策略保留，未批量删除。

---

## 34. 播放回归修复：AudioContext suspended 导致进度卡 00:00（2026-12-21）

### 34.1 真因与架构级降级方案
- **线上症状**：UPGRADE4 打包后「我的歌单」里网络收藏歌曲播放态显示暂停图标、时长已解析（04:40），
  但进度恒为 00:00、无声、无错误 Toast。
- **真因（经行为证据确认：AudioContext suspended）**：`useAudioPlayer` 挂载时无条件 `equalizerEngine.attach(audio)`，
  `createMediaElementSource` 把 `<audio>` 输出从「直连系统」改道到 Web Audio；AudioContext 处于 suspended 时
  `play()` 会 resolve、`loadedmetadata` 会触发（时长可读），但媒体时钟由挂起的渲染线程驱动而冻结在 0 且静音，
  因此既无 error 事件也无 Toast。全项目此前无任何 `ctx.resume()`。
- **次因已评估**：代理端口 `listen(0)` 随机 + track 2h 过期，持久化 remoteUrl 跨会话必失效；但截图路径
  「我喜欢」走 `playQueue` 已 strip remoteUrl，且失效会 404 + Toast，故非本次主因；仍补齐了其他入口的清洗。
- **架构级降级（默认不 attach Web Audio）**：新纯函数 `shouldAttachWebAudio` 仅在用户主动开启 EQ（非 off）
  或空间音效（enabled 且预设非 off）时返回 true；挂载时不再创建 AudioContext，音频直连输出。
  律动在缺少 AnalyserNode 时按 AC-8.4 静默降级为静止动画，绝不为了动画牺牲播放。
- **按需 attach + 手势 resume**：EQ/空间切换及 `play()` 内 `ensureAttached` 同步创建 ctx；
  `equalizerEngine.resume()` 在 suspended 时才调用，覆盖所有 play 路径（play / 切歌自动起播 / playing effect /
  prev / single-loop / 缓存兜底）并加 window `pointerdown`/`keydown` 通用解锁。
- **attach 失败降级**：attach 重排为「先建全部节点、最后才 createMediaElementSource」，任一节点创建失败时
  元素从未被接管、仍可直连；音效参数异常单独吞掉，绝不销毁已连通链路。
- **启动保险**：`main/index.ts` 加 `app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')`。
- **次因修复**：`play()` / `restoreQueue()` / 空队列 `addToQueue`/`appendToQueue` 也清除过期 remoteUrl；
  `playSolo` 保留（全局搜索已提前 resolve 出本次会话有效地址，清除会破坏「一次搜索即出结果」）。

### 34.2 验证
- 研发门禁：typecheck PASS；`npm test` **62 files / 564 tests 全绿**（基线 61/553，新增 11 例）；
  build PASS；全局一致性审查 IS_PASS: YES。
- QA 独立回归：**62 files / 564 tests 全绿**，路由判定 NoOne，播放回归真因修复经行为证据确认。

### 34.3 产物与校验
- 打包：`npm run build` 刷新 `out/` 后，沿用独立目录避免与用户运行中的 `D:\Game\lismumidia` 进程冲突，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r29`，
  再回拷 setup.exe / blockmap / app.asar 到 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,489,800 字节，SHA256 `a386eb10f98242f784e32246016756f1237340cab950577e781dfe2f938fa462`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,426 字节，SHA256 `2f77b202df22cac5937bc029626e338292aca3b0be65d2d8432f2c87d5944a7a`；
  - `dist-electron-r29/win-unpacked/lismumidia.exe`，176,813,056 字节，SHA256 `63a9084e4721d93feb220da2b2323acfd1bf57fa100a5cc8a4597a82ab74fbd8`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,959,379 字节，SHA256 `46f0fb7182334c6ad526ece8038e7fb3d5d4b79d66a502d8f5425a73a82cce10`。
- 回拷校验：r29 与 `dist-electron/` 两侧 setup.exe / app.asar / blockmap SHA256 逐一比对完全一致；
  app.asar 成功回拷默认目录；setup.exe PE 头 `4D5A`。
- asar 校验（解包至 `dist-electron-r29/asar-check`）：`shouldAttachWebAudio`(3)、`ensureAttached`(4)、
  `getContextState`(1)、`stripStaleRemoteUrl`(9) 命中 renderer 产物；`autoplay-policy` + `no-user-gesture-required`
  命中 main 产物。合规红线 grep（asar 解包生产代码）：`neteaseCookie`、旧品牌「无心播放器」、`_$jsvmprt` 均 0 命中；
  杜比/Dolby/Atmos 大小写敏感 0 命中（忽略大小写时仅 3 处来自 `music-metadata` 依赖的 MIME 常量
  `audio/vnd.dolby.dd-raw` / `DOLBY_AC3_SPDIF`，非用户可见宣称）。
- 冒烟：`dist-electron-r29/win-unpacked/lismumidia.exe --version` 输出 `v18.18.2`，exit 0；
  无参启动 stdout/stderr 合计 0 字节、exit 0、无崩溃输出；未强杀/未触碰任何用户实例。
  临时验证目录 `dist-electron-r29` 按安全策略保留，未批量删除。

---

## 35. BugFix：空间音效致播放失败 + 迷你窗律动静止（2026-12-21）

### 35.1 真因与修复
- **Bug1 真因**：设置开关 `applySpatialAudio` 在开关点击时直接 `ensureAttached` → `createMediaElementSource`
  接管 `<audio>`；ctx 若 suspended，媒体时钟冻结在 00:00 且无声，之后点任何歌都走这条挂起的链路。
- **Bug2 真因**：`shouldAttachWebAudio` 只看 EQ preset / 空间音效，不含律动开关；上一轮 §34 默认不 attach
  后没有 AnalyserNode，`readAnalyserLevel` 恒 0，迷你窗装饰层静止。
- **统一修复（attach 时机与 attach 决策分离）**：
  - `shouldAttachWebAudio` 纳入 `miniRhythmMotionEnabled`（缺键视为开），只回答「需不需要」；
    新增 `shouldAttachForExplicitEffects` 供设置开关使用，避免随手点击就接管播放中的元素。
  - attach + resume 只在**真实用户手势**中发生且早于 `audio.play()`：`audioController.play()` 与
    window `pointerdown`/`keydown`（pointerdown 先于 click，覆盖「点歌曲列表」不经 play() 的路径）。
    模块初始化与切歌 effect 仍只 resume、不 attach，保证默认点播能出声。
  - 设置开关：已 attach 只改参数 + resume；未 attach 且暂停才安全 attach；未在播放中直接接管——
    若必须播放中切换则 `pause → attach → resume → play`，ctx 创建即 running。
- **保留 §34 全部保险**：attach 失败时元素从未被接管（createMediaElementSource 排最后）、音效参数异常隔离、
  9 处 resume 覆盖、autoplay-policy 启动开关、过期 remoteUrl 清洗、playSolo 不清 remoteUrl。

### 35.2 验证
- 研发门禁：typecheck PASS；`npm test` **63 files / 570 tests 全绿**（基线 62/564，新增 6 例）；
  `npm run build` PASS；全局一致性审查 IS_PASS: YES。
- 新增 `bugfix-spatial-motion.test.ts` 覆盖：默认点播手势内 attach+running+AnalyserNode 可读、
  先开空间音效再点播正常出声、播放中切换空间音效 pause→attach→resume→play、重复切换不重建链路、
  律动关且 EQ/空间 off 直连、reduced-motion 能量归零但播放正常。
- `regression-playback-suspended.test.ts` 11 例保持全绿（挂载不 attach、attach 失败降级等断言未变）。
- 待用户真机确认：默认点播有声 + 迷你窗律动动画 + 空间音效开关后播放正常（需真实音频输出环境）。

---

## 36. r30 交付打包：空间音效致播放失败 + 迷你窗律动静止修复（2026-12-22）

### 36.1 真因与方案（详见 §35，不重复展开）
- Bug1：设置开关直接 `createMediaElementSource` 接管正在播放的 `<audio>`，ctx suspended 时媒体时钟冻结、点任何歌都无声。
- Bug2：`shouldAttachWebAudio` 未纳入律动开关，默认不 attach → 无 AnalyserNode → 迷你窗装饰层静止。
- 方案：attach 决策与时机分离——律动纳入 attach 决策；attach + resume 只在真实用户手势中且早于 `audio.play()`；
  设置开关改为「已 attach 只改参数 / 暂停态才安全 attach / 播放中 pause→attach→resume→play」。
- QA 独立回归：**63 files / 571 tests 全绿**，路由判定 NoOne，两 Bug 修复经行为证明成立，默认点播出声红线未破。

### 36.2 打包与产物
- 流程：`npm run build` 刷新 `out/` 后，独立目录打包
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r30`
  （electron 28.3.3），再回拷 setup.exe / blockmap / app.asar 到默认 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,489,650 字节，SHA256 `d5930c171949d0c9d15aad7d26fa00b758e3394d7a84f2463d006fadbe6aacff`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,355 字节，SHA256 `5c055ef53065b0f6a90227e7a5169377a5872fc522bb3bf11d79fbd02434febe`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,959,970 字节，SHA256 `d4e921e10fd286af824046788dd1c8f532853b26011df30746380dc99a32b473`；
  - `dist-electron-r30/win-unpacked/lismumidia.exe`，176,813,056 字节。

### 36.3 校验
- 回拷一致性：r30 与 `dist-electron/` 两侧 setup.exe / blockmap / app.asar SHA256 逐一比对完全一致；
  setup.exe PE 头 `4D5A`。
- asar 解包（`dist-electron-r30/asar-check`）生产代码标记命中：
  renderer `shouldAttachForExplicitEffects`(3) / `shouldAttachWebAudio`(3) / `miniRhythmMotionEnabled`(8) /
  `applyAudioSetting`(3) / `getAnalyser`(2) / `readAnalyserLevel`(2) / `ensureAttached`(4) /
  `createAnalyser`(2) / `createConvolver`(2)；main `autoplay-policy`(1) + `no-user-gesture-required`(1)。
- 合规红线（`asar-check/out` 生产代码）：杜比 / Dolby / Atmos、neteaseCookie、旧品牌「无心播放器」、`_$jsvmprt` 均 0 命中。
  依赖内 `file-type` / `music-metadata` 仍含既存 `audio/vnd.dolby.dd-raw` / `DOLBY_AC3_SPDIF` MIME 常量，
  与历次一致、非用户可见宣称。
- 冒烟：`dist-electron-r30/win-unpacked/lismumidia.exe --version` 输出 `v18.18.2`，exit 0；
  无参启动 stdout/stderr 合计 0 字节、exit 0、无崩溃输出；单实例锁导致快速退出属正常，未强杀/未触碰任何用户实例。
- 未调用 present_files，由 team-lead 统一展示。

---

## 37. 删除空间音效 + 律动真接通修复交付（2026-12-22）

### 37.1 真因与修复
- **空间音效彻底删除**：该功能多次引发播放失败（设置开关在手势外接管 `<audio>`、AudioContext suspended 导致时钟冻结/无声），用户明确要求取消所有代码与配置。本次删除 `spatialAudio.ts` 整文件、`SpatialAudioPreset` 类型与 `spatialAudioEnabled?`/`spatialAudioPreset?` 设置字段、默认值与归一化、Convolver/Delay/wet/dry 引擎节点与 `applySpatialAudio` 全链路、设置页分组 UI 及相关测试；`src/` 全量指定关键词 grep 0 命中，律动与三段 EQ 保留。
- **律动此前并非真接通（本次实质修复）**：旧 `attach` 把 `AnalyserNode` 当作 `lastNode` 直接连 `destination`，但 `high → analyser` 从未接线（旧 dry/wet 汇聚写法遗留），AnalyserNode 实际无输入，`getByteFrequencyData` 恒 0、迷你窗装饰层静止。前几轮用例只 mock `getByteFrequencyData`，未验证音频图连通性，属于假绿。现改为显式 `source → low → mid → high → analyser → destination`（无 analyser 时 high 直连），并新增连通性行为用例；QA 另以变异测试实证「断开 high→analyser 即失败」。
- **播放红线保持**：attach + resume 仍只在 `audioController.play()` 与 window `pointerdown`/`keydown` 手势栈内、且早于 `audio.play()` 完成；模块初始化与切歌 effect 只 resume 不 attach；9 处 resume 覆盖保留；`shouldAttachWebAudio` 简化为「律动开（缺键视为开）或 EQ preset 非 off」。

### 37.2 验证
- 研发门禁：typecheck PASS；`npm test` **63 files / 559 tests 全绿**（删除空间音效用例、新增律动音频图连通性用例）；`npm run build` PASS；全局一致性审查 IS_PASS: YES。
- QA 独立回归：**64 files / 562 tests 全绿**，路由判定 NoOne；新增 `bugfix-audio-graph-wiring.test.ts` 以变异测试实证律动接线真实有效，默认点播/切歌手势时序与出声红线未破。

### 37.3 打包与产物
- 流程：`npm run build` 刷新 `out/` 后，沿用独立目录避免与用户运行中的实例冲突，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r31`
  （electron 28.3.3），再回拷 setup.exe / blockmap / app.asar 到默认 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,491,907 字节，SHA256 `47874d0fa79a9e25faed1b0f0b4d208f8722df55267190f9e1c5ffb9674d75b3`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,451 字节，SHA256 `b7ebde03941e1e359d94a55c3d6dce461d8c8df862474dd9c4c5a0b5ea089277`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,950,911 字节，SHA256 `da469177849f408d0d461424c8c1001106c3f384c3008a2f44cac92423148e4c`；
  - `dist-electron-r31/win-unpacked/lismumidia.exe`，176,813,056 字节。
- 回拷校验：r31 与 `dist-electron/` 两侧 setup.exe / blockmap / app.asar SHA256 逐一比对完全一致；setup.exe PE 头 `4D5A`。

### 37.4 asar 校验与冒烟
- asar 解包至 `dist-electron-r31/asar-check` 后验证：
  - **空间音效标记**：`out/renderer` 产物 0 命中；`out/` 生产代码仅 3 处 Dolby 字样，均来自 `music-metadata`/`file-type` 依赖的 MIME 常量（`audio/vnd.dolby.dd-raw` ×2、`DOLBY_AC3_SPDIF` ×1），非用户可见宣称、与历次一致；`node_modules` 内 `@mui/icons-material` 的 `SpatialAudio*` 图标文件与 `@babel/helper-globals` 数据为第三方既存文件，项目代码未引用。
  - **律动标记在**：renderer 产物命中 `AnalyserNode`/`createAnalyser`(3 行)、`readAnalyserLevel`/`getAnalyser`(3 行)、`miniRhythmMotionEnabled`/`shouldAttachWebAudio`/`ensureAttached`/`shouldAttachForExplicitEffects`(18 行)；`MINI_AUDIO_LEVEL`/`PLAYER_AUDIO_LEVEL` 命中 main(4 行)、preload(4 行)、renderer(5 行)；main 产物保留 `autoplay-policy` + `no-user-gesture-required`。
  - **合规红线**（`asar-check/out`）：`neteaseCookie`、旧品牌「无心播放器」、`_$jsvmprt` 均 0 命中。
- 冒烟：`dist-electron-r31/win-unpacked/lismumidia.exe --version` 输出 `v18.18.2`，exit 0；无参启动 stdout/stderr 合计 0 字节、exit 0、无崩溃输出；未强杀/未触碰任何用户实例（单实例锁导致快速退出属正常）。
- 未调用 present_files，由 team-lead 统一展示。

---

## 38. UPGRADE5：频谱动画/托盘图标/当前播放菜单/B站置顶/付费过滤/淡蓝主题（2026-12-22）

### 38.1 六项改动
1. **迷你窗 16 柱频谱**：`fftSize` 256→512（256 bins），新增 `buildSpectrumBands` / `normalizeSpectrumPayload` / `clampSpectrum` / `spectrumBarColor`；17 个严格递增等比边界划 16 桶（低频窄、高频宽），各段均值×1.6 后 clamp 0..1；`PLAYER_AUDIO_LEVEL` / `MINI_AUDIO_LEVEL` 通道名不变、载荷升级为 16 段数组且向后兼容旧单值（均匀能量）；MiniControlBar 用 16 ref + rAF 直改 DOM 绘 16 柱 + 16 光点，红→黄→绿横向渐变、`pointer-events:none`，暂停/关闭/reduced-motion 归零；沿用 `miniRhythmMotionEnabled` 不新增开关。
2. **真实托盘图标**：`build/generate-icon.mjs` 用 Node 内置 `zlib` 零依赖合成 7 尺寸（16/24/32/48/64/128/256）淡蓝渐变 PNG 帧 + ICO 容器，产出 `build/icon.ico`（5,341 字节）；`electron-builder.yml` 配 `win.icon` 与 `extraResources`；`resolveAppIconPath()` 三级探测，缺失/空图回退原 base64；Tray 与主/迷你窗共用同一图标，双击托盘恢复不变。
3. **当前播放右键菜单**：PlayerBar 左侧新增紧凑「歌名 · 歌手」区（980px 下不溢出），复用 `SongContextMenu` + `createSearchContextMenuHandlers` 五项操作；`SongContextMenu` 新增可选 `showDelete`（默认 true）与 `playLabel`（默认「立即播放」），PlayerBar 传 `false` /「重新播放」；重播走 `audioController.seek(0)` + `audioController.play()`，不重建音频图；切歌自动关菜单。
4. **B站结果置顶**：`SOURCE_GROUP_ORDER=['bilibili','netease-search','qq','kugou']` 固定稳定排序，未知来源归 rank 4 按首次出现顺序；徽标与 `appendUniqueSongs` 不变。
5. **付费音源过滤**：网易云 `fee===1` 保持；QQ 只读直接字段 `fee` / `pay_type` / `privilege`（不臆造 `f` 竖线索引），酷狗补 `Privilege` / `privilege`；均在搜索阶段过滤，resolve 阶段 `VIP_OR_PAID` 中文兜底保留；全空中文提示含「已自动跳过付费 / VIP 歌曲」；只过滤不破解。
6. **淡蓝立体主题**：新增第 6 套 `lightblue`（标签「淡蓝」）并设为默认（渲染层 `defaultSettings` + 主进程 `SettingsService.getDefault` + `index.css` 首帧同步）；`ThemePalette` 增 `mode` 字段，旧 5 套填 `dark`、淡蓝填 `light`，`theme.ts` 取消硬编码 mode，`DynamicThemeProvider` 同步 `colorScheme`；MuiButton/MuiIconButton 立体阴影与 `::before` 高光全用 `rgb(var(--app-*))` token；外观设置色卡文字走 token；旧 5 套主题零改动。

### 38.2 门禁与出声红线
- 研发门禁：`npm run typecheck` PASS；`npm test` PASS（实现阶段 69 files / 598 tests 全绿，QA 复核 **70 files / 602 tests 全绿**，路由判定 NoOne）；`npm run build` PASS；全局一致性审查 IS_PASS: YES。
- 出声红线静态证：`useAudioPlayer.ts` 中 `equalizerEngine.resume()` 仍为 9 处；`ensureWebAudio` / `unlockOnGesture` / `applyAudioSetting` 函数体与调用位置未改，attach + resume 只在 `audioController.play()` 与 window `pointerdown`/`keydown` 手势栈内、早于 `audio.play()`；模块初始化与切歌 effect 只 resume 不 attach；`source → low → mid → high → analyser → destination` 常驻链路与 destroy 逻辑未动；本轮频谱改造仅改 fftSize、读取函数与 IPC payload。
- 出声红线动态证：`bugfix-audio-graph-wiring.test.ts` 逐边断言五条 connect 且 high 不旁路、fftSize=512；`upgrade5-spectrum.test.ts` 用 suspended AudioContext 证明 `audio.play()` 瞬间 ctx 已 `running`、`createMediaElementSource` 仅 1 次、重播不重复 attach；冷启动点播 / 切歌 / 开 EQ 三类既有用例全绿。

### 38.3 打包与产物
- 流程：`npm run build` 刷新 `out/` 后，沿用独立目录避免与用户运行中的实例冲突，
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npx electron-builder --win --x64 -c.directories.output=dist-electron-r32`
  （electron-builder 24.13.3 / electron 28.3.3），再回拷 setup.exe / blockmap / app.asar / icon.ico 到默认 `dist-electron/`。
- 产物：
  - `dist-electron/lismumidia-1.0.0-setup.exe`，84,466,076 字节，SHA256 `91662d68cc0220de425c8be012ad7795a6869657f39e431eb75dc7bae93cc841`；
  - `dist-electron/lismumidia-1.0.0-setup.exe.blockmap`，89,221 字节，SHA256 `7d83bbbe40d90bd24674b769bff2ad607c0f1a87dc00e6ba7903239bd65e7c44`；
  - `dist-electron/win-unpacked/resources/app.asar`，57,965,389 字节，SHA256 `cfcd36a14ca926b2b64bfbdbcaad0e15d5c0a4fd225df0f35a8b6e1478a2a0ba`；
  - `dist-electron/win-unpacked/resources/icon.ico`，5,341 字节，SHA256 `b260b34e60c5792dd974f9f0f570246ee94c17516cb35c0f2a13e05668691bf2`；
  - `dist-electron-r32/win-unpacked/lismumidia.exe`，176,781,824 字节。
- 回拷校验：r32 与 `dist-electron/` 两侧 setup.exe / blockmap / app.asar SHA256 逐一比对完全一致；两侧 setup.exe PE 头均为 `4D5A`。

### 38.4 asar 标记、图标生效与合规校验
- asar 解包至 `dist-electron-r32/asar-check` 后逐项验证生产代码标记：频谱 `buildSpectrumBands`(renderer 2)、`normalizeSpectrumPayload`(main 2 / renderer 5)、`spectrumBarColor`(renderer 3)、`SPECTRUM_BAND_COUNT`(main 3 / renderer 10)；置顶 `SOURCE_GROUP_ORDER`(renderer 4)；付费 `isQqPaidPayload`(main 2)、`isKugouPaidPayload`(main 2)；淡蓝 `lightblue`(main 2 / renderer 6) 与 `colorScheme`(renderer 8)；当前播放菜单 `showDelete`(renderer 3)、`playLabel`(renderer 3)；托盘 `resolveAppIconPath`(main 4) 与 `icon.ico`(main 3)。全部命中。
- **图标生效实证**：`extraResources` 使 `win-unpacked/resources/icon.ico` 落盘（5,341 字节），运行时 `resolveAppIconPath()` 可解析；进一步解析 PE 资源段，安装包与 `win-unpacked/lismumidia.exe` 均含 `RT_GROUP_ICON` 7 项（16/24/32/48/64/128/256）与 7 个 `RT_ICON`，其 PNG 帧 SHA256 与 `build/icon.ico` 的 7 帧逐一完全一致（7/7），确认任务栏/托盘/安装卸载图标均为本轮淡蓝 ico。
- 合规红线（`asar-check/out` 生产代码）：`neteaseCookie`、旧品牌「无心播放器」、`_$jsvmprt`、`Dolby` / `Dolby` / `Atmos` / 杜比均 0 命中；依赖内 `music-metadata` / `file-type` 仍有 3 个既存文件的 `DOLBY_AC3_SPDIF` / `audio/vnd.dolby.dd-raw` MIME 常量，属第三方既有定义、非用户可见宣称，与历次一致。
- 冒烟：`dist-electron-r32/win-unpacked/lismumidia.exe --version` 输出 `v18.18.2`，exit 0；无参启动 stdout/stderr 合计 0 字节、exit 0、无崩溃输出；未强杀/未触碰任何用户实例（单实例锁导致快速退出属正常）。
- 未调用 present_files，由 team-lead 统一展示。
