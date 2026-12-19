# AV 检查更新直抓 JavBus 改造方案

日期：2026-12-19

## 1. 背景与目标

当前 AV 检查更新依赖本机 Docker 中的 `RSSHub + Redis`（`http://localhost:1200/javbus/...`），仅服务 3 条 AV 订阅却常驻约 132MB 内存，且存在以下问题：
- `label`/`studio` 路由下 RSSHub 每次将列表页 17–30 部作品的详情页和磁力全部抓完，实际摘要推送并不需要详情与磁力，单次耗时约 18 秒且容易触发 JavBus `HTTP_503`；
- Bot 先由 RSSHub 把原始 HTML 转成 RSS XML，再用 `cheerio` 匹配 RSSHub 模板繁体标签反解，链路冗余脆弱；
- `star` 路由硬写 `.slice(0, 1)`，同天发布多部新作会漏推。

经 `bwgdc01` 线上只读实测确认：无需代理与 Cookie、无 Cloudflare 拦阻，只要携带 `Accept-Language: zh-CN`，Bot 可直接访问 JavBus 列表页、详情页、磁力 AJAX 及图片资源（单次 70–186ms），且线上 `push_history.item_guid` 全部为纯番号（如 `JUR-927`、`JQJ-006`），可 100% 无缝兼容历史去重。

本方案目标：在 Bot 内直接按需抓取 JavBus，彻底移除 AV 模块对 `RSSHub` 和 `rss-parser` 的依赖，保持数据库结构兼容，等上线观察稳定后再由用户确认下线 `deploy-rsshub-1` 与 `deploy-rsshub-redis-1`。

## 2. 核心设计

### 2.1 配置与目标地址
- `src/config/index.ts`：新增可选 `javbusBaseUrl`（读取 `JAVBUS_BASE_URL`，默认 `https://www.javbus.com`，规范化去除末尾 `/`）。
- `src/services/av/avTargets.ts`：`buildAvTargetUrl` 使用 `config.javbusBaseUrl`；`isSupportedJavBusHost` 允许 `javbus.com`、`www.javbus.com` 及 `config.javbusBaseUrl` 对应主机名（仅 `http:` / `https:`）。
- `src/publishers/avTelegram.ts`：`Referer` 复用 `${config.javbusBaseUrl}/`。

### 2.2 直连抓取客户端（`src/services/av/javbusClient.ts`）
- 复用已安装的 `axios` + `cheerio`，不引入新依赖。
- 请求头固定携带桌面浏览器 `User-Agent`、`Accept-Language: zh-CN`、`Referer`，超时 15 秒，设置 `maxRedirects: 0`。
- 定义 `JavbusSourceError`（携带 `errorType`：`HTTP_503`、`HTTP_404`、`AgeVerify`、`HTTP_3xx`、`Timeout`、`NetworkError`、`ParseError`），用于将源站/解析异常与翻译、Telegram 发送、数据库异常明确隔离。
- 暴露 3 个接口：
  1. `fetchJavbusList(targetType, targetId)`：抓取列表页，解析 `targetName` 和首页作品列表 `{ code, title, releaseDate, link }`。
  2. `fetchJavbusDetail(movieUrl)`：抓取作品详情页，解析封面、元数据、样图与当次动态磁力 AJAX 参数（`gid`、`uc`、`img`，不缓存）。
  3. `fetchJavbusMagnets(movieUrl, ajaxParams)`：带 `Referer: movieUrl` 与 `X-Requested-With: XMLHttpRequest` 请求 `/ajax/uncledatoolsbyajax.php`，解析磁力列表。

### 2.3 原始 HTML 解析（`src/services/av/avContentParser.ts`）
- 删除闲置的 `aiPickBestMagnet`、`enhanceGenresWithAI` 及未使用的 OpenAI 导入。
- 提供纯函数：
  - `parseJavbusListPage(html, baseUrl, targetType)`：
    - 从 `<title>` 右侧剥离已知类型与站点后缀提取 `targetName`（不破坏含 ` - ` 的目标名，无法识别时抛 `ParseError`）。
    - 从 `.movie-box` 提取 `link`（绝对 URL）、第一个 `date`（`code`，按番号去重）、`img[title]`（`title`）、第二个 `date`（严格校验 `YYYY-MM-DD`，缺失记为 `null`）。
  - `parseJavbusDetailPage(html, movieUrl)`：
    - 封面优先 `a.bigImage[href]`，其次 `a.bigImage img[src]`（绝不回退全页首图），用 `new URL(raw, movieUrl)` 补全。
    - 元数据限定在影片信息区（`.info`），兼容半角/全角冒号；`genres` 仅取指向 `/genre/` 的链接，避免演员名混入类别。
    - 样图优先 `#sample-waterfall a.sample-box[href]` 原图，其次内部 `img[src]`，过滤无效 URL 并补全绝对路径。
    - 磁力 AJAX 参数严格提取 `gid`、`uc`（允许 `'0'`）、`img`：三者均不存在且无磁力区返回 `null`（无磁力正常推送）；仅提取到部分参数则抛 `ParseError`。
  - `parseJavbusMagnetsHtml(html)`：
    - 兼容裸 `<tr>` 片段（包入 `<table>` 后加载），以存在有效 `magnet:?` 链接作为数据行依据（不盲跳首行）；解析 `name`、`link`、`size`、`shareDate`、`isHd`、`hasSubtitle`。
  - `pickBestMagnet(magnets)`：
    - 显式 `hasSubtitle` 标签优先，其次名称关键词（排除“无字幕”等反例）；同级优先 4–10GB，再按大小降序，未知大小不淘汰唯一有效磁力。

### 2.4 追踪与去重逻辑（`src/services/av/avTracker.ts` & `avRepository.ts`）
- 移除 `rss-parser` 与 `http://localhost:1200` 调用（保留项目 `rss-parser` 依赖供其他模块使用）。
- **`star` / `series`（单部详情推送）**：
  - `avRepository.ts` 新增 `hasPushHistory(targetId)`。
  - 若 `forceResend === true` 或 `!hasPushHistory(target.id)`：仅取列表第 1 条。
  - 若已有历史：
    1. 从列表顶部顺次扫描，命中任意已存在 `push_history` 记录即停止扫描（不跨过历史边界；若仅首条存在且 `cover_sent === 0`，可仅对该条补发但不向后扩扫）；
    2. 利用当前页已推作品的最大有效 `releaseDate`，过滤明显早于该日期的候选（保留同日作品）；若首页与历史完全无交集，记录告警日志并保守仅取第 1 条，防止排序异常刷屏；
    3. 对筛出的连续候选按**旧到新**顺序最多发送 5 条，每条发送成功后立即写库，避免单次上限或中途报错导致中间作品永久漏推；
    4. 仅对实际待推作品抓取详情页与磁力 AJAX，核对详情番号非空时与列表番号一致。
  - 翻译前剥离标题开头与当前番号完全匹配的前缀及已知字幕前缀，避免展示重复番号。
- **`label` / `studio`（批量摘要推送）**：
  - 直接消费列表页数据，不再抓取详情页与磁力。
  - **先从完整有效列表中确定最大有效 `releaseDate`**，仅筛选该日期的作品，再执行 `push_history` 与 `push_batch_history` 去重（修复原先先过滤历史导致逐轮补推旧日期的问题）。
  - 保留 Top10 批量翻译和全批次记账；摘要展示在翻译后标题前拼回番号，便于识别。
- **健康状态与错误统计**：
  - 仅 `JavbusSourceError` 参与 `av_source_health` 统计；翻译、Telegram 发送、数据库异常不污染源站健康状态。
  - 目标级 `markAvSourceRecovered` 仅在 `down -> up` 时更新 `last_recovered_at`；全局 `javbus:global` 仅在 `healthNotify === true`、完整检查全部订阅、至少 1 个源站成功且源站失败数 `< 2` 时恢复。
  - `AvFetchSummary` 增加 `failedTargets`，`src/bot/interactive.ts` 的 `/fetchav` 与 `/avsub add` 如实展示失败数。

### 2.5 消息格式化与订阅解析
- `src/formatters/avFormatter.ts`：
  - 使用 `bestMagnet.hasSubtitle`（兼容无该字段时的名称判断）展示 `(含中字)`；无 `size` 时隐藏大小字段；无磁力时移除 `#磁力直达`；尾部目标标签使用 `escapeHtml`。
- `src/services/av/avSubscriptionService.ts`：
  - 移除 `rss-parser` 与 `localhost:1200`，直接调 `fetchJavbusList` 解析目标名称并校验列表非空。

## 3. 验收与下线节奏
- 代码范围严格限定在配置、AV 服务模块、格式化器、发布器与 Bot 交互提示，不新增数据库迁移、不修改 RSSHub 容器。
- 上线观察 1–2 天定时任务稳定运行后，再由用户确认手动停止并移除 `bwgdc01` 上的 `deploy-rsshub-1` 和 `deploy-rsshub-redis-1`。

## 4. 后续体验演进（遗留点）

本轮已完成去 RSSHub 直抓的技术底座改造；后续若需进一步提升选片体验与信噪比，可按需补齐以下 4 项产品能力：

1. **厂牌摘要过滤合集**：对 `label` / `studio` 批量摘要自动过滤 `BEST / 総集編 / 总集篇 / 8時間 / 4時間` 等精选合集，降低大厂牌发片噪音。
2. **跨订阅按番号去重**：当某部作品已通过 `star` / `series` 订阅发送过完整图文卡（如木下凛凛子同时为 Madonna 专属），在 `label` / `studio` 摘要中自动跳过或折叠，避免重复推送。
3. **厂牌摘要展示演员名**：摘要条目呈现 `番号 · 主演 · 中文短标题`，便于快速识别熟女厂牌新片演员（需评估仅对筛选出的 Top10 按需补抓演员字段的轻量代价）。
4. **生肉 → 中字两段追更**：关注女优新作首发若尚无中字磁力，记录待追更状态与原 `telegram_message_id`（可按需结合 Sukebei Nyaa 原生 RSS 补源），在后续 7 天内一旦出现中字磁力则直接编辑或回复原卡片补发。

