# 文章目录（锚点列表）重构方案

## 1. 背景与现状诊断

结合当前截图、现有源码（`ArticleTableOfContents.vue`、`ArticleRichBody.vue`、`articleHeadings.ts`、`JournalDetailOverlay.vue`、`JournalDetailLayout.vue`）以及线上 26 篇富文本文章的真实标题结构统计，现有目录功能的问题集中在视觉缺陷、文章形态失配和容器几何冲突三个层面。

### 1.1 视觉与渲染缺陷（截图直接暴露）

1. **`-webkit-line-clamp: 2` + `padding-bottom` 导致第 3 行“露半截残字”**
   - `ArticleTableOfContents.vue` 对 `.article-toc__link` 同时设置了 `padding-bottom: 0.4rem` 与 `-webkit-line-clamp: 2; overflow: hidden;`。
   - `overflow: hidden` 裁剪的是 padding-box 而非 content-box，超出 2 行的第 3 行文本会继续绘制在底部 padding 区域内，导致长标题下方普遍露出一排被腰斩的残字。
2. **激活态左侧指示条被 `overflow-y: auto` 裁切**
   - `.article-toc__link--desktop::before` 定位在 `left: calc(-0.9rem - 1px)`，而父容器 `.article-toc__links` 设置了 `overflow-y: auto`（规范自动将 `overflow-x` 计算为 `auto`），导致左侧石榴红指示条完全不可见。
3. **粗重原生滚动条挤占空间且破坏阅读观感**
   - 窄栏内直接露出浏览器原生滚动条轨道，既突兀又进一步吃掉有效文字宽度。
4. **目录列过窄且缺少断词控制**
   - `ArticleRichBody.vue` 仅给目录分配 `11.5rem`（184px），减去左右内边距、原生滚动条和 2~3 级缩进后，实际文本区不足 120px（约 8~9 个汉字）。
   - 遇到 `1. new_chat_create：为什么不能在“创建会话”时埋点？` 这类带英文标识符的标题，序号 `1.` 孤立占满首行，长标识符占第二行，核心语义被截断消失。
5. **行内缩进与样式规则冲突**
   - 模板中的 `:style="{ paddingLeft: ... }"` 覆盖了 `.article-toc__link--nested` 的 `padding-left`，且固定按 `level - 1` 计算缩进，导致从 `H2` 起步的文章白白浪费左侧缩进空间。

### 1.2 线上 26 篇真实文章的异构特征

对线上全部 26 篇富文本文章的标题节点统计，文章结构明显分为 5 类：

| 类别 | 占比 / 典型样本 | 结构特征与当前痛点 |
| --- | --- | --- |
| 正文开头带重复 `H1` 的长文 | 7 篇（`#274`、`#273`、`#272`、`#271`、`#269`、`#268`、`#267`） | 页面顶部已渲染 `entry.title`，正文首节点又出现 40~46 字的同名 `H1`，白占目录第一项并把所有真正一级章节（`H2`）多压深一层 |
| 超多标题深度长文 | 4 篇（`#232` 34 条、`#195` 31 条、`#272`/`#173` 各 21 条） | 全部平铺远超一屏，阅读时目录不会自动跟随滚动，难以快速把握主干 |
| 技术长标题密集文章 | 15 篇以上含 30~52 字标题（`#267`/`#262` 最长 52 字） | 含大量长英文标识符、代码路径与符号（`new_chat_create`、`SetNamedSecurityInfoW`、`updateCurrentTabPosition`、`script/add-setup-name.mjs`），2 行截断后可读性极差 |
| 多级嵌套与起始层级不统一 | `#271` 含 `H1~H4`，多数为 `H2+H3`，少数仅 `H2` | 起始层级不统一，深层级缩进挤压过狠 |
| 极少或无标题文章 | `#187`/`#233` 0 条、`#102` 3 条、`#235` 4 条 | 仅 0~1 条标题时硬分两栏显得空洞 |

### 1.3 双阅读容器与交互缺陷

- **弹窗宽度过窄**：信息流弹窗 `.detail-overlay--rich` 与 `.detail-layout--rich` 锁死在 `960px`，减去左右 96px 内边距仅剩 864px，却按视口 `1180px` 断点硬切出侧栏，正文与目录互相挤压。
- **Sticky 几何错位**：弹窗滚动容器高度为 `min(880px, 100dvh - 48px)` 且右上角有 44px 固定关闭按钮，但目录 `max-height` 仍按 `100dvh` 计算，既容易底部溢出，又未按容器环境区分顶部避让。
- **滚动高亮失准**：文章末尾较短章节滚到底部时未到达顶部 32px 阈值，高亮停留在上一节；平滑跳转路过中间章节时高亮会短暂跳闪。
- **窄屏入口单薄**：移动端仅显示一个孤立圆形“目录”按钮，无法感知当前章节位置。

---

## 2. 成熟库调研与技术选型

在决定实现方式前，对现有依赖及社区主流方案进行了评估：

| 方案 | 维护与现状 | 适配性评估 | 结论 |
| --- | --- | --- | --- |
| `Element Plus <el-anchor>`（已安装 `2.14.6`） | 活跃维护 | 强依赖 `#id` 选择器查询（Journal 富文本标题使用 `data-anchorid`），内置 `throttleByRaf` 滚动循环；不支持目录容器自动跟随、不提供长文按章折叠与重复 H1 归一化，样式覆盖成本高 | 不采用 |
| `tocbot`（`v4.36.x`） | 持续维护 | 纯命令式 DOM 注入库，要求真实 `id` 属性并接管 DOM 与样式，与 Vue 3 声明式双端渲染（侧栏 + 抽屉）、Tiptap JSON AST 数据源及 Vue Router hash 同步冲突 | 不采用 |
| `@tiptap/extension-table-of-contents` | 官方维护 | 面向活跃 Tiptap `Editor` 实例；阅读端采用无状态 `generateHTML` 渲染，为目录挂载编辑器实例得不偿失 | 不采用 |
| 基于现有 Vue 3 + `@vueuse/core` 自研重构 | 零新增依赖 | 数据源直接来自 `JournalRichDocument` AST，原生支持 `data-anchorid`、相对层级树、按章折叠、CSS Container Queries 与 Journal 暖纸白/石榴红视觉体系，核心逻辑清晰且可控 | **采用** |

---

## 3. 重构方案设计

### 3.1 标题预处理与树形归一化（`articleHeadings.ts`）

将当前扁平提取升级为“清洗 + 相对深度归一化 + 分组树”，统一应对不同写法和长度的文章。

1. **正文首行重复 `H1` 过滤**
   - `extractArticleHeadings(document, articleTitle)` 接收文章标题 `entry.title`。
   - 若提取出的第一个标题满足 `level === 1`，且与 `articleTitle` 在去除空白及首尾标点后完全一致（或存在明显包含重合），且文档中不存在其他 `H1`，则从目录中移除该重复 `H1`。
   - 若文章将多个 `H1` 作为一级大章使用，则全部保留。
2. **相对层级归一化**
   - 计算剩余标题中的最小层级 `minLevel`（例如仅含 `H2`/`H3` 时 `minLevel = 2`）。
   - 每个标题计算相对深度 `depth = Math.min(heading.level - minLevel, 2)`，将视觉层级收敛在 3 层以内（`0` 主章、`1` 子节、`2` 细目），避免 `H4` 及更深标题被无限右推。
3. **显示阈值与分组树结构**
   - 标题总数 `< 2`（0 条或仅 1 条）时不展示目录，正文保持居中舒适行宽。
   - 按 `depth === 0` 将标题组织为章节分组（`ArticleTocSection`），其后的 `depth >= 1` 节点作为该章的 `children`（若首节本身就是深层级，则按独立顶级项归组，不丢任何锚点）。
   - 同时保留每个节点对应的所属主章 ID（`sectionId`），用于激活联动与折叠控制。

### 3.2 应对超长目录：自动按章聚焦（Progressive Disclosure）

针对 15~34 个标题的长文，不再把全部子节一股脑铺开制造超长滚动条，而是根据文章体量自适应展示策略：

- **常规文章（`< 15` 个标题，或无子节层级）**：默认全部展开，一眼扫清全文结构。
- **长文（`>= 15` 个标题，且存在主章 + 子节结构）**：
  - 所有 `depth === 0` 的主章标题**始终可见**；
  - 默认只展开**当前阅读位置所在主章**的子节，随着阅读滚动自动切换展开当前章；
  - 每个带子节的主章左侧提供轻巧的折叠/展开触发器，允许手动查看其他章节的子节；
  - 目录顶部右侧提供一键「展开全部 / 仅看当前」小按钮，兼顾纵览与聚焦。

这一设计直接把 30+ 标题长文的常态可见行数压缩到 10~15 行左右，绝大多数情况下**一屏即可完整容纳，无需频繁在目录里二次滚动**。

### 3.3 视觉与排版重构：彻底取消截断，回归编辑风边注

严格沿用 Journal 现有设计语言（暖纸白 `--surface-card`、墨黑 `--text-primary`、暖灰 `--text-muted`、石榴红 `--accent` / `--accent-strong` / `--accent-soft`，同时完整适配暗色主题）。

1. **彻底移除 `-webkit-line-clamp` 截断**
   - 所有目录项默认**完整展示标题文字**，不再暴力截断为 2 行，彻底根除“露半截残字”和“看不懂后半句”的问题。
   - 文本采用 `overflow-wrap: anywhere`（优先按词换行，仅对超长无空格英文标识符或路径如 `SetNamedSecurityInfoW`、`script/add-setup-name.mjs` 自动断行），杜绝编号单独占一行或撑破布局。
2. **清晰的层级排版与字阶**
   - 主章（`depth === 0`）：`0.8125rem`（13px），`line-height: 1.45`，`font-weight: 500`，常态颜色介于主文与次级灰之间（`color-mix(in srgb, var(--text-primary) 78%, var(--text-muted))`），章节间留足呼吸间距。
   - 子节（`depth === 1`）：`0.75rem`（12px），`line-height: 1.42`，`font-weight: 400`，`color: var(--text-muted)`，适度左缩进（`0.85rem`）。
   - 细目（`depth === 2`）：`0.72rem`，左缩进 `1.45rem`，颜色略浅。
3. **重做左侧轨道与激活游标（修复裁切问题）**
   - 左侧 1px 细轨道与 2px 石榴红激活竖条全部绘制在滚动容器内侧安全区，不再使用负 `left` 溢出定位。
   - 激活项：石榴红文字 `--accent-strong` + `font-weight: 600` + 左侧 2px 圆角石榴红指示条 + 极轻柔的底色高亮（`color-mix(in srgb, var(--accent-soft) 55%, transparent)`，`border-radius: 6px`）。
   - 当激活项为子节时，其所属主章标题保持深色高亮（`--text-primary`），明确当前所处大章。
4. **隐藏原生滚动条 + 柔和边界渐隐**
   - 桌面目录列表隐藏原生滚动条（`scrollbar-width: none` 及 `::-webkit-scrollbar { display: none }`），仍保留完整滚轮/触控板滚动能力。
   - 当目录内容确实超出可视高度时，在上下边缘通过轻量渐隐遮罩提示可继续滚动，彻底消除右侧灰色大滚动条。
5. **精简目录顶栏**
   - 左侧为简洁的 `目录` 标题与章节进度（如 `3 / 16`），右侧在长文时放置「全部展开 / 收起」文字按钮；下方配一条 1px 极细阅读进度底线（使用 `--accent` 随当前阅读位置推进），克制而有精致感。

### 3.4 双容器宽度释放与 Container Query 自适应

不再用视口宽度 `@media (min-width: 1180px)` 一刀切，而是让正文与目录根据实际容器宽度协同工作。

1. **放宽富文本详情容器宽度**
   - 弹窗详情（`JournalDetailOverlay.vue`、`JournalDetailLayout.vue`）：`.detail-overlay--rich` 与 `.detail-layout--rich` 宽度从 `min(960px, calc(100vw - 48px))` 放宽至 `min(1140px, calc(100vw - 48px))`。
   - 独立永久详情页（`PublicEntryDetailView.vue`）：`.feed--detail` 宽度从 `1100px` 调整为 `1160px`，两处阅读体验一致。
   - 当文章没有目录（`< 2` 个标题）时，正文列自身限制 `max-width: 740px; margin-inline: auto;`，保证单栏阅读同样维持黄金行宽，不会因容器放宽而拉得过长。
2. **目录列宽升级（184px → 248px）**
   - 由 `ArticleRichBody.vue` 通过 `ResizeObserver` 监听正文容器实际宽度（不直接给正文外层挂 `container-type: inline-size`，避免 `layout` containment 劫持窄屏底部胶囊的 `position: fixed`）。
   - 容器宽度 `>= 900px` 时启用双栏：`grid-template-columns: minmax(0, 1fr) 15.5rem;`（248px），列间距 `clamp(1.75rem, 3vw, 2.75rem)`。
   - 实测空间分配（1140px 弹窗内）：内容净宽约 `1044px` = 正文 `~752px`（38~42 汉字黄金行宽）+ 间距 `44px` + 目录 `248px`（去掉滚动条和冗余缩进后，文本净宽从 ~120px 提升至 **~215px**，每行可稳定容纳 16~18 个汉字，绝大多数标题 1~2 行即可完整读清）。
3. **容器感知的 Sticky 定位与高度约束**
   - 通过 CSS 自定义属性区分两种宿主容器：
     - **弹窗 Overlay**：`--article-toc-top: 4rem;`（避开右上角 44px 固定关闭按钮），`--article-toc-max-height: calc(min(880px, 100dvh - 48px) - 7rem);`。
     - **独立详情页**：`--article-toc-top: 2rem;`，`--article-toc-max-height: calc(100dvh - 5rem);`。

### 3.5 滚动高亮准确性与目录自动跟随

1. **触底章节精准激活**
   - `updateActiveId` 检测滚动容器接近底部（`scrollTop + clientHeight >= scrollHeight - 24`）时，直接激活最后一个标题，解决文末简短“总结”节始终无法高亮的问题。
2. **点击跳转期间防跳闪**
   - 点击目录锚点触发平滑滚动时，短暂冻结滚动监听对 `activeId` 的覆盖，在 `scrollend` 事件触发后解除（不使用 `requestAnimationFrame`），避免跨越中间章节时高亮连续抖动。
3. **目录列表自动跟随激活项**
   - 当 `activeId` 变化后，检查对应目录项是否在 `.article-toc__links` 可视区安全带内；若超出上下边界，仅对目录列表自身调用 `scrollTo` 将激活项柔和带回可视区中上位置，不干扰正文滚动位置。

### 3.6 移动端 / 窄屏体验升级

当容器宽度 `< 900px` 时切换为窄屏模式：

- **右下角悬浮入口改为“当前章节胶囊（Pill）”**：
  - 包含微型目录图标 + 当前激活章节的单行精简标题（`max-width: min(56vw, 14rem)`，单行截断）+ 序号进度（如 `3/16`），点击呼出底部抽屉。
  - 比现有裸露圆形“目录”按钮更有阅读语境，且高度更低、不遮挡正文视线。
- **底部抽屉优化**：
  - 复用同一套树形目录组件与激活高亮样式，支持完整换行、不截断文字；
  - 抽屉打开后自动滚动到当前激活章节，方便读者立刻确认上下文并跳转。

---

## 4. 涉及改动文件范围

| 文件 | 改动职责 |
| --- | --- |
| `apps/journal-web/src/utils/articleHeadings.ts` | 新增首行重复 `H1` 过滤、相对层级归一化、章节分组树结构生成 |
| `apps/journal-web/src/components/article/ArticleRichBody.vue` | 接收 `title` prop、改用 CSS Container Query 布局、完善触底高亮与点击跳转锁定、接入目录宽度与 Sticky 变量 |
| `apps/journal-web/src/components/article/ArticleTableOfContents.vue` | 全面重构桌面边注与窄屏胶囊/抽屉：完整展示无截断、按章折叠与一键展开、内侧激活游标、隐藏滚动条+渐隐边缘、目录自动跟随 |
| `apps/journal-web/src/components/journal/JournalDetailContent.vue` | 透传 `entry.title` 给 `ArticleRichBody`，注入弹窗内目录 Sticky 几何变量 |
| `apps/journal-web/src/components/article/ArticleCardContent.vue` | 透传 `entry.title` 给 `ArticleRichBody` |
| `apps/journal-web/src/components/journal/JournalDetailOverlay.vue` | 将 `.detail-overlay--rich` 放宽至 `1140px` |
| `apps/journal-web/src/components/journal/JournalDetailLayout.vue` | 将 `.detail-layout--rich` 放宽至 `1140px` |
| `apps/journal-web/src/components/journal/public-detail/PublicEntryDetailView.vue` | 将 `.feed--detail` 微调至 `1160px` |

---

## 5. 关键设计取舍说明

1. **为什么选择“完整展示 + 按章折叠”而不是“继续截断 + Hover Tooltip”？**
   - 线上文章有大量 30~52 字的技术标题，核心差异词往往在后半句（如 `1. new_chat_create：为什么不能在“创建会话”时埋点？`）；如果继续截断，用户扫视目录时必须逐条悬停才能知道讲什么，而且触屏/移动端没有 Hover。放宽目录列宽至 248px 并配合长文按章折叠后，完整展示不仅不臃肿，信息密度和扫读效率反而最高。
2. **为什么不直接修改数据库里历史文章的正文 `H1`？**
   - 重复 `H1` 仅影响目录提取与层级归类，在前端 `extractArticleHeadings` 按规则过滤即可对历史 7 篇与未来所有文章即时生效，零数据风险，也避免侵入正文内容。
3. **长文折叠阈值定在 15 条的依据**
   - 线上 26 篇文章中，中短篇集中在 3~14 条（一屏可直接看全，无需折叠），长文集中在 15~34 条（超出单屏高度）。以 15 条为界既能让常规文章零操作全览，又能让 20~34 条的大长文保持清爽。
