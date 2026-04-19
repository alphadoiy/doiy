# Notes ProseMirror 深度优化

日期：2026-04-19

## 本次目标

针对迁移后残留问题完成一次性优化：

1. 编辑器实例生命周期去受控化（避免内容变更重建 EditorView）
2. 旧 Lexical/非法 JSON 内容显式报错，不再静默回退空文档
3. 批注状态同步与代码高亮收敛到 ProseMirror 插件更新链路
4. NoteViewer 引用定位改为基于 markdown 文本偏移，不再对 PM JSON 字符串切片
5. 文档与注释中的 Lexical 残留表述更新为 ProseMirror

## 核心改动

### `src/shared/editor/config.ts`

- 新增 `parseNoteContent`，统一内容解析与错误分类：
  - `LEGACY_LEXICAL_JSON`
  - `INVALID_JSON`
- `normalizeNoteContent` 改为复用统一解析结果，避免多处重复分支。
- `pmJsonToMarkdown` 改为复用统一 PM JSON 解析函数。

### `src/renderer/src/components/notes/editor/NotesEditorShell.tsx`

- 重构为 **单实例 EditorView**。
- 新增按 `noteId + initialContent` 注入文档逻辑，不再因为编辑中内容变化重建编辑器。
- 新增只读/错误态：
  - 解析失败时禁用编辑并展示错误提示。
- 将批注状态同步通过 `annotationSyncPlugin` + transaction meta 注入插件链路。
- 代码高亮通过独立 `codeHighlightPlugin` 在 doc 更新时执行。

### `src/renderer/src/components/notes/editor/prosemirror-context.tsx`

- 新增 `isReadOnly`、`editorError` 上下文字段。

### `src/renderer/src/components/notes/NotesToolbar.tsx`

- 编辑器只读或无实例时，格式化/撤销重做/语言切换统一禁用。
- 批注按钮在不可编辑状态下禁用。

### `src/renderer/src/components/document-viewer/NoteViewer.tsx`

- 改为复用 `parseNoteContent`。
- citation offset 定位改为基于 `pmJsonToMarkdown` 结果切片。
- 解析失败时展示明确错误提示，不再渲染空白内容。

### 文档和注释修正

- `README.md`：Lexical 文案更新为 ProseMirror。
- `docs/references/ipc-contract.md`：笔记存储格式说明更新为 ProseMirror JSON。
- `src/main/services/thumbnail/ThumbnailService.ts`：注释改为 ProseMirror JSON。
