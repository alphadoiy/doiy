# AI Edit 流式 suggestion review 迭代记录（2026-04-25）

## 背景

原始 AI Edit review 流程基于 `diff-match-patch` 对 `originalMarkdown` / `finalMarkdown` 做字符串 diff，只能在 `ai-edit.completed` 后进入 review。这样有两个问题：

1. review 依赖 markdown 字符 offset，和 ProseMirror 文档坐标不是同一套基准，渲染/回滚精度有限；
2. 用户只能在流式结束后统一 accept / reject，无法在 AI 逐步生成 draft 时查看当前 suggestion 结果。

## 本次改动

### 1. 从 markdown diff 切换到 ProseMirror suggestion diff

- 移除 `diff-match-patch`
- 引入 `prosemirror-changeset` + `prosemirror-transform`
- 基于 `originalDocJson` 与 `modifiedDocJson` 生成 `AiSuggestion[]`
- 每条 suggestion 显式记录：
  - `kind: insert | delete | replace`
  - `from / to`
  - `originalFrom / originalTo`
  - `insertedText / deletedText`

这让 review 逻辑直接基于编辑器文档坐标运行，避免 markdown 偏移映射成为权威状态。

### 2. 主进程新增流式 draft 事件

`DocEditContext` 新增 `emitReviewDraft(draftMarkdown)`，在以下工具成功写入后立即推送当前 draft：

- `doc_edit`
- `doc_insert`
- `doc_append`
- `doc_rewrite`

主进程通过 `AiEditService` 向 Renderer 发送 `ai-edit.review.draft` 事件。

### 3. Renderer 改为 live preview + suggestion review

`useAiEditStore` 在 `startAiEdit` 时保留：

- `originalDocJson`
- `originalMarkdown`

当收到 `ai-edit.review.draft`：

- 将 `draftMarkdown` 转为 `modifiedDocJson`
- `NotesEditorShell` 用 `modifiedDocJson` 替换当前编辑器内容
- 再基于 `originalDocJson` / `modifiedDocJson` 生成 live `AiSuggestion[]`
- `aiDiffPlugin` 负责渲染：
  - 绿色 inline insert
  - 红色 deletion widget
  - 单条 accept / reject action widget

当收到 `ai-edit.completed`：

- 若最终结果与原文一致，则直接结束并按无变更处理
- 否则进入正式 `reviewing` 状态，沿用同一套 suggestion review UI

### 4. 交互能力

- 支持顶部 `accept all` / `reject all`
- 支持 suggestion 级别的单条 `accept` / `reject`
- 流式阶段也可操作 accept / reject；当前策略是一旦用户点顶部 accept / reject all，会先取消正在运行的 stream，再进入最终提交或回滚

## 状态收敛

当前 renderer 侧核心状态：

- `status: idle | running | reviewing | error`
- `resolution: none | accepted | rejected`
- `originalDocJson`
- `modifiedDocJson`
- `suggestions`

其中：

- `status` 代表 AI 编辑会话所处阶段
- `resolution` 是一次性收尾信号，用于驱动 accept/reject 后的保存或回滚，不是持久阶段

## 文档/依赖同步

- `docs/architecture/doiy-target-architecture.md`：将 “Diff 与 Review” 更新为 “AI Suggestion Review”
- `docs/references/ipc-contract.md`：补充 `ai-edit.review.draft` / `ai-edit.plan.created` / `ai-edit.plan.step_update`
- `package.json` / `pnpm-lock.yaml`：移除 `diff-match-patch`，加入 `prosemirror-changeset` 与 `prosemirror-transform`

## 后续可选优化

1. `suggestions` 目前仍同时存在 store 与 ProseMirror plugin payload，可进一步收敛为单一事实源；
2. 对超大文档与高频 draft，可继续优化 suggestion 生成路径，例如节流或增量 diff；
3. 如果后续需要“流式阶段的单条 accept/reject 永不被新 draft 覆盖”，需要引入已处理 suggestion 的冻结/合并策略。
