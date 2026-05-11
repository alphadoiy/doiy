# AI Edit：按风险触发 Plan Mode 与格式保护（2026-05-10）

## 背景

当前 AI 编辑链路把 Plan Mode 作为硬性前置，导致简单任务（如局部润色、追加一句总结）也必须先走 `doc_plan`，流程冗长。

同时，AI 编辑在“整篇替换/全文翻译/审阅 diff”链路中暴露了两个格式可靠性问题：

- 选区内容通过 `doc.textBetween()` 传给 AI，会丢失标题、列表、代码块等 Markdown 结构。
- Markdown roundtrip 对 task list 和 image alt 的序列化不完整，可能影响 AI 输入、审阅展示和最终保存。

## 本次调整

### Plan Mode 动态触发

1. 将系统提示从“固定 Plan → Edit → Verify”改为“由模型按任务复杂度决定是否进入 Plan Mode”。
2. 保留 `doc_read` 作为所有编辑前置。
3. 将大多数编辑工具的 plan 门禁改为“仅在 plan 激活时约束步骤匹配”：
   - 无 plan：可直接执行局部编辑。
   - 有 plan：继续强约束 `doc_plan_update` 步骤与操作匹配。
4. `doc_rewrite` 继续强制依赖 plan（高风险操作），必须先 `doc_plan` 且包含 rewrite step。
5. 最终验证在无 plan 情况下不再直接失败，改为告警并执行通用安全校验。

### Markdown 与格式保护

1. 新增共享 Markdown 序列化入口：
   - `pmNodeToMarkdown`
   - `pmSliceToMarkdown`
   - `getPmBlockStructure`
   - `hasSamePmBlockStructure`
2. 选区传参改为结构化 Markdown，不再直接使用裸文本 `textBetween()`。
3. 对全文 rewrite/replace 的非结构化任务增加 ProseMirror block structure 校验：
   - 比较 block tree 的 `depth`、`type`、`attrs`
   - 不按 heading 比例等硬编码规则判断
   - `restructure` / `custom` 保留结构变化空间
4. Markdown serializer 直接根据 `list_item.attrs.task/checked` 输出 task list，避免 `[x]` 被作为普通文本转义。
5. image parser 从 MarkdownIt image token 的 `content` 读取 alt，保证 `![alt](...)` roundtrip。

### Diff 审阅链路

1. `ChangeSet` 继续作为细粒度 diff 优先路径。
2. block-aligned LCS 只作为可解释、确定性的降级路径，用于 ChangeSet 无法表达的结构性替换。
3. 删除内容预览改为使用 ProseMirror `DOMSerializer.fromSchema(notesSchema)` 渲染 `deletedSlice`，不再手写 heading/list/code 等节点分支。
4. `AiEditBar` 只负责输入与运行态；审阅态恢复到独立 `AiDiffReviewBar`。
5. AI diff decoration 样式迁移到 notes editor 局部 `ai-edit.css`，避免继续膨胀全局 `styles.css`。

## 影响范围

- `src/main/services/aiEdit/AiEditService.ts`
  - Plan/Edit/Tool Guide 提示词从“强制计划”改为“按风险选择计划”
  - user message 中移除“必须先 doc_plan”的硬性提示
- `src/main/services/agent/tools/docEditTools.ts`
  - 编辑工具门禁从 `requireReadAndPlan` 调整为 `requireRead`
  - plan 相关约束变为“仅在 plan 激活时生效”
  - `doc_rewrite` 仍强制 plan
  - `verifyWorkingDocument` 无 plan 时由 error 改 warning
- `src/shared/editor/config.ts`
  - 增加共享 ProseMirror → Markdown / block structure 工具
  - 修复 task list 与 image alt roundtrip
- `src/renderer/src/components/notes/editor/AiEditBar.tsx`
  - 选区传给 AI 时保留 Markdown 结构
  - 输入/运行态与审阅态解耦
- `src/renderer/src/components/notes/editor/AiDiffReviewBar.tsx`
  - 恢复为独立审阅栏
  - 审阅文案统一中文，快捷键信息放入按钮 title
- `src/renderer/src/components/notes/editor/aiSuggestions.ts`
  - 复用共享 Markdown serializer
  - `ChangeSet` 优先，block LCS 作为确定性降级
- `src/renderer/src/components/notes/editor/plugins/aiDiffPlugin.ts`
  - 删除预览复用 schema serializer
- `src/renderer/src/components/notes/editor/ai-edit.css`
  - 收敛 AI diff decoration 样式
- `src/renderer/src/store/useAiEditStore.ts`
  - 应用最终 AI Markdown 前进行 block structure 安全校验

## 预期收益

- 简单编辑路径更短，交互更流畅。
- 复杂/高风险编辑仍保持计划化与可审计性。
- 兼顾效率与安全，不牺牲 rewrite 等危险操作的防护。
- AI 输入、diff 审阅和最终保存共用同一套 Markdown/schema 语义，减少格式漂移。
- 全文翻译等格式保持型 rewrite 可以阻止异常 block structure 变化。

## 验证

- `pnpm -s typecheck`
- `pnpm exec tsx scripts/notes-markdown-roundtrip.ts`
- `git diff --check`

## 后续关注

- 为 `createAiSuggestionsFromDocs` 增加单元测试，覆盖细粒度文本改动、block 插入删除、全文替换和 reject 单条 suggestion。
- 为 block structure 校验补充 fixture，明确哪些 intent/scope 允许结构变化。
