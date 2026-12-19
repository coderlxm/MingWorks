# MingWorks

单用户 Telegram Bot 与个人应用。Telegram 优先编辑或复用现有消息。修主路径，默认不加重试、降级或静默吞错。通用能力优先复用成熟库，运行时依赖须进入部署镜像。

- 只按用户明确指定读取 `doc/` 历史文档或 Git 提交记录。浏览器操作、测试、检查、构建和启动仅按当前明确要求执行，不主动安排临时服务或数据。
- “改一版看看”只改代码。新一轮迭代不沿用上轮部署或外部操作授权。
- Vue 显式命名用 `<script setup lang="ts" name="组件名">`，依赖 `vite-plugin-vue-setup-extend`。慎用 watch，RAF 及其别名，如必要场景使用说明缘由及影响。
- 修改 `src/reminders/recurring.ts` 中 `rrule` 的导入或加载方式前，先说明依据和风险并取得明确确认。
- 提交用英文 Conventional Commits。发布走 main → GitHub Actions，观察工作流，失败按日志修复并重新推送。Journal 在 `rndc02:/opt/journal`，bot 和 Lu Dashboard 在 `bwgdc01`。
- 网站和看板不用绿色主题。方案和文档按内容存入 `doc/{design,requirements,research,review,operations,postmortems}/`，回复链接和摘要。
- 默认自动提交。明确上线或仅改 `doc/`、Markdown 时直接推送，局部迭代或上线意图不明时先确认推送。禁止手工发布或重启服务。删除数据等难撤回操作先确认。
