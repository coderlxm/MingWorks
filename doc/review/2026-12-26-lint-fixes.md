# ESLint 错误修复清单（2026-12-26）

## 1. 总览

- **日期**：2026-12-26
- **修复范围**：21 个错误 / 17 个文件（`git diff --stat`：55 insertions, 27 deletions）
- **验证结果**：`pnpm run lint`（`eslint .`）退出码 `0`，**0 errors / 0 warnings**（无输出）
- **约束遵守情况**：
  - 未修改 `src/reminders/recurring.ts`
  - 未添加任何 `eslint-disable` 注释
  - 未引入兜底、重试或静默吞错逻辑
  - 无额外未跟踪文件，仅改动清单内的 17 个文件

## 2. 修复清单

### 核心与共享策略（3 个错误 / 3 个文件）

| 文件（行号） | ESLint 规则 | 问题与根因 | 修复方式 | 修复原因与影响 |
| --- | --- | --- | --- | --- |
| `src/index.ts:90`（原报于 `116:0`） | Parsing error: `'}' expected` | 注释掉已停用的 `fitness` 分支时，把 `v2ex` 的 `else if` 闭合大括号一并注释为 `// } else if (`，导致 `english` 工作日检查与 `runMode(...)` 被错误嵌套进 `v2ex` 分支，且 `main()` 在文件末尾未闭合 | 在第 90 行恢复 `}` 闭合 `v2ex` 分支，并将第 92 行改为 `// else if (` | 修复语法错误并恢复原本的控制流，`english` 工作日过滤与 `runMode(...)` 重新对所有分支生效 |
| `src/resident.ts:59` | `preserve-caught-error` | `catch (error)` 中直接 `throw new Error(\`Invalid ${method} JSON\`)`，未保留原始捕获异常 | 改为 `throw new Error(\`Invalid ${method} JSON\`, { cause: error });` | 错误类型与文案不变，将原始 `FetchError` 保留在 `error.cause` |
| `src/shared/journalContentPolicy.ts:36` | `no-control-regex` | 正则 `/[\u0000-\u0020\u007f\\]/` 触发控制字符正则规则（匹配 ASCII `0x00`–`0x20`、DEL `0x7f` 与反斜杠 `0x5c`） | 改为遍历 UTF-16 `charCodeAt` 判断 `code <= 0x20 \|\| code === 0x7f \|\| code === 0x5c`（附单行注释） | 语义与非 `u` 标志正则对所有 UTF-16 码元（含代理对）的匹配完全一致，无行为变化 |

### Apps 与 journal-server（6 个错误 / 4 个文件）

| 文件（行号） | ESLint 规则 | 问题与根因 | 修复方式 | 修复原因与影响 |
| --- | --- | --- | --- | --- |
| `apps/journal-web/src/api/client.ts:58` | `preserve-caught-error` | `catch (reason)` 中 `signal.aborted` 为真时抛出 `new Error('网络请求长时间没有响应。')`，未传递 `cause` | 传入 `{ cause: reason }` | 错误文案与控制流不变，保留底层 abort 原因于 `.cause` |
| `apps/startgg-dashboard/src/webPush.ts:44` | `preserve-caught-error` | `catch (error)` 中遇到 `ApiError` 且 `status === 404` 时抛出新 `Error`，未传递 `cause` | 传入 `{ cause: error }` | 错误文案与控制流不变，保留原始 `ApiError` 于 `.cause` |
| `src/journal-server/contributions/contributionUploadService.ts:3` | `@typescript-eslint/no-unused-vars` | 从 `@tus/server` 导入的类型 `Upload` 未被使用 | 移除 `, type Upload` | 零运行时与类型 API 影响 |
| `src/journal-server/telegram/telegramFiles.ts:44, 72, 88` | `preserve-caught-error`（3 处） | 下载请求（44）、流写入（72）、`getFile`（88）三个 `catch (error)` 抛出新 `Error` 时均未附带 `cause` | 为三处 `new Error(...)` 统一传入 `{ cause: error }` | 保留完整错误链，文案与控制流不变；第 44、88 行的 `cause` 脱敏注意事项见第 3 节 |

### Reminders / Fetchers / 测试脚本（7 个错误 / 7 个文件）

| 文件（行号） | ESLint 规则 | 问题与根因 | 修复方式 | 修复原因与影响 |
| --- | --- | --- | --- | --- |
| `src/reminders/dashboardApi.ts:92` | `@typescript-eslint/no-unused-vars` | `eslint.config.mjs` 使用 `tseslint.configs.recommended`，未开启 `ignoreRestSiblings` 或 `_` 前缀忽略，`const { rruleText: _rruleText, ...preview } = ...` 中的 `_rruleText` 报错 | 显式解构并返回 4 个字段：`summary`、`nextTriggerAt`、`timezone`、`preview` | 返回载荷与原行为完全一致（仍排除 `rruleText`），且避免未来误透出内部字段 |
| `src/reminders/formatter.ts:3` | `@typescript-eslint/no-unused-vars` | 从 `./recurring.js` 导入的 `describeRecurrence` 已无引用（`formatRecurringCreated` 直接接收调用方传入的 `description: string`） | 删除该未使用导入行 | 无影响 |
| `src/reminders/parser.ts:62`（闭合处 107） | `@typescript-eslint/no-unused-vars` | `parseRecurringCommand(args: string, _now: Date)` 未读取 `_now`，且 `_` 前缀参数不被 ESLint 忽略；唯一调用方 `src/bot/interactive.ts:1141` 仍传入 `(args, now)` | 改为 `export const parseRecurringCommand: (args: string, now: Date) => ParsedRecurringReminder \| ParseError \| null = (args) => { ... };` | 不跨文件改动调用方且零运行时行为变化；后续清理建议见第 3 节 |
| `src/fetchers/github.ts:27` | `@typescript-eslint/no-explicit-any` | `axios.get(API_URL, ...)` 未标注响应泛型，`.map((item: any) => ...)` 使用了 `any` | 新增最小接口 `GithubSearchRepoItem` 与 `GithubSearchResponse`，调用 `axios.get<GithubSearchResponse>(...)` 并移除 `: any` | 零类型断言、零运行时变化，补齐静态类型 |
| `src/fetchers/v2ex.ts:18` | `@typescript-eslint/no-explicit-any` | `axios.get(API_URL)` 未标注响应泛型，`.map((item: any) => ...)` 使用了 `any` | 新增最小接口 `V2exHotTopicItem`，调用 `axios.get<V2exHotTopicItem[]>(API_URL)` 并移除 `: any` | 保留原有 `Array.isArray` 检查与默认值逻辑，零断言、零运行时变化 |
| `src/test_v2ex.ts:30` | `@typescript-eslint/no-explicit-any` | `catch (error: any)` 直接访问 `.response` 与 `.message` | 改为 `catch (error: unknown)`，通过 `axios.isAxiosError(error) && error.response`、`error instanceof Error`、`String(error)` 收窄 | Axios 错误与普通 `Error` 输出不变，非 `Error` 异常可安全输出 |
| `test_rss.ts:14` | `@typescript-eslint/no-unused-vars` | `catch (e)` 丢弃 `e`，仅执行 `console.log(f, 'FAILED')` | 改为 `catch (e) { console.error(f, 'FAILED', e); }` | 独立探测脚本现会将失败详情输出至 stderr 而非丢弃 |

### Services（5 个错误 / 3 个文件）

| 文件（行号） | ESLint 规则 | 问题与根因 | 修复方式 | 修复原因与影响 |
| --- | --- | --- | --- | --- |
| `src/services/av/avTracker.ts:59` | `no-useless-escape` | 无 `v` 标志的正则字符类 `/^[\s:：\[【（(]/` 中，`[` 无需转义 | 将 `\[` 改为 `[` | 匹配字符集完全相同，零行为变化 |
| `src/services/dmit/bot.ts:89, 95` | `no-irregular-whitespace`（2 处） | 模板字符串第 89 行第 31 列与第 95 行第 33 列含字面量全角空格 `U+3000`（`　`），用作 Telegram HTML 消息中的中文分隔符 | 将两处字面量 `U+3000` 替换为 `\u3000` Unicode 转义 | 渲染后的消息字节级一致，源码消除不规则空白字符 |
| `src/services/startgg/startggPresetSync.ts:268, 269` | `no-useless-assignment`（2 处） | `userId` 与 `gamerTag` 初始化为 `null`，但后续 `if / else if / else` 所有未抛错分支均会在读取前覆写二者（`else` 无条件抛错） | 移除冗余 `= null` 初始化，与上方 `playerId: number;`、`playerName: string;` 保持一致 | 类型收窄与确定赋值检查均通过，零行为变化 |

## 3. 重点核查与后续留意

- **`src/index.ts` 分支作用域修复**：注释掉 `fitness` 分支时误注释 `}`（原第 92 行 `// } else if (`），不仅触发 `'}' expected` 语法错误，还导致第 97–103 行的 `english` 工作日抑制检查和第 104–106 行的 `if (selectedMode) await runMode(...)` 错误落入 `v2ex` 的 `else if` 分支（第 88 行）。恢复第 90 行 `}` 后，`v2ex` 分支正确闭合，上述逻辑回到非测试 `else` 块（第 59–107 行），`main()` 于第 110 行正常闭合，语法与运行时控制流均已恢复正确。
- **`src/journal-server/telegram/telegramFiles.ts` 的 `cause` 与 Bot Token 脱敏提示**：
  - 调用链为 `TelegramFileDownloader.download`（`telegramFiles.ts:44, 88`）→ `JournalIngestService.ingest`（`src/journal-server/telegram/ingest.ts:62, 89`）→ `POST /api/internal/telegram-entries`（`src/journal-server/routes/internal.ts:97`）→ Fastify `setErrorHandler`（`src/journal-server/server.ts:202-215`）。
  - 当前 HTTP 响应安全（`server.ts:214` 仅返回顶层 `requestError.message`）；Pino 默认序列化器（`Fastify({ logger: true })`，`pino-std-serializers@7.1.0` 的 `lib/err.js:21-22, 32-34` 与 `lib/err-proto.js:27-35`）会跳过 `key === 'cause'` 并仅保留 `cause.message` / `cause.stack`（`axios.cjs` 标准错误消息不含 `url`），因此当前未泄露 `config.url` 中的 Bot Token。
  - **残留风险**：第 44、88 行的 `error.cause` 仍持有完整的 `AxiosError` 对象，其 `config.url` 包含 `this.token`（`https://api.telegram.org/.../bot<token>/...`）；第 72 行属于流/存储 I/O，不涉及 axios。未来若改用 `console.error(err)`、`util.inspect(err)` 或自定义日志序列化器打印完整 `cause`，或底层 Node/代理错误消息直接包含 URL，需注意脱敏（可参考 `src/journal-server/routes/internal.ts:50-56` 的 `sanitizeTelegramError`）。
- **`src/reminders/parser.ts` 的 `export const` 包装**：当前为避免跨文件修改唯一调用方 `src/bot/interactive.ts:1141`，以 `export const` 显式类型保留外部 `(args: string, now: Date) => ParsedRecurringReminder | ParseError | null` 签名（函数 `.length` 由 `2` 变为 `1`，且失去函数声明提升，但在模块求值完成前无调用，实际无影响）。后续若一并清理 `src/bot/interactive.ts:1141`，可在两处同时移除 `now` 参数并恢复为 `export function parseRecurringCommand(args: string)`。
- **`test_rss.ts` 输出变更**：该独立探测脚本由 `console.log(f, 'FAILED')` 改为 `console.error(f, 'FAILED', e)`，不再丢弃报错细节。
- **ESLint 覆盖范围提示**：`eslint.config.mjs:8-29` 与 `package.json:12` 中 `eslint .` 仅匹配 `**/*.ts` 与 `**/*.mjs`（使用 `globals.nodeBuiltin`，不含浏览器全局），已覆盖 `apps/` 下的 **131 个 `.ts` 文件**，但**未覆盖** `apps/` 中的 **220 个 `.vue` 文件**及 `.js` 文件；`package.json` 中亦无独立的 `apps/` lint 脚本。
