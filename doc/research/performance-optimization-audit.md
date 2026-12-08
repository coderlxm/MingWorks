# MingWorks 项目性能审计与优化跟踪

> 更新时间：2026-12-08  
> 审计标准：代码实证确凿、可通过中小幅度修改落地、不影响现有功能、预计单项收益 > 50%。

---

## 一、项目整体架构与运行形态

MingWorks 为单用户个人工具集合（Node.js 24 + TypeScript + pnpm），由 **2 套核心后端运行时** 与 **7 个前端/看板应用** 组成：

| 运行时 / 应用 | 部署与入口 | 核心职责与持久化 |
|---|---|---|
| **常驻 Bot 与内置看板 API** | `bwgdc01`（`src/resident.ts`） | Telegraf 交互、`node-schedule` 定时推送（天气/游戏新闻/英语/GitHub/V2EX/AV/Steam/巡检/生活提醒）、本地 Fastify 看板 API（start.gg、Reminders、Servers）；SQLite `data/notinews.sqlite` |
| **Journal 个人站点服务** | `rndc02` 容器（`src/journal-server/index.ts`） | Fastify 5 + `better-sqlite3`，提供公开/私密流、TipTap 富文本文章、Google Drive 相册/视频库、简历、游戏墙、留言板、tus 投稿、RSS/JSON Feed、自建访问统计、AI 知识库问答；`JOURNAL_DATA_DIR/journal.sqlite` + `assets/` |
| **`apps/journal-web/`** | Journal 服务静态托管 | Vue 3 + Pinia + Vue Router + Element Plus + Vant + TipTap + PhotoSwipe + `motion-v` |
| **`apps/journal-analytics/`** | 与 `journal-web` 协同构建 | React 19 + Recharts + Tailwind CSS 4 访问统计看板 |
| **`apps/lu-dashboard/`** | `bwgdc01`（独立 Hono BFF） | Vue 3 + ECharts 6 个人记录统计看板 |
| **`apps/startgg-dashboard/`** | `bwgdc01`（Fastify BFF 代理） | Vue 3 start.gg 赛事与选手实时监控看板 |
| **`apps/reminder-dashboard/`** | `bwgdc01`（Fastify BFF 代理） | Vue 3 提醒与生活日程管理看板 |
| **`apps/server-dashboard/`** | `bwgdc01`（Fastify BFF 代理） | Vue 3 服务器巡检与备份健康状态看板 |
| **`apps/bless-card/`** | 独立服务（Fastify BFF） | Vue 3 + Three.js 3D 交互电子贺卡 |

---

## 二、高收益性能缺陷清单与交付跟踪

### 状态说明
- `进行中`：当前批次正在实施
- `已完成`：已完成代码改造并审查合入
- `待评估`：后续批次，等待排期确认

---

### A. Journal 后端数据与接口（`src/journal-server/`）

| 编号 | 批次 | 状态 | 模块与主要位置 | 性能缺陷与根因 | 中小幅度优化方案 | 预计收益 | 实际改动说明 |
|---|---|---|---|---|---|---|---|
| **A1** | 第一批 | 已完成（2026-12-08） | `data/database.ts`<br>`analytics/analyticsRepository.ts` | 未显式锁定 SQLite WAL 参数（`cache_size` 默认仅 2MB、`temp_store` 默认落盘），且 `better-sqlite3` 写入语句每次重复 `prepare()`，埋点心跳等高频写入开销偏高（注：`better-sqlite3` 构建默认含 `SQLITE_DEFAULT_SYNCHRONOUS=1` 与 `timeout=5000`）。 | 在 `openJournalDatabase()` 显式锁定 `synchronous = NORMAL`、`busy_timeout = 5000`、`cache_size = -32000`、`temp_store = MEMORY`；在 `AnalyticsRepository` 构造函数预编译缓存 3 条写入语句。 | 写入延迟与高频开销显著下降，消除临时 B-tree 落盘 | 在 `openJournalDatabase()` 显式设置了 4 项 PRAGMA，并在 `AnalyticsRepository` 构造函数中预编译缓存了 `recordPageview`、`recordActivity`、`recordEvent` 三条写入 Statement。 |
| **A2** | 第一批 | 已完成（2026-12-08） | `data/repository.ts`<br>`knowledge/knowledgeRepository.ts` | 列表查询逐行调 `toEntry()` 引发 3N+1 查询（`/api/feed` 一次 61 条 SQL、`/rss.xml` 101 条 SQL）、每次重编译 SQL、读路径对已入库 `rich_body_json` 重复执行 Zod 整树校验；`listContributions` 与 AI 会话 `toMessage` 同存 N+1 / N×M 查询。 | 基于 `json_each(?)` 新增批量水合 `toEntries()`（`listPublicFeed`、`list`、`listPage`、`listOnThisDay`、`listArticleDrafts`）、`listContributions` 批量查资产、`toMessages()` 批量查存在性；缓存固定 SQL 语句；读路径跳过 `rich_body_json` Zod 校验。 | SQL 执行数降 **>90%**，列表/会话耗时与 CPU 降 **65%–85%** | 在 `JournalRepository` 新增基于 `json_each(?)` 的 `toEntries()` 批量水合（资产/媒体组/点赞/有效评论/访客点赞态）及 `listContributions` 批量查资产，预编译缓存固定 SQL，读路径直接 `JSON.parse(rich_body_json)`；在 `JournalKnowledgeRepository` 新增 `toMessages()` 批量检查来源条目存在性。 |
| **A3** | 第二批 | 待评估 | `data/repository.ts` (`searchDiscovery`) | SQL 不做关键词过滤且 `SELECT e.*` 全表拉取未使用的 512KB `rich_body_json` 等大字段；JS 层逐行 Zod 解析并以 `[...value].map(...).every(...)` 做 `O(L×Q)` 暴力搜索。 | 仅投影摘要必需列；关键词粗筛下推 SQLite（`LIKE` / FTS5）；JS 排序改原生 `String.indexOf` 并移除逐行 Zod。 | 搜索耗时与 CPU 降 **90%–99%**，I/O 降 **>80%** | — |
| **A4** | 第一批 | 已完成（2026-12-08） | `data/repository.ts`<br>`siteProfileService.ts`<br>`resume/resumeService.ts`<br>`routes/resume.ts` | `/api/site-profile`、`/api/feed/tags`、`/rss.xml` 及简历每页鉴权均调用 `getResumeOrNull()` / `getSiteProfileOrNull()`，每次同步读出最高 10MB 简历 BLOB 与头像 WebP BLOB 后丢弃；`resolveContent()` 重复查库两次；简历页查询同时拉取亮/暗双份 BLOB。 | 拆分不含 BLOB 的元数据查询（`getSiteProfileMetadataOrNull`、`getResumeMetadataOrNull`、`getResumeRenderOrNull`、单主题预览页查询）；`JournalSiteProfileService` 内存缓存元数据；`resolveContent` 合并为单次查询；`authorize` 先鉴权再按需读原文件。 | 高频接口 SQLite I/O 与堆内存分配降 **>95%**，耗时降 **80%–95%** | `JournalRepository` 拆出不含 BLOB 的元数据/渲染查询与单主题预览页查询；`JournalSiteProfileService` 增加元数据内存缓存；`JournalResumeService` 复用 `isAuthorized`，`resolveContent` 合并为单次无 BLOB 查询，下载鉴权通过后再按需读取完整文件。 |
| **A5** | 第二批 | 待评估 | `analytics/analyticsRepository.ts`<br>`data/repository.ts`<br>`data/migrations.ts` | `/api/me/analytics` 单次发 16 条 SQL 重复扫同区间 9 遍且空算跳出率；月归档 `strftime(...)` 致索引失效；频道时间线索引列序失配导致临时 B-tree 排序；媒体组缺覆盖列。 | 统计接口用 `.iterate()` 单遍聚合（16 条 → 4 条）；月归档改 UTC 范围比较；新增迁移补充 4 个精准部分/覆盖索引。 | 统计耗时降 **70%–85%**；列表/归档查询降 **60%–90%** | — |
| **A6** | 第二批 | 待评估 | `routes/feeds.ts`<br>`guestbook/*`<br>`interactions/*` | `/rss.xml`、`/feed.json`、`/api/guestbook`、评论接口无缓存/ETag，每次请求同步全量渲染 Markdown/TipTap + `sanitize-html`；评论分组 `O(N²)`；互动热路径加载完整 `Entry`。 | Feed 与留言板加内存缓存与强 `ETag`（304）；评论按 `(id, updatedAt)` 缓存渲染并改 `Map` 分组；互动鉴权改轻量元数据查询。 | 稳态请求 CPU 与耗时降 **>90%**，互动接口降 **60%–85%** | — |

---

### B. Journal 媒体处理与 Google Drive 管线（`src/journal-server/`）

| 编号 | 批次 | 状态 | 模块与主要位置 | 性能缺陷与根因 | 中小幅度优化方案 | 预计收益 | 实际改动说明 |
|---|---|---|---|---|---|---|---|
| **B1** | 第二批 | 待评估 | `media/videoPreview.ts`<br>`media/videoNormalization.ts`<br>`drive/driveVideoIngestService.ts` | 3 帧 `ffmpeg` 串行执行且生成 4K PNG 落盘后再二次解码；`videoNormalization` 未透传已知 `duration` 且干等 500MB remux 落盘；云盘代理无缓存重复拉取 4 遍 Drive 容器头。 | 3 帧改 `Promise.all` 并发并直接在 `ffmpeg` 缩放后管道输出内存 Buffer；透传 `duration` 并与 `-c copy` 并行；云盘代理加 8–16MB 区间内存缓存共享容器头。 | 本地抽帧降 **70%–85%**，云盘绑定降 **60%–75%** | — |
| **B2** | 第二批 | 待评估 | `photos/photoLibraryService.ts`<br>`drive/videoLibraryService.ts` | 相册与视频库 TTL 过期刷新时，在 `for` 循环中逐个子目录串行调用 `drive.listChildren()`。 | 使用 `p-limit(6)` 并行拉取全部子目录。 | 目录扫描耗时降 **70%–83%**（3.5x–6x） | — |
| **B3** | 第三批 | 待评估 | `contributions/contributionService.ts`<br>`contributions/contributionMedia.ts`<br>`resume/resumePreview.ts`<br>`entries/webEntryUploadService.ts` | 投稿全局 `pLimit(1)` 单线程串行且单图解码两次；简历 PNG 重复解码且亮/暗无损 WebP 串行；Web 上传把已落盘大图整块 `readFile` 再 `writeFile`。 | 投稿仅锁配额预占，转码改 `pLimit(3)` + `sharp.clone()`；简历单页单次解码去 `ensureAlpha()` 并行编码；Web 传图改 `stat` + `copyFile`。 | 批量投稿与多页简历降 **60%–75%**；Web 传图内存拷贝降 **~100%** | — |

---

### C. Journal 前端（`apps/journal-web/`）

| 编号 | 批次 | 状态 | 模块与主要位置 | 性能缺陷与根因 | 中小幅度优化方案 | 预计收益 | 实际改动说明 |
|---|---|---|---|---|---|---|---|
| **C1** | 第二批 | 待评估 | `components/article/RichArticleRenderer.vue`<br>`components/content/ContentHtml.vue`<br>`components/content/ContentCode.vue` | 公开阅读文章同步拉入 `@tiptap/html` + ProseMirror + 37 种 `lowlight` 语言包（`dist` 实测约 766 KB JS），且每个代码块重复 `createLowlight(common)`。 | 用纯函数直接将 `JournalRichDocument` JSON 转为受控 HTML 剥离编辑器依赖；`ContentCode` 改 `defineAsyncComponent` 且 `lowlight` 提为模块单例。 | 文章页 JS 体积降 **70%–89%**（~766 KB → ~80–230 KB） | — |
| **C2** | 第一批 | 已完成（2026-12-08） | `components/ui/JournalProgressiveVideo.vue`<br>`components/journal/MediaGallery.vue` | 瀑布流视频卡片仅展示封面，但距视口 240px 内即创建离屏 `<video preload="auto">` 全量下载完整视频，且受 `<KeepAlive>` 缓存长期不释放；封面图硬编码 `loading="eager"`。 | 移除列表卡片自动 `preload="auto"` 预加载逻辑（点击打开详情再由 `JournalMediaStage` 加载播放）；封面图改 `loading="lazy"`。 | 列表浏览无效视频带宽降 **90%–100%**，弱网图流加载快 **>70%** | 已移除 `JournalProgressiveVideo.vue` 的 `IntersectionObserver` 视频预加载逻辑与 `preloadVideo` 属性，并将封面 `<img>` 改为 `loading="lazy"`；同步清理 `MediaGallery.vue` 传参。 |
| **C3** | 第一批 | 已完成（2026-12-08） | `components/ui/JournalProgressiveImage.vue` | 外层传入 `loading="lazy"`，但组件内部模糊预览图硬编码 `loading="eager"`，百图相册瞬间并发 100–300 个屏外请求；原图就绪还死等预览图，完成后不卸载模糊 `<img>`。 | 预览图透传 `:loading="loading"`；原图就绪立即切 `loaded` 并在淡出后（或立即）卸载模糊预览 `<img>`。 | 百图相册首屏初始请求降 **>80%**，清晰图出图快 **>50%** | 预览 `<img>` 改用 `:loading="loading"`；原图就绪立即切换 `loaded`，并在 `@animationend` 或减少动态效果/预览未就绪/出错时通过 `v-if="previewVisible"` 卸载模糊预览节点。 |
| **C4** | 第一批 | 已完成（2026-12-08） | `composables/useFrontendUpdate.ts`<br>`main.ts`、`EntryCard.vue`、`ArticleCardContent.vue`、`JournalDetailContent.vue`<br>`composables/useProfileStories.ts`<br>`api/entries.ts`、`AppHeader.vue` | 1. 仅 1 行 40 位 hex 校验却在首页同步打入 `zod`（~150 KB）；公开卡片同步引入后台专属管理菜单/弹窗，且 `main.ts` 全局引入 Element Plus `dropdown`/`loading` 级联 CSS。<br>2. 首页 `/` 同时触发 3 次 `/api/feed`（页面 1 次 + `AppHeader` 无缓存拉 `life` 与 `interest`），切页返回反复重拉。 | 去 `zod` 改原生校验；后台菜单/弹窗与 `ProfileStoryViewer` 改 `defineAsyncComponent` 并下沉 CSS；`fetchPublicFeed` 增加首页在途请求去重，`useProfileStories` 复用去重并模块级缓存结果。 | 首屏 CSS 减 **>65%**、关键资源降 **~50%**；首页 `/api/feed` **3 次 → 1 次（-67%）** | `useFrontendUpdate.ts` 移除 `zod` 改原生正则；管理菜单/弹窗及 `ProfileStoryViewer` 改为异步组件，Element Plus `dropdown`/`loading` 样式下沉至对应后台组件；`entries.ts` 增加首屏在途去重，`useProfileStories.ts` 复用访客 ID 并增加模块级缓存。 |
| **C5** | 第三批 | 待评估 | `components/photos/PhotoGalleryItem.vue`<br>`stores/aiChat.ts`<br>`components/content/MarkdownBody.vue` | 相册每张图各自挂 `motion-v` `useScroll` + 双层 `<motion.div>`；AI 流式回答每个 token 同步全量重跑 `marked` + `DOMPurify` + 强制回流（O(T²)）。 | 相册改共享单个 `IntersectionObserver` + 原生 CSS；AI 流式用 50–80ms `setTimeout` 合并刷新并按已完成块缓存。 | 相册滚动主线程开销降 **>90%**；AI 长回答 CPU 降 **>85%** | — |

---

### D. 常驻 Bot、定时追踪与独立 Dashboard（`src/services/`、`src/reminders/`、`apps/*`）

| 编号 | 批次 | 状态 | 模块与主要位置 | 性能缺陷与根因 | 中小幅度优化方案 | 预计收益 | 实际改动说明 |
|---|---|---|---|---|---|---|---|
| **D1** | 第一批 | 已完成（2026-12-08） | `services/startgg/*`<br>`reminders/db.ts`<br>`reminders/migrations.ts` | 1. 取 Top 16/32 种子却串行翻完最大 Pools 阶段全量页面（500–5000 人赛事发 10–100+ 请求）。<br>2. 赛事发现逐选手串行查 GraphQL，且全局 `pLimit(1)` 使所有 `Promise.all` 退化为串行。<br>3. 快轮询冗余请求 `fetchEventFinalPhaseMeta`；多赛事串行；看板重复查库/读盘校验、缺 3 个索引、批写无事务。 | `fetchPhaseSeeds` 覆盖 `1..N` 即提前终止；新增每批 8 人×25 条的 GraphQL 别名批量查近期对局；放宽至 `pLimit(3)` + 滑动窗口限速；合并 header/state 查询、已知 finalPhase 并行拉取；`runStartggWatchOnce` 用 `Promise.allSettled` 并发并全量收尾；`mtime` 缓存配置（`structuredClone` 隔离）；补 v28 3 个索引 + 事务批写 + 看板复用查询。 | 种子抓取降 **90%–99%**；发现+轮询耗时降 **65%–85%**；写库降 **>90%** | `fetchPhaseSeeds` 覆盖 `1..N` 即停；新增 `fetchPlayersRecentSets`（8 人×25 条）替换串行发现；放宽至 `pLimit(3)` + 60s 滑动窗口限速 + `collectPages` 动态并发分页；合并 header/state 查询、已知 finalPhase 并行、`Promise.allSettled` 并发（成功赛事照常完成通知再抛出失败）与状态防回退合并；`mtimeMs/size` 缓存+深拷贝；补齐 v28 3 个索引、事务批写与看板上下文复用。 |
| **D2** | 第一批 | 已完成（2026-12-08） | `services/steam/steamPriceClient.ts`<br>`services/steam/steamPriceTracker.ts` | 循环逐个串行请求完整 `appdetails`（单条 30–150KB 含简介/截图/DLC），但只取 `price_overview`。 | 新增 `fetchSteamPricesBatch` 用 `appids=...&filters=price_overview` 每批 30 个批量查价（独立 schema 校验），保留逐游戏通知后立即更新快照。 | 耗时降 **85%–95%**，网络流量降 **>98%** | 保留 `fetchSteamPrice` 供 `/steam add` 使用；新增每批 30 个的 `fetchSteamPricesBatch`（`filters=price_overview` 独立 schema），`runSteamPriceWatchOnce` 批量取价后按顺序发送通知并逐项更新快照。 |
| **D3** | 第三批 | 待评估 | `reminders/dashboard.ts`<br>`reminders/repository.ts`<br>`services/monitoring/serverHealthRepository.ts` | Reminders 看板拉取全量历史且 `runItem` 触发 N+1；`server_health_checks` 无索引全表排序并全量 `JSON.parse` 全部历史快照。 | `listRecurringRuns` 选出已 JOIN 的规则字段，条件与分页下推 SQL；`server_health_checks` 建索引并用 `.iterate()` 扫够 30 天及在线时间即停。 | 长期运行后耗时与内存分配降 **>85%–90%** | — |
| **D4** | 第三批 | 待评估 | `services/av/avTracker.ts`<br>`fetchers/games.ts` | AV `processLabelTarget` 先对 30 条全跑完 Cheerio 解析再去重；AV 目标与游戏新闻 3 个 RSS 串行抓取。 | 先批量 SQL 去重，仅对新条目轻量提取；AV 组内 `pLimit(3)`、游戏 RSS 改 `Promise.allSettled`。 | 抓取耗时降 **55%–70%**，AV 常态解析 CPU 降 **>90%** | — |
| **D5** | 第三批 | 待评估 | `apps/startgg-dashboard/`<br>`apps/lu-dashboard/`<br>`apps/journal-analytics/`<br>`apps/reminder-dashboard/`<br>`apps/server-dashboard/`<br>`apps/bless-card/` | `startgg` 看板串行 3–4 个 API；`lu`/`analytics` 同步打入全量图表库且与 `reminder`/`server` 存在前置 `/session` 双 RTT 瀑布流；`analytics` 切后台仍 30s 轮询；`lu` 缺 `immutable` 头；`bless-card` 空闲帧重传 520 粒子缓冲并更新隐藏雕塑。 | `startgg` 改 `Promise.all`；图表页懒加载 + 直接请求业务接口凭 401 判登录；`analytics` 监听 `visibilitychange`；`lu` 补 `immutable` 头；`bless-card` 跳过空粒子缓冲上传与隐藏雕塑更新。 | `startgg` 延迟降 **66%–75%**；`lu`/`analytics` 包降 **65%–88%**、RTT 减 **50%**；`bless-card` 空闲开销降 **>80%** | — |

---

## 三、分批交付记录

- **第一批（已完成，2026-12-08）**：`A1`、`A2`、`A4`、`C2`、`C3`、`C4`、`D1`、`D2`
- **第二批（待评估）**：`A3`、`A5`、`A6`、`B1`、`B2`、`C1`
- **第三批（待评估）**：`B3`、`C5`、`D3`、`D4`、`D5`
