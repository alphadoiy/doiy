# Notes 编辑器架构重构与启动迁移（UI 不变）

**日期**：2026-04-08

## 本次目标

在不改变 Notes editor UI 和交互语义的前提下，降低调试复杂度并提升可扩展性，重点收敛：

1. 编辑事件编排边界（UI 与流程解耦）
2. 代码块选区逻辑重复
3. 内容编解码分散（main/renderer 多处实现）
4. 读路径隐式写库（legacy markdown 迁移）

## 主要改动

### 1) 抽离 editor 事件桥接层（保持行为不变）

新增：

- `src/renderer/src/components/notes/editor/useNotesEditorBridge.ts`

职责：

- 封装 `title/content` 编辑事件到统一桥接：
  - `updateDraft(...)`
  - `workflowRef.send('EDIT_*')`

调整：

- `src/renderer/src/components/notes/NotesEditor.tsx`
  - 由内联回调改为调用 bridge。
  - `SaveStatus` 逻辑保持不变。

### 2) 代码块选区解析去重

调整：

- `src/renderer/src/components/notes/editor/commands.ts`

改动点：

- 提取 `getCodeNodeFromCurrentSelection()` 作为单一选区解析函数。
- `getToolbarState()` 与 `setCodeBlockLanguage()` 复用该函数，避免重复 anchor/focus 分支逻辑。

### 3) 共享内容 codec 收敛

调整：

- `src/shared/editor/config.ts`

新增导出（跨进程复用）：

- `getEmptyNotesEditorStateJson`
- `isLexicalEditorStateJson`
- `markdownToLexicalJson`
- `lexicalJsonToMarkdown`
- `normalizeNoteContent`

落地到主进程：

- `src/main/services/notes/NoteService.ts`
  - 复用 `normalizeNoteContent`。
  - 读取接口改为**只读语义**（不再写库）。
  - 为兼容历史数据，读取时仅做内存内 normalize fallback（不持久化）。

- `src/main/services/thumbnail/ThumbnailService.ts`
  - 复用 `lexicalJsonToMarkdown`。
  - 删除服务内重复的 Lexical→Markdown helper 实现。

### 4) 启动时统一迁移（替代读时迁移写回）

调整：

- `src/main/services/database/DatabaseService.ts`

新增 migration：

- `migrateToV4()`：在启动期批量将 notes legacy content normalize 为 Lexical JSON。
- 迁移按事务执行，逐条容错（异常行跳过并告警），并设置 `user_version = 4`。

效果：

- 读路径不再触发 `UPDATE`，调试链路更清晰。

### 5) notes->knowledge 重复 action 收口

新增：

- `src/renderer/src/store/knowledgeDocumentActions.ts`

抽取公共逻辑：

- `createDocumentFromNoteAndRefresh(...)`

替换调用方：

- `src/renderer/src/store/useKnowledgeStore.ts`
- `src/renderer/src/store/useKnowledgeActionsStore.ts`

## 架构结果（本轮）

1. `NotesEditor` 继续作为 UI 层，不再内联流程细节。
2. 编辑器运行时命令逻辑更内聚（选区解析单点维护）。
3. 内容转换规则统一到 shared editor codec，main/thumbnail 复用。
4. 数据迁移从读时副作用迁到启动期显式过程。
5. notes->knowledge 文档创建链路去重，降低后续分叉风险。

## 回归检查建议

1. Notes 编辑：标题/正文改动后自动保存状态（未保存 -> 保存中 -> 已保存）保持。
2. 快速切换笔记时不丢稿，save-before-switch 行为保持。
3. ` ``` + 空格`、code block 语言菜单、Auto Detect、Copy 行为保持。
4. 从笔记“添加到知识库”链路正常。
5. 旧 markdown note 数据在升级后启动迁移一次，后续启动幂等。
6. Note 缩略图生成链路（Lexical JSON -> Markdown -> PNG）正常。
