# 音乐播放器（Windows 10）— 系统架构设计与任务分解

| 项目 | 内容 |
| --- | --- |
| 文档类型 | 系统架构设计（System Design）+ 任务分解（Task Decomposition） |
| 上游输入 | `docs/PRD.md`（产品经理 许清楚 v1.0 MVP） |
| 架构师 | 高见远（Gao）· Architect |
| 文档版本 | v1.0 |
| 目标平台 | Windows 10 x64，Electron 桌面应用，可打包 exe |
| 交付范围 | P0 全量 13 项 + P1 6 项 + P2 2 项（尽力交付） |

> 本文档是工程师直接编码的依据：文件列表、类型定义、IPC 契约、任务划分均已落到可实施粒度。请严格按「共享知识」章节的约定实现，以保证跨任务代码可拼装。

---

# Part A · 系统设计

## 1. 实现方案与框架选型

### 1.1 核心技术难点分析

| 难点 | 描述 | 应对策略 |
| --- | --- | --- |
| D1 大曲库扫描不阻塞 UI | 1 万首文件的递归枚举 + 元数据解析，若放在渲染进程会卡死界面 | 扫描与元数据解析全部放在**主进程**（异步），通过 IPC 进度事件驱动渲染进度条；数据库批量事务写入 |
| D2 音频格式兼容 | mp3/flac/m4a/wav/ogg 五种格式需开箱可播 | 采用 `HTMLAudioElement` 复用 Chromium 解码器（Electron 内置 Chromium 原生支持以上 5 种格式），零额外解码依赖 |
| D3 网络音频鉴权与 Range | B 站音频流需要 `Referer` 头且禁止跨域，直接设给 `<audio>` 会 403；进度拖动要求 HTTP Range 支持 | 主进程内置 **StreamProxyService**（本地回环 HTTP 服务，支持 Range 转发 + 注入请求头），网络/B 站源统一走代理地址；本地文件走 `file://` 直连 |
| D4 B 站接口不稳定 | 公开接口存在 WBI 签名、buvid3、风控 -412 等问题 | 优先免 Cookie 的 `playurl` 接口（`fnval=16` 取纯音频 DASH 轨）；失败时**友好提示并允许用户在设置中可选填写 Cookie（SESSDATA）**；绝不崩溃、绝不阻塞本地播放 |
| D5 桌面歌词窗交互 | 无边框透明置顶窗口 + 鼠标穿透 + 可拖动 + 与主窗口状态同步 | 独立 `BrowserWindow`（transparent/frame:false/alwaysOnTop/skipTaskbar）；歌词行区域 `setIgnoreMouseEvents(true,{forward:true})` 穿透，保留顶部拖拽条；状态由主窗口经 IPC 转发 |
| D6 音源合规与可扩展 | 不接入版权争议平台，且未来可插拔新音源 | 定义统一 `MusicSource` 接口 + `SourceManager` 注册表；内置「公开接口音源（免费/公共领域）」与「B 站公开接口音源」两个插件，设置页可启用/禁用 |
| D7 持久化性能与可靠性 | 曲库/歌单/收藏/历史/歌词缓存需结构化存储且异常退出不丢 | **better-sqlite3**（同步、事务、万首级查询快）存结构化数据 + **electron-store**（轻量 JSON）存设置；提供 StoreAdapter 兜底方案降低原生模块风险 |
| D8 界面响应速度 | 大列表渲染、歌词逐句高亮不能掉帧 | `react-window` 虚拟列表（固定行高 56px）；歌词用受控索引 + CSS transform 位移，避免整表重排 |

### 1.2 技术选型表（含理由）

| 层次 | 技术 | 版本建议 | 选择理由 |
| --- | --- | --- | --- |
| 桌面壳 | **Electron** | ^28.0.0 | Windows 10 + 透明置顶无边框窗口 + 全局快捷键 + 托盘的唯一务实选择；Chromium 解码器覆盖全部目标音频格式 |
| 构建 | **electron-vite** + **Vite** | ^2.0.0 / ^5.0.0 | 一套配置同时构建 main/preload/renderer，开发热更新开箱即用，与 electron-builder 无缝衔接（比手写多份 Vite 配置更不易出错） |
| 语言 | **TypeScript** | ^5.4.0 | IPC 契约、音源插件接口、数据模型需要强类型约束，跨进程拼装才可靠 |
| UI 框架 | **React** | ^18.2.0 | 生态成熟，虚拟列表/状态管理方案丰富 |
| 组件库 | **MUI (Material UI)** | ^5.15.0 | 深色主题、Dialog/Menu/Slider/Snackbar 等现成组件，减少自研成本 |
| 样式 | **Tailwind CSS** | ^3.4.0 | 布局/间距/深色配色快速实现；与 MUI 分工（见共享知识） |
| 状态管理 | **Zustand** | ^4.5.0 | 轻量、无 Provider 样板、选择器订阅避免全量重渲染；比 Redux 更适合本项目规模 |
| 结构化存储 | **better-sqlite3** | ^9.4.0 | 同步 API、事务、万首曲库查询/过滤性能远优于整块 JSON；仅在主进程使用 |
| 偏好存储 | **electron-store** | ^8.2.0 | 设置项小而简单，JSON 读写即可，无需建表与迁移 |
| 元数据解析 | **music-metadata** | ^9.0.0 | Node 端读取 ID3/Vorbis 标签、时长、比特率、内嵌封面，缺失时文件名兜底 |
| 文件枚举 | **fast-glob** | ^3.3.0 | 递归匹配多扩展名、性能好、跨平台路径规范化 |
| 虚拟列表 | **react-window** | ^1.8.10 | 固定行高列表最成熟稳定，配合 `FixedSizeList`（行高 56px） |
| 日志 | **electron-log** | ^5.0.0 | 主/渲染统一文件日志，异常可追溯 |
| 打包 | **electron-builder** | ^24.13.0 | 生成 Windows NSIS exe 安装包，处理 asarUnpack（better-sqlite3 原生模块） |
| 测试 | **Vitest** + **Testing Library** | ^1.4.0 | 与 Vite 同源、速度快，覆盖 LRC 解析、store、工具函数 |

**明确不采用**：Web Audio API（MVP 无需频谱/均衡，HTMLAudioElement 足够且更简单）；网易云/QQ 等版权平台 API（合规红线）；Redux Toolkit（对本项目过重）。

### 1.3 架构模式与分层

```
┌──────────────────────────────────────────────────────────────────┐
│ 渲染进程 Renderer (React)                                        │
│  Pages/Components → Zustand Stores → hooks(useAudioPlayer…)      │
│  → api 层 (window.electronAPI 类型化封装)                          │
├──────────────────────────────────────────────────────────────────┤
│ Preload (contextBridge)  —— 唯一 IPC 出入口，白名单暴露           │
├──────────────────────────────────────────────────────────────────┤
│ 主进程 Main                                                      │
│  IPC Handlers → Services(Scanner/Playlist/Lyric/StreamProxy…)     │
│  → SourceManager → [PublicApiSource | BilibiliSource]             │
│  → DatabaseService(SQLite) / SettingsService(electron-store)      │
│  Windows: MainWindow / LyricWindow · Tray · GlobalShortcut        │
└──────────────────────────────────────────────────────────────────┘
```

- **分层模式**：渲染层（MVVM 中的 View+ViewModel）、Preload 桥接层、主进程服务层（含仓储）、数据层。
- **插件模式**：`MusicSource` 接口 + `SourceManager` 注册表，新增音源只需新增一个实现文件并在 `sources/index.ts` 注册。
- **单一数据源**：播放状态以渲染进程 `playerStore` 为准，主进程仅镜像用于快捷键/托盘；曲库/歌单以 SQLite 为准，渲染 store 为其视图。

### 1.4 关键技术方案细则

#### 1.4.1 持久化方案
- `better-sqlite3` 表结构：`songs`、`playlists`、`playlist_songs`、`favorites`、`history`、`lyric_cache`、`queue_state`。
- 所有歌曲/歌单/收藏/历史/歌词缓存走 `DatabaseService` 的仓储方法；**主进程独占数据库连接**，渲染进程只经 IPC 访问。
- `electron-store` 保存 `settings`（文件夹路径、歌词样式、音源开关、快捷键、Cookie 等）。
- **风险与兜底**：better-sqlite3 为原生模块，打包需 `npmRebuild` + `asarUnpack: ["node_modules/better-sqlite3/**"]`。若 CI 原生重建失败，`DatabaseService` 内部可切换为基于 `electron-store` 的 JSON 适配器（定义 `StoreAdapter` 接口），保证 MVP 仍可交付。

#### 1.4.2 音频播放方案
- 播放引擎 = 渲染进程中的单个 `HTMLAudioElement`（由 `useAudioPlayer` 管理）。
- **本地歌曲**：`pathToFileURL(filePath).href` 直接赋给 `audio.src`，Chromium 支持 file 协议 Range，进度拖动原生可用。
- **网络/B 站歌曲**：`audio.src = http://127.0.0.1:<port>/stream/:id`（StreamProxy 地址），由 StreamProxy 负责向源站取流并支持 Range。
- `useAudioPlayer` 监听 `timeupdate / loadedmetadata / ended / error`，驱动进度、歌词同步、播放模式切换。

#### 1.4.3 StreamProxyService（本地流代理）
- 主进程启动一个 `http.Server` 监听 `127.0.0.1` 随机端口（仅本机可达）。
- `register(url, headers)` → 生成 `id`，存入内存表；返回代理地址。
- `GET /stream/:id`：解析请求的 `Range` 头 → 用 Electron `net`/`fetch` 带自定义头（如 `Referer: https://www.bilibili.com/`、`User-Agent`）请求源站 → 透传状态码、`Content-Type`、`Accept-Ranges`、`Content-Range` → 流式 pipe 回 `<audio>`。
- TTL 过期清理内存表；404/502 返回明确错误，渲染层提示「音源暂不可用」并允许切歌。

#### 1.4.4 B 站音源解析方案（务实降级）
1. `parseUrl(input)`：正则提取 `BV[0-9A-Za-z]{10}` / `av\d+`。
2. `GET /x/web-interface/view?bvid=...` → `cid`、标题、UP 主、时长、封面。
3. `GET /x/player/playurl?bvid=&cid=&qn=64&fnval=16&fourk=0`（携带可选 Cookie）→ 优先 `dash.audio[0].baseUrl`（纯音频，省带宽），失败回退 `fnval=0` 的 `durl[0].url`。
4. 请求头注入 `Referer` 后交 StreamProxy 代理播放。
5. `search(keyword)`：`/x/web-interface/search/type?search_type=video&keyword=...` 映射为歌曲候选。
6. **降级策略**：返回 `-412/-403` 或解析失败 → 抛出带中文说明的 `SourceError`，设置页提示「可在设置中填写 B 站 Cookie 提升成功率」；不弹系统错误框、不影响本地曲库播放。

#### 1.4.5 歌词方案
- 获取优先级：`同名 .lrc 本地文件` → `LRCLIB 公开歌词 API（免鉴权，按 track_name + artist_name 匹配，返回带时间轴歌词）` → 缓存进 `lyric_cache` → 均无则展示「暂无歌词」。
- 解析：`src/renderer/src/utils/lrcParser.ts` 将 LRC 解析为 `LyricLine[]`（支持 `[mm:ss.xx]` 与 `offset`）。
- 同步：`useLyrics` 依据 `audio.currentTime` 二分查找当前行索引，高亮 + CSS transform 滚动；进度跳转 `seek` 时重新定位。
- 桌面歌词：`useAudioPlayer` 把 `{lines, currentIndex, progress}` 经 `api.lyric.pushState` 发到主进程，主进程 `webContents.send('lyric:render')` 转发到歌词窗渲染进程。

#### 1.4.6 桌面歌词窗通信
- 主窗口与歌词窗加载同一 React 应用，通过启动参数 `?window=lyric` 区分（`App.tsx` 分流到 `DesktopLyricApp`）。
- 拖拽：歌词窗顶部拖拽条 `onMouseDown` → IPC `lyric:drag-start` → 主进程按 `screen.getCursorScreenPoint()` 与窗口位置差持续 `setPosition`（`mouse.move` 期间）；歌词行区域 `setIgnoreMouseEvents(true,{forward:true})` 实现点击穿透，关闭按钮区域恢复可点击。

---

## 2. 文件列表及相对路径

```
music-player/
├── package.json                         # 依赖声明 + scripts(dev/build/dist/test)
├── electron.vite.config.ts              # electron-vite 三端构建配置(main/preload/renderer)
├── tsconfig.json                        # 渲染进程 TS 配置(jsx/react DOM)
├── tsconfig.node.json                   # 主进程/preload TS 配置(node 类型)
├── tailwind.config.js                   # Tailwind 扫描路径 + 深色主题扩展
├── postcss.config.js                    # Tailwind/Autoprefixer 管线
├── electron-builder.yml                 # exe(NSIS,x64) 打包 + asarUnpack(better-sqlite3)
├── .eslintrc.cjs                        # ESLint + TS + react-hooks 规则
├── .gitignore                           # 忽略 node_modules/dist/out
├── index.html                           # 渲染进程 HTML 入口(Vite 注入)
├── src/
│   ├── shared/                          # ★ 三端共享，禁止引入 node/react 专属 API
│   │   └── types/
│   │       ├── models.ts                # Song/Playlist/Lyric/Settings/PlayMode 等模型
│   │       ├── source.ts                # MusicSource/SearchOptions/ResolvedTrack 契约
│   │       ├── ipc.ts                   # IPC 通道常量 + IpcResult + 进度/歌词载荷类型
│   │       └── index.ts                 # 统一 re-export
│   ├── main/                            # ★ 主进程
│   │   ├── index.ts                     # app 生命周期、单实例锁、创建窗口/托盘/快捷键、注册 IPC
│   │   ├── windows/
│   │   │   ├── mainWindow.ts             # 创建主 BrowserWindow(自绘标题栏、无边框)
│   │   │   └── lyricWindow.ts            # 创建透明置顶歌词窗 + 拖拽/穿透控制
│   │   ├── ipc/
│   │   │   ├── index.ts                  # 汇总注册所有 handler
│   │   │   ├── libraryHandlers.ts        # 扫描/导入/查询/删除歌曲
│   │   │   ├── playlistHandlers.ts       # 歌单 CRUD + 收藏 + 历史 + 队列
│   │   │   ├── sourceHandlers.ts         # 音源 search/resolve/parseUrl + 开关
│   │   │   ├── lyricHandlers.ts          # 歌词获取 + 转发到歌词窗 + 拖拽/样式
│   │   │   └── settingsHandlers.ts       # 设置读写 + 开机自启 + 选择文件夹对话框
│   │   ├── services/
│   │   │   ├── DatabaseService.ts        # better-sqlite3 连接、建表、仓储方法、StoreAdapter 兜底
│   │   │   ├── SettingsService.ts        # electron-store 读写 Settings + 默认值
│   │   │   ├── MetadataService.ts        # music-metadata 读取标签/封面，文件名兜底
│   │   │   ├── LibraryScanner.ts         # fast-glob 递归扫描 + 增量更新 + 进度事件
│   │   │   ├── PlaylistService.ts        # 歌单/收藏/历史/队列业务逻辑(基于 DatabaseService)
│   │   │   ├── LyricService.ts           # 本地 lrc + LRCLIB 在线获取 + 缓存
│   │   │   ├── StreamProxyService.ts     # 本地 HTTP 流代理(Range + 自定义头 + TTL)
│   │   │   ├── SourceManager.ts          # 音源插件注册表(注册/启用/禁用/search/resolve)
│   │   │   ├── ShortcutService.ts        # globalShortcut 注册与触发转发(P1)
│   │   │   └── TrayService.ts            # 系统托盘 + 菜单 + 最小化到托盘(P2)
│   │   ├── sources/
│   │   │   ├── PublicApiSource.ts        # 公开接口音源插件(免费/公共领域音频)
│   │   │   ├── BilibiliSource.ts         # B站公开接口音频解析插件
│   │   │   └── index.ts                  # 注册内置音源到 SourceManager
│   │   └── utils/
│   │       ├── http.ts                   # 统一 fetch 封装(UA/超时/错误归一化)
│   │       ├── path.ts                   # 扩展名白名单、路径规范化、文件名兜底
│   │       └── logger.ts                 # electron-log 初始化(main/renderer 共用配置)
│   ├── preload/
│   │   └── index.ts                      # contextBridge 暴露白名单 window.electronAPI
│   └── renderer/
│       └── src/
│           ├── main.tsx                   # React 入口，按 ?window=lyric 分流 App
│           ├── App.tsx                    # 根组件：MainApp / DesktopLyricApp 分流 + 全局 Provider
│           ├── theme.ts                   # MUI 深色主题 tokens(与 Tailwind 配色对齐)
│           ├── index.css                  # Tailwind 指令 + 全局样式 + 歌词窗透明样式
│           ├── api/
│           │   └── index.ts               # window.electronAPI 的类型化封装(统一解包 IpcResult)
│           ├── store/
│           │   ├── playerStore.ts         # 当前歌曲/队列/播放模式/播放中/进度/音量
│           │   ├── libraryStore.ts        # 曲库列表/筛选/扫描进度
│           │   ├── playlistStore.ts       # 歌单列表/当前歌单
│           │   ├── settingsStore.ts       # 设置镜像
│           │   └── lyricStore.ts          # 歌词行/当前索引/桌面歌词状态
│           ├── hooks/
│           │   ├── useAudioPlayer.ts      # HTMLAudioElement 引擎：播放/暂停/切歌/seek/音量
│           │   ├── useLyrics.ts           # 歌词拉取 + 当前行同步 + 推送桌面歌词窗
│           │   ├── useIpcEvents.ts        # 订阅主进程推送事件(扫描进度/快捷键/歌词)
│           │   └── useLyricDrag.ts        # 歌词窗拖拽 IPC
│           ├── components/
│           │   ├── layout/
│           │   │   ├── TitleBar.tsx       # 自绘标题栏 + 搜索框 + 最小化/最大化/关闭
│           │   │   ├── Sidebar.tsx        # 左侧导航(歌曲库/喜欢/最近/歌单/网络/B站)
│           │   │   └── MainLayout.tsx     # 三栏 + 底部控制条整体布局
│           │   ├── library/
│           │   │   ├── SongList.tsx       # react-window 虚拟列表 + 表头
│           │   │   ├── SongRow.tsx        # 单行(序号/标题/歌手/时长) + 双击播放
│           │   │   ├── SongContextMenu.tsx# 右键菜单(加入歌单/收藏/删除/播放)
│           │   │   └── ScanImportBar.tsx  # 扫描本地/导入按钮 + 进度条
│           │   ├── player/
│           │   │   ├── PlayerBar.tsx      # 底部控制条容器
│           │   │   ├── ProgressBar.tsx    # 进度拖动 + 时间显示
│           │   │   └── VolumeControl.tsx  # 音量滑块 + 静音
│           │   ├── nowplaying/
│           │   │   ├── CoverPanel.tsx     # 专辑封面(内嵌/cover.jpg/占位图)
│           │   │   └── TrackInfo.tsx      # 歌名/歌手/专辑 + 歌词开关
│           │   ├── sources/
│           │   │   ├── NetworkSourceView.tsx  # 公开接口音源搜索结果页
│           │   │   └── BilibiliSourceView.tsx # B站搜索 + BV号/链接粘贴解析
│           │   ├── playlist/
│           │   │   ├── PlaylistPanel.tsx  # 歌单 CRUD UI
│           │   │   └── QueuePanel.tsx     # 当前播放队列：增删/清空/拖拽排序/双击播放
│           │   ├── lyric/
│           │   │   ├── LyricView.tsx      # 右侧内嵌歌词(高亮/滚动)
│           │   │   └── DesktopLyricApp.tsx# 桌面歌词窗 React 根(拖拽条/歌词行/关闭)
│           │   ├── settings/
│           │   │   ├── SettingsDialog.tsx # 设置对话框容器 + Tab
│           │   │   ├── GeneralSettings.tsx
│           │   │   ├── LyricSettings.tsx
│           │   │   ├── SourceSettings.tsx # 音源启用/禁用 + B站 Cookie
│           │   │   └── ShortcutSettings.tsx
│           │   └── common/
│           │       ├── ConfirmDialog.tsx  # 删除二次确认
│           │       ├── ToastHost.tsx      # MUI Snackbar 全局错误/提示
│           │       └── EmptyState.tsx     # 空状态占位
│           ├── pages/
│           │   ├── LibraryPage.tsx        # 歌曲库(扫描/导入/搜索筛选 FR-19)
│           │   ├── FavoritesPage.tsx      # 我喜欢(FR-09)
│           │   ├── RecentPage.tsx         # 最近播放(FR-10)
│           │   ├── PlaylistPage.tsx       # 我的歌单
│           │   ├── NetworkPage.tsx        # 网络音源(FR-15)
│           │   └── BilibiliPage.tsx       # B站音源(FR-16)
│           ├── utils/
│           │   ├── format.ts              # 时长/比特率/文件大小格式化
│           │   └── lrcParser.ts           # LRC 解析(时间轴/offset)
│           └── __tests__/
│               ├── lrcParser.test.ts
│               ├── format.test.ts
│               └── playerStore.test.ts
└── docs/
    ├── PRD.md
    ├── ARCHITECTURE.md                    # 本文档
    ├── class-diagram.mermaid              # 类图(同步副本)
    └── sequence-diagram.mermaid           # 时序图(同步副本)
```

---

## 3. 数据结构与接口

### 3.1 TypeScript 核心接口定义

```ts
// ===== src/shared/types/models.ts =====
export type SongSourceType = 'local' | 'public' | 'bilibili';
export type PlayMode = 'sequence' | 'single-loop' | 'list-loop' | 'random';

/** 统一歌曲模型（本地/网络/B站共用） */
export interface Song {
  id: string;                 // crypto.randomUUID()
  title: string;
  artist: string;
  album: string;
  duration: number;           // 秒
  bitrate?: number;           // kbps
  source: SongSourceType;
  sourceId?: string;          // 音源插件 id，如 'public-api' / 'bilibili'
  filePath?: string;          // 本地绝对路径（source=local）
  coverPath?: string;         // 内嵌封面导出路径 / cover.jpg / 占位
  remoteUrl?: string;         // 代理后可播放地址（网络/B站）
  rawUrl?: string;            // 源站原始 URL
  bvid?: string;              // B站 BV 号
  size?: number;              // 字节
  addedAt: number;            // Unix 毫秒时间戳
}

export interface Playlist {
  id: string;
  name: string;
  songIds: string[];
  isSystem: boolean;          // true=我喜欢/最近播放，禁止删除
  createdAt: number;
  updatedAt: number;
}

export interface LyricLine {
  time: number;               // 秒
  text: string;
}

export interface Lyric {
  songId: string;
  lines: LyricLine[];
  offsetMs: number;           // 时间轴偏移
  source: 'local' | 'online' | 'none';
}

export interface PlayHistoryItem {
  songId: string;
  playedAt: number;
}

export interface LyricStyle {
  enabled: boolean;
  fontSize: number;
  color: string;
  activeColor: string;
  lineHeight: number;
  alwaysOnTop: boolean;
  opacity: number;            // 0~1
}

export type ShortcutAction =
  | 'playPause' | 'next' | 'prev' | 'volumeUp' | 'volumeDown';

export interface Settings {
  musicFolders: string[];
  autoStart: boolean;
  minimizeToTray: boolean;
  volume: number;             // 0~100
  playMode: PlayMode;
  lyric: LyricStyle;
  enabledSources: Record<string, boolean>;  // sourceId -> 是否启用
  shortcuts: Record<ShortcutAction, string>;
  bilibiliCookie: string;     // 可选 SESSDATA
  theme: 'dark';
  language: 'zh-CN';
}
```

```ts
// ===== src/shared/types/source.ts =====
// 可插拔音源插件契约（FR-14 核心）
export interface SearchOptions {
  page?: number;
  pageSize?: number;
}

/** resolve 返回的可播放轨道，headers 交给 StreamProxy 注入 */
export interface ResolvedTrack {
  url: string;
  headers?: Record<string, string>;
  expiresAt?: number;         // Unix ms，可选过期时间
}

export interface MusicSource {
  readonly id: string;        // 唯一标识，如 'public-api'、'bilibili'
  readonly name: string;
  readonly description: string;
  isEnabled(): boolean;
  /** 关键词搜索 → 候选歌曲列表（含 source/sourceId/rawUrl 等） */
  search(keyword: string, options?: SearchOptions): Promise<Song[]>;
  /** 候选歌曲 → 可播放轨道（含真实 URL 与所需请求头） */
  resolve(song: Song): Promise<ResolvedTrack>;
  /** URL/BV号解析（可选）：B站源实现，其他源可不实现 */
  parseUrl?(input: string): Promise<Song | null>;
}

/** 音源统一错误，携带可展示的中文信息 */
export class SourceError extends Error {
  constructor(
    public code: 'NETWORK' | 'RISK_CONTROL' | 'NOT_FOUND' | 'DISABLED' | 'PARSE',
    message: string
  ) {
    super(message);
    this.name = 'SourceError';
  }
}
```

```ts
// ===== src/shared/types/ipc.ts =====
/** 所有 IPC invoke 的统一返回包，渲染层 api 层统一解包 */
export interface IpcResult<T = unknown> {
  code: number;               // 0=成功；非0=错误码
  data?: T;
  message?: string;           // 失败时的中文提示
}

export interface ScanProgress {
  scanned: number;
  total: number;
  currentFile: string;
}

export interface ScanResult {
  added: number;
  updated: number;
  removed: number;
}

export interface LyricUpdatePayload {
  songId: string;
  lines: LyricLine[];
  currentIndex: number;
  progress: number;           // 秒
}

/** IPC 通道常量（唯一来源，主进程与 preload 均引用） */
export const IPC = {
  LIB_SCAN: 'library:scan',
  LIB_IMPORT: 'library:import',
  LIB_LIST: 'library:list',
  LIB_DELETE: 'library:delete',
  LIB_SCAN_PROGRESS: 'library:scan-progress',   // 事件(main→renderer)

  PLAYLIST_CREATE: 'playlist:create',
  PLAYLIST_RENAME: 'playlist:rename',
  PLAYLIST_DELETE: 'playlist:delete',
  PLAYLIST_ADD_SONG: 'playlist:add-song',
  PLAYLIST_REMOVE_SONG: 'playlist:remove-song',
  PLAYLIST_LIST: 'playlist:list',
  FAVORITE_TOGGLE: 'favorite:toggle',
  HISTORY_ADD: 'history:add',
  HISTORY_LIST: 'history:list',
  QUEUE_SAVE: 'queue:save',

  SOURCE_LIST: 'source:list',
  SOURCE_SEARCH: 'source:search',
  SOURCE_RESOLVE: 'source:resolve',
  SOURCE_PARSE_URL: 'source:parse-url',
  SOURCE_TOGGLE: 'source:toggle',

  LYRIC_GET: 'lyric:get',
  LYRIC_PUSH_STATE: 'lyric:push-state',         // 主窗口→主进程
  LYRIC_RENDER: 'lyric:render',                 // 主进程→歌词窗(事件)
  LYRIC_OPEN: 'lyric:open',
  LYRIC_CLOSE: 'lyric:close',
  LYRIC_DRAG_START: 'lyric:drag-start',
  LYRIC_CONFIG: 'lyric:config',

  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_PICK_FOLDER: 'settings:pick-folder',

  PLAYER_CONTROL: 'player:control',            // 快捷键/托盘→主窗口(事件)
} as const;
```

### 3.2 音源插件接口契约说明

- 每个插件是**单独文件**，导出 `createXxxSource(deps): MusicSource` 工厂函数；`deps` 注入 `SettingsService`、`StreamProxyService`。
- `search` 只返回**候选歌曲**（不强求可播放），`resolve` 才做取流地址解析——这样搜索快、播放时才付出去解析成本。
- `parseUrl` 为可选方法，`SourceManager` 遍历所有已启用且实现该方法的源，返回首个非 null 结果。
- `resolve` 返回的 `headers` 由主进程交给 `StreamProxyService` 注入，渲染层不接触鉴权信息。
- 任何异常都包装为 `SourceError`，由 IPC handler 转成 `{code:非0, message}`。

### 3.3 关键类关系图（Mermaid classDiagram）

```mermaid
classDiagram
    direction LR

    class Song {
        +string id
        +string title
        +string artist
        +string album
        +number duration
        +number bitrate
        +SongSourceType source
        +string sourceId
        +string filePath
        +string remoteUrl
        +string bvid
        +number addedAt
    }
    class Playlist {
        +string id
        +string name
        +string[] songIds
        +boolean isSystem
        +number createdAt
        +number updatedAt
    }
    class Lyric {
        +string songId
        +LyricLine[] lines
        +number offsetMs
        +string source
    }
    class LyricLine {
        +number time
        +string text
    }
    class Settings {
        +string[] musicFolders
        +number volume
        +PlayMode playMode
        +LyricStyle lyric
        +Record enabledSources
        +Record shortcuts
        +string bilibiliCookie
    }

    class DatabaseService {
        -Database db
        +init() void
        +upsertSong(song Song) void
        +listSongs(filter string) Song[]
        +deleteSong(id string) void
        +createPlaylist(name string) Playlist
        +renamePlaylist(id string, name string) void
        +deletePlaylist(id string) void
        +addToPlaylist(pid string, sid string) void
        +toggleFavorite(sid string) void
        +addHistory(sid string) void
        +saveLyric(lyric Lyric) void
        +saveQueue(songIds string[]) void
    }
    class SettingsService {
        -Store store
        +get() Settings
        +set(patch Partial~Settings~) void
        +getDefault() Settings
    }
    class MetadataService {
        +readTags(filePath string) Partial~Song~
        +extractCover(filePath string) string
    }
    class LibraryScanner {
        -MetadataService meta
        -DatabaseService db
        +scan(folders string[], onProgress Function) ScanResult
        +importFiles(paths string[]) Song[]
        -incrementalUpdate(dbSet Set, files string[]) void
    }
    class PlaylistService {
        -DatabaseService db
        +create(name string) Playlist
        +rename(id string, name string) void
        +remove(id string) void
        +toggleFavorite(sid string) void
        +listRecent() PlayHistoryItem[]
    }
    class LyricService {
        -DatabaseService db
        +getForSong(song Song) Lyric
        -readLocalLrc(song Song) Lyric
        -fetchOnline(song Song) Lyric
    }
    class StreamProxyService {
        -Map~string,ResolvedTrack~ tracks
        -Server server
        +start() number
        +register(track ResolvedTrack) string
        +handleRange(req, res) void
        +cleanupExpired() void
    }
    class SourceManager {
        -Map~string,MusicSource~ sources
        -SettingsService settings
        -StreamProxyService proxy
        +register(source MusicSource) void
        +list() MusicSource[]
        +search(keyword string) Promise~Song[]~
        +resolve(song Song) Promise~string~
        +parseUrl(input string) Promise~Song~
        +toggle(id string, enabled boolean) void
    }

    class MusicSource {
        <<interface>>
        +string id
        +string name
        +isEnabled() boolean
        +search(keyword string, options SearchOptions) Promise~Song[]~
        +resolve(song Song) Promise~ResolvedTrack~
        +parseUrl(input string) Promise~Song~
    }
    class PublicApiSource {
        +string id
        +search(keyword string) Promise~Song[]~
        +resolve(song Song) Promise~ResolvedTrack~
    }
    class BilibiliSource {
        +string id
        +search(keyword string) Promise~Song[]~
        +resolve(song Song) Promise~ResolvedTrack~
        +parseUrl(input string) Promise~Song~
        -extractBV(input string) string
        -getPlayUrl(bvid string, cid string) ResolvedTrack
    }
    class IPCBridge {
        <<preload>>
        +library Object
        +playlist Object
        +source Object
        +lyric Object
        +settings Object
    }
    class PlayerStore {
        <<zustand>>
        +Song current
        +Song[] queue
        +PlayMode mode
        +boolean playing
        +number progress
        +number volume
        +play(song Song) void
        +next() void
        +prev() void
        +setProgress(t number) void
    }
    class useAudioPlayer {
        -HTMLAudioElement audio
        +attach() void
        +play() void
        +pause() void
        +seek(t number) void
        +setVolume(v number) void
    }
    class LyricWindow {
        +create() BrowserWindow
        +sendState(payload LyricUpdatePayload) void
        +startDrag() void
        +setIgnoreMouseEvents(v boolean) void
    }

    MusicSource <|.. PublicApiSource : 实现
    MusicSource <|.. BilibiliSource : 实现
    SourceManager o-- MusicSource : 注册/管理
    SourceManager --> StreamProxyService : 使用
    SourceManager --> SettingsService : 读取开关
    BilibiliSource --> StreamProxyService : 代理音频流
    PublicApiSource --> StreamProxyService : 代理音频流

    LibraryScanner --> MetadataService : 使用
    LibraryScanner --> DatabaseService : 写入
    PlaylistService --> DatabaseService : 使用
    LyricService --> DatabaseService : 缓存
    LyricService ..> Lyric : 产出
    Lyric "1" *-- "n" LyricLine : 包含
    Playlist "1" o-- "n" Song : songIds 引用
    Song ..> Lyric : 关联

    IPCBridge ..> PlayerStore : 渲染层调用
    IPCBridge ..> SourceManager : IPC 转发
    PlayerStore --> useAudioPlayer : 驱动
    useAudioPlayer ..> LyricWindow : 经 IPC 推送歌词状态
```

---

## 4. 程序调用流程（Mermaid sequenceDiagram）

### 4.1 本地扫描建库（FR-01/02/03）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant R as 渲染进程 LibraryPage
    participant P as Preload window.api
    participant M as 主进程 library:scan handler
    participant S as LibraryScanner
    participant MD as MetadataService
    participant DB as DatabaseService

    U->>R: 点击「扫描本地」或首次配置文件夹
    R->>P: api.library.scan(folders)
    P->>M: ipcRenderer.invoke('library:scan', folders)
    M->>S: scan(folders, onProgress)
    S->>S: fast-glob 递归枚举(mp3/flac/m4a/wav/ogg)
    S-->>M: 触发 onProgress(total 已知)
    M-->>P: webContents.send('library:scan-progress', {scanned,total,currentFile})
    P-->>R: 进度事件 → libraryStore.scanProgress
    loop 每个文件(批处理,每 50 首一事务)
        S->>MD: readTags(filePath)
        MD-->>S: title/artist/album/duration/bitrate/cover(缺失→文件名兜底)
        S->>DB: upsertSong(song)
    end
    S->>DB: 标记并删除已不在磁盘的记录(增量)
    S-->>M: ScanResult {added,updated,removed}
    M-->>P: IpcResult<ScanResult>
    P-->>R: 结果 → 显示 Snackbar「扫描完成，新增 N 首」
    R->>R: libraryStore.reload() → 虚拟列表刷新
```

### 4.2 网络音源搜索与播放（FR-14/15）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant R as 渲染进程 NetworkPage
    participant P as Preload
    participant M as 主进程 source handler
    participant SM as SourceManager
    participant PS as PublicApiSource
    participant SP as StreamProxyService
    participant AP as 公开音频接口

    U->>R: 输入关键词搜索
    R->>P: api.source.search(keyword)
    P->>M: invoke('source:search', keyword)
    M->>SM: search(keyword)
    SM->>SM: 过滤 enabledSources 中为 true 的插件
    SM->>PS: search(keyword)
    PS->>AP: GET 公开搜索接口(keyword)
    AP-->>PS: 结果列表(标题/歌手/时长/直链)
    PS-->>SM: Song[] (source='public')
    SM-->>M: 聚合结果
    M-->>R: IpcResult<Song[]>
    R->>R: 展示搜索结果列表
    U->>R: 双击某首
    R->>P: api.source.resolve(song)
    P->>M: invoke('source:resolve', song)
    M->>SM: resolve(song)
    SM->>PS: resolve(song)
    PS->>AP: 取真实播放直链(必要时二次请求)
    AP-->>PS: playUrl
    PS-->>SM: ResolvedTrack {url, headers}
    SM->>SP: register(track) → proxyId
    SP-->>SM: http://127.0.0.1:<port>/stream/<proxyId>
    SM-->>M: 代理地址
    M-->>R: IpcResult<string> (remoteUrl)
    R->>R: playerStore.play({...song, remoteUrl}) → audio.src=代理地址 播放
    Note over SP: <audio> 每次 Range 请求由代理转发到源站，支持进度拖动
```

### 4.3 B 站链接解析与播放（FR-16）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant R as 渲染进程 BilibiliPage
    participant P as Preload
    participant M as 主进程 source handler
    participant BS as BilibiliSource
    participant SS as SettingsService
    participant BAPI as B站公开接口
    participant SP as StreamProxyService

    U->>R: 粘贴 BV号/链接 或 关键词搜索
    alt 粘贴链接/BV号
        R->>P: api.source.parseUrl(input)
        P->>M: invoke('source:parse-url', input)
        M->>BS: parseUrl(input)
        BS->>BS: extractBV(input) 正则提取 BV 号
    else 关键词搜索
        R->>P: api.source.search(keyword)
        P->>M: invoke('source:search')
        M->>BS: search(keyword) → Song[](含 bvid)
        U->>R: 双击结果
        R->>P: api.source.resolve(song)
        P->>M: invoke('source:resolve')
        M->>BS: resolve(song)
    end
    BS->>SS: get().bilibiliCookie (可选)
    BS->>BAPI: GET /x/web-interface/view?bvid=... → cid/标题/UP主
    BAPI-->>BS: view 数据
    BS->>BAPI: GET /x/player/playurl?bvid=&cid=&fnval=16&fourk=0 (带可选 Cookie)
    alt 成功且风控通过
        BAPI-->>BS: dash.audio[0].baseUrl (纯音频)
    else -412/-403 风控
        BAPI-->>BS: 错误码
        BS-->>M: throw SourceError('RISK_CONTROL','B站接口受限，请在设置中填写 Cookie 或稍后重试')
        M-->>R: IpcResult{code:非0, message}
        R->>R: ToastHost 友好提示(不阻塞本地播放)
    end
    BS-->>M: ResolvedTrack {url, headers:{Referer:'https://www.bilibili.com/'}}
    M->>SP: register(track) → proxyId
    SP-->>M: 代理地址
    M-->>R: IpcResult<Song + remoteUrl>
    R->>R: playerStore.play(...) → 播放 B站音频
```

### 4.4 播放与歌词同步（FR-05/13）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant R as 渲染进程 useAudioPlayer
    participant Store as playerStore / lyricStore
    participant H as useLyrics
    participant LY as LyricService(经 IPC)
    participant LW as 桌面歌词窗

    U->>R: 双击播放 / 点击播放暂停
    R->>R: audio.play() / pause()
    R->>Store: 更新 playing、progress
    R->>LY: api.lyric.get(song) (本地 lrc → 在线 → 缓存)
    LY-->>H: Lyric {lines[], offsetMs}
    H->>Store: lyricStore.setLines(lines)
    loop audio 播放期间 timeupdate(~250ms)
        R->>Store: setProgress(audio.currentTime)
        Store->>H: 订阅 progress
        H->>H: 二分查找 currentIndex(按 time+offset)
        H->>Store: lyricStore.setCurrentIndex(i)
        Store->>R: LyricView 高亮当前行 + transform 滚动
        H->>R: api.lyric.pushState({lines,currentIndex,progress})
        R-->>LW: 主进程 webContents.send('lyric:render', payload) → 歌词窗渲染
    end
    U->>R: 拖动进度条 seek
    R->>R: audio.currentTime = t
    R->>H: 重新定位 currentIndex → 歌词同步跳转
    Note over R: ended 事件 → 按 playMode 决定下一曲/循环/随机
```

### 4.5 桌面歌词窗通信：主进程 ↔ 渲染进程 IPC（FR-11）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant MW as 主窗口渲染进程
    participant M as 主进程
    participant LW as 歌词窗 BrowserWindow/渲染
    participant S as 系统 screen

    U->>MW: 点击「歌词开关」或设置里启用
    MW->>M: api.lyric.open()
    M->>LW: 创建透明无边框置顶窗口(transparent,frame:false,alwaysOnTop,skipTaskbar)
    M->>LW: loadURL(index.html?window=lyric)
    LW-->>M: did-finish-load
    M->>LW: webContents.send('lyric:config', settings.lyric)
    LW->>LW: 应用字体/颜色/行距/透明度

    Note over MW,LW: 歌词状态来自 4.4 的 pushState 链路
    MW->>M: api.lyric.pushState(payload)
    M->>LW: webContents.send('lyric:render', payload)
    LW->>LW: 高亮当前句、上下句弱化、transform 滚动

    U->>LW: 在拖拽条按下并移动鼠标
    LW->>M: api.lyric.drag-start({deltas})
    M->>S: screen.getCursorScreenPoint()
    S-->>M: 当前坐标
    M->>LW: win.setPosition(x-offsetX, y-offsetY)
    Note over LW: 歌词行区域 setIgnoreMouseEvents(true,{forward:true}) 点击穿透<br/>关闭按钮区域恢复可点击

    U->>LW: 点击关闭 ×
    LW->>M: api.lyric.close()
    M->>LW: win.close() + 通知主窗口 lyricStore.enabled=false
    M->>MW: webContents.send('lyric:closed')
```

---

## 5. 待明确事项（附默认建议，不阻塞开发）

| # | 待确认问题 | 架构默认建议（立即按此实现） |
| --- | --- | --- |
| 1 | 公开音源具体选型与稳定性 | `PublicApiSource` 做成**可配置端点**（设置中可改 baseURL），默认指向免鉴权的公共/免费音频搜索接口；不可用时返回空结果 + 友好提示，B 站源作为主力网络音源兜底 |
| 2 | B 站 Cookie / 接口变动 | 默认**免 Cookie** 尝试 `playurl(fnval=16)`；设置页提供**可选 Cookie(SESSDATA)** 输入框；风控 -412/-403 时中文提示，不崩溃 |
| 3 | 歌词来源与授权 | 本地 `.lrc` 优先；在线默认 **LRCLIB**（社区开放、免鉴权、带时间轴）；无匹配显示「暂无歌词」 |
| 4 | 数据存储位置与格式 | `%APPDATA%/windows_music_player/`：`library.db`(SQLite) + `settings.json`(electron-store)；卸载时不自动清理用户曲库数据 |
| 5 | 快捷键冲突 | 默认 `Ctrl+Alt+↑/↓/←/→`、`Ctrl+Alt+P`；设置页可改；注册失败提示「快捷键被占用」，不强注册 |
| 6 | 打包与更新 | 本期仅 electron-builder NSIS x64 exe，**不引入自动更新**；后续可加 electron-updater |
| 7 | 多语言/主题 | 本期**仅简体中文 + 深色主题**，但主题 tokens 集中在 `theme.ts`，预留切换 |
| 8 | 曲库规模上限 | 按 1 万首设计：`react-window` 虚拟列表 + SQLite 索引 + 后台扫描；超过 2 万首提示性能可能下降 |

---

# Part B · 任务分解

## 6. 依赖包列表

### dependencies（运行时）

| 包 | 用途 |
| --- | --- |
| `react@^18.2.0` | UI 框架 |
| `react-dom@^18.2.0` | React DOM 渲染 |
| `@mui/material@^5.15.0` | 组件库（Dialog/Menu/Slider/Snackbar 等） |
| `@emotion/react@^11.11.0` | MUI 样式引擎 |
| `@emotion/styled@^11.11.0` | MUI 样式引擎 |
| `@mui/icons-material@^5.15.0` | 图标 |
| `zustand@^4.5.0` | 轻量状态管理 |
| `react-window@^1.8.10` | 虚拟列表 |
| `better-sqlite3@^9.4.0` | 结构化数据持久化（主进程） |
| `electron-store@^8.2.0` | 设置持久化 |
| `music-metadata@^9.0.0` | 音频元数据/封面解析 |
| `fast-glob@^3.3.0` | 递归文件枚举 |
| `electron-log@^5.0.0` | 文件日志 |

### devDependencies（开发/构建/测试）

| 包 | 用途 |
| --- | --- |
| `electron@^28.0.0` | 桌面运行时（开发期依赖） |
| `electron-vite@^2.0.0` | 三端统一构建与开发服务器 |
| `vite@^5.0.0` | 构建底座（electron-vite 依赖，显式声明） |
| `@vitejs/plugin-react@^4.2.0` | React JSX 转换/HMR |
| `electron-builder@^24.13.0` | 打包 Windows exe(NSIS) |
| `@electron/rebuild@^3.6.0` | 原生模块(better-sqlite3)重建 |
| `typescript@^5.4.0` | 类型检查 |
| `@types/node@^20.0.0` | Node 类型 |
| `@types/react@^18.2.0` / `@types/react-dom@^18.2.0` | React 类型 |
| `@types/react-window@^1.8.8` | 虚拟列表类型 |
| `@types/better-sqlite3@^7.6.0` | SQLite 类型 |
| `tailwindcss@^3.4.0` / `postcss@^8.4.0` / `autoprefixer@^10.4.0` | 样式管线 |
| `vitest@^1.4.0` / `jsdom@^24.0.0` | 单元测试 |
| `@testing-library/react@^14.2.0` / `@testing-library/jest-dom@^6.4.0` | 组件/store 测试 |
| `eslint@^8.56.0` / `@typescript-eslint/parser@^7.0.0` / `@typescript-eslint/eslint-plugin@^7.0.0` / `eslint-plugin-react-hooks@^4.6.0` | 代码规范 |

## 7. 任务列表（按依赖顺序）

> 共 **5 个任务**（硬上限），按功能模块/层次分组，每个任务含 ≥3 个文件；T02/T03 仅依赖 T01，避免长 linear 链。

### T01 — 项目基础设施与工程脚手架
- **优先级**：P0
- **依赖**：无
- **源文件**：
  `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `tailwind.config.js`, `postcss.config.js`, `electron-builder.yml`, `.eslintrc.cjs`, `.gitignore`, `index.html`,
  `src/shared/types/models.ts`, `src/shared/types/source.ts`, `src/shared/types/ipc.ts`, `src/shared/types/index.ts`,
  `src/main/index.ts`（骨架：app 生命周期 + 单实例锁）, `src/main/utils/logger.ts`, `src/main/utils/http.ts`, `src/main/utils/path.ts`,
  `src/preload/index.ts`（contextBridge 白名单骨架）,
  `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`（分流骨架）, `src/renderer/src/theme.ts`, `src/renderer/src/index.css`
- **交付标准**：`npm run dev` 能启动 Electron 窗口显示 React 页面；`npm run build` 与 `npm run dist` 配置可用；三端共享类型可编译通过。

### T02 — 主进程数据与服务层（持久化 / 扫描 / 歌单 / 歌词 / 音源 / IPC）
- **优先级**：P0
- **依赖**：T01
- **源文件**：
  `src/main/services/DatabaseService.ts`, `SettingsService.ts`, `MetadataService.ts`, `LibraryScanner.ts`, `PlaylistService.ts`, `LyricService.ts`, `StreamProxyService.ts`, `SourceManager.ts`,
  `src/main/sources/PublicApiSource.ts`, `BilibiliSource.ts`, `index.ts`,
  `src/main/ipc/index.ts`, `libraryHandlers.ts`, `playlistHandlers.ts`, `sourceHandlers.ts`, `lyricHandlers.ts`, `settingsHandlers.ts`,
  `src/main/windows/mainWindow.ts`, `lyricWindow.ts`
- **覆盖需求**：FR-01/02/03/08/09/10/12/14/15/16 的后端能力
- **交付标准**：所有 IPC handler 返回 `IpcResult`；扫描有进度事件；音源搜索/解析可用且失败有中文提示；数据库建表与增量更新正确。

### T03 — 渲染层状态管理与音频播放引擎
- **优先级**：P0
- **依赖**：T01
- **源文件**：
  `src/renderer/src/api/index.ts`,
  `src/renderer/src/store/playerStore.ts`, `libraryStore.ts`, `playlistStore.ts`, `settingsStore.ts`, `lyricStore.ts`,
  `src/renderer/src/hooks/useAudioPlayer.ts`, `useLyrics.ts`, `useIpcEvents.ts`, `useLyricDrag.ts`,
  `src/renderer/src/utils/format.ts`, `lrcParser.ts`
- **覆盖需求**：FR-05/06/13 引擎层 + 全量 store 基础
- **交付标准**：Zustand store 可独立单测；`useAudioPlayer` 支持播放/暂停/切歌/seek/音量/四种播放模式；LRC 解析与同步索引正确。

### T04 — 主界面 UI 组件与页面
- **优先级**：P0
- **依赖**：T03
- **源文件**：
  `src/renderer/src/components/layout/TitleBar.tsx`, `Sidebar.tsx`, `MainLayout.tsx`,
  `components/library/SongList.tsx`, `SongRow.tsx`, `SongContextMenu.tsx`, `ScanImportBar.tsx`,
  `components/player/PlayerBar.tsx`, `ProgressBar.tsx`, `VolumeControl.tsx`,
  `components/nowplaying/CoverPanel.tsx`, `TrackInfo.tsx`,
  `components/sources/NetworkSourceView.tsx`, `BilibiliSourceView.tsx`,
  `components/playlist/PlaylistPanel.tsx`, `QueuePanel.tsx`,
  `components/common/ConfirmDialog.tsx`, `ToastHost.tsx`, `EmptyState.tsx`,
  `src/renderer/src/pages/LibraryPage.tsx`, `FavoritesPage.tsx`, `RecentPage.tsx`, `PlaylistPage.tsx`, `NetworkPage.tsx`, `BilibiliPage.tsx`
- **覆盖需求**：FR-04/05/06/07/08/09/10/15/16/19 的前端呈现
- **交付标准**：三栏 + 底部控制条布局完整；虚拟列表流畅；双击播放、右键菜单、拖拽排序、删除二次确认可用；深色主题统一。

### T05 — 桌面歌词窗 + 设置页 + 全局快捷键/托盘 + 集成与测试
- **优先级**：P0（歌词窗/设置）· P1（快捷键）· P2（托盘/持久化）
- **依赖**：T03, T04（T02 的 IPC 契约已由 T01 类型锁定）
- **源文件**：
  `src/renderer/src/components/lyric/LyricView.tsx`, `DesktopLyricApp.tsx`,
  `components/settings/SettingsDialog.tsx`, `GeneralSettings.tsx`, `LyricSettings.tsx`, `SourceSettings.tsx`, `ShortcutSettings.tsx`,
  `src/main/services/ShortcutService.ts`, `TrayService.ts`,
  `src/renderer/src/__tests__/lrcParser.test.ts`, `format.test.ts`, `playerStore.test.ts`
- **覆盖需求**：FR-11/12/13（歌词窗）、FR-17/18（快捷键/设置）、FR-20/21（状态持久化/托盘）
- **交付标准**：透明置顶可拖动歌词窗可开关且同步高亮；设置页各配置项生效；快捷键可用；托盘可用；单测通过；`npm run dist` 产出可安装 exe。

### 7.1 需求覆盖矩阵（FR → 任务）

| FR | 需求 | 任务 |
| --- | --- | --- |
| FR-01/02/03 | 扫描/导入/元数据 | T02（后端）+ T04（UI） |
| FR-04 | 专辑封面 | T02 + T04 |
| FR-05/06 | 播放控制/模式 | T03（引擎）+ T04（UI） |
| FR-07 | 播放列表管理 | T02 + T03 + T04 |
| FR-08 | 歌单管理 | T02 + T04 |
| FR-09/10 | 收藏/历史 | T02 + T04 |
| FR-11 | 桌面歌词窗 | T02 + T03 + T05 |
| FR-12/13 | 歌词获取/同步 | T02 + T03 + T05 |
| FR-14 | 可插拔音源架构 | T01（契约）+ T02 |
| FR-15 | 网络音源搜索播放 | T02 + T04 |
| FR-16 | B站解析播放 | T02 + T04 |
| FR-17 | 全局快捷键 | T05 |
| FR-18 | 设置页 | T05 |
| FR-19 | 曲库搜索筛选 | T04 |
| FR-20 | 播放状态持久化 | T02 + T05 |
| FR-21 | 最小化到托盘 | T05 |

## 8. 共享知识（跨文件约定，全员必读）

1. **语言与命名**：代码标识符/文件用英文 camelCase（组件 PascalCase）；所有用户可见文案用简体中文；注释中文。
2. **IPC 通道**：只能用 `src/shared/types/ipc.ts` 的 `IPC` 常量，禁止硬编码字符串；主进程用 `ipcMain.handle` 处理 invoke，推送用 `webContents.send`；preload 是唯一暴露面，采用白名单 `contextBridge.exposeInMainWorld('electronAPI', {...})`。
3. **统一返回包**：所有 `invoke` 返回 `IpcResult<T>`（`code=0` 成功）；渲染层 `api/index.ts` 统一解包，非 0 抛错并经 `ToastHost` 显示 `message`。**禁止跨 IPC 抛出原始异常**。
4. **状态管理**：渲染侧单源为 Zustand；`playerStore` 为播放状态唯一来源，主进程仅镜像（快捷键/托盘通过 `player:control` 事件通知主窗口更新 store）；不要在两个 store 复制同一份数据。
5. **时间/ID/路径**：所有时间戳为 Unix **毫秒** number；ID 用 `crypto.randomUUID()`；曲库存绝对路径（Windows 反斜杠），跨进程传递不做相对化；时间显示统一 `mm:ss`。
6. **错误处理**：主进程 service 抛 `SourceError` / 带中文 message 的 Error，IPC handler 统一 catch → `{code:非0,message}`；全程用 `electron-log` 落盘；渲染层错误统一 `ToastHost`；删除操作必须经 `ConfirmDialog` 二次确认。
7. **音源插件注册**：每个插件导出 `createXxxSource(deps): MusicSource`，在 `src/main/sources/index.ts` 中 `sourceManager.register(...)`；`id` 全局唯一；`search` 返回候选、`resolve` 返回可播放轨道、`parseUrl` 可选；开关由 `settings.enabledSources[id]` 决定。
8. **流媒体约定**：本地源 `file://` 直连；网络/B 站源经 `StreamProxyService` 代理（必须实现 Range 转发与 `Referer` 注入）；渲染层永不接触真实鉴权头。
9. **样式分工**：MUI 负责交互组件（Dialog/Menu/Slider/Snackbar/Button），Tailwind 负责布局/间距/颜色/响应式；深色主题 tokens 只在 `theme.ts` 定义，`index.css` 用 Tailwind 指令；歌词窗使用独立透明样式类。
10. **虚拟化**：歌曲列表用 `react-window` 的 `FixedSizeList`，行高固定 **56px**，列表容器高度由 flex 计算后传入；不要在行内做重计算。
11. **歌词解析**：LRC 时间格式 `[mm:ss.xx]`，支持 `offset:`；`lrcParser` 为纯函数便于单测；同步用二分查找，避免每帧遍历。
12. **兼容性**：目标 Windows 10 x64 / 1366×768+ / 高 DPI；`BrowserWindow` 设置 `webPreferences.contextIsolation=true`、`nodeIntegration=false`（安全基线）。

## 9. 任务依赖图（Mermaid）

```mermaid
graph TD
    T01["T01 项目基础设施与工程脚手架<br/>(配置+入口+共享类型+工具)"]
    T02["T02 主进程数据与服务层<br/>(DB/扫描/歌单/歌词/音源/IPC)"]
    T03["T03 渲染层状态与音频引擎<br/>(stores/hooks/api/utils)"]
    T04["T04 主界面 UI 与页面<br/>(布局/列表/播放条/音源页)"]
    T05["T05 歌词窗+设置+快捷键/托盘+集成测试"]

    T01 --> T02
    T01 --> T03
    T03 --> T04
    T02 --> T05
    T03 --> T05
    T04 --> T05

    classDef p0 fill:#2d3748,stroke:#4fd1c5,color:#fff;
    classDef p1 fill:#2d3748,stroke:#f6ad55,color:#fff;
    class T01,T02,T03,T04 p0;
    class T05 p1;
```

## 10. 实施风险与切换开关（给工程师的提示）

| 风险 | 触发条件 | 预案 |
| --- | --- | --- |
| better-sqlite3 原生模块打包失败 | `npm run dist` 重建报错 | `DatabaseService` 切换 `StoreAdapter` 为 electron-store JSON 实现；功能不变，万首级性能略降 |
| B 站接口风控 | 返回 -412/-403 | 提示填 Cookie；仍失败则保留本地播放，网络源降级为空结果 |
| 公开音源接口不可用 | 请求失败/跨域 | `PublicApiSource` 返回空 + 提示；B 站源作为网络播放主通道 |
| Electron Chromium 不支持某格式 | 个别 m4a/ogg 编码 | 提示该格式暂不支持并跳过，用 `music-metadata` 预检格式 |

---

> **交付确认**：本设计覆盖 PRD P0 全 13 项 + P1 6 项 + P2 2 项；工程师可严格按第 2 节文件树、第 3 节接口、第 7 节任务列表直接编码拼装。
