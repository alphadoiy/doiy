# Notes 编辑器 Lexical → ProseMirror 迁移

日期：2026-04-19

## 背景

Notes 编辑器原基于 Lexical（`@lexical/react`），存在插件体系复杂、自定义 node 开发成本高、代码高亮与 ProseMirror 生态不兼容等问题。本次将编辑器底层完整迁移至 ProseMirror，同时统一 RichInput 和 NoteViewer 的技术栈。

## 变更范围

### 核心架构（新增 / 重写）

| 文件 | 变更 |
|------|------|
| `src/shared/editor/config.ts` | 定义 `notesSchema`（基于 `prosemirror-schema-basic` 扩展），覆盖所有节点 `toDOM` 添加 `.notes-*` CSS 类；Markdown 解析/序列化（`plainTextOrMarkdownToPmJson` / `pmJsonToMarkdown`）；`normalizeNoteContent` 内容标准化 |
| `src/shared/editor/code-languages.ts` | 代码语言列表与标准化，供工具栏和 schema 共用 |
| `src/renderer/.../editor/NotesEditorShell.tsx` | ProseMirror `EditorView` 生命周期管理、plugins（history / input rules / keymap / bridge）、批注 mark 操作与 DOM 同步 |
| `src/renderer/.../editor/prosemirror-context.tsx` | React Context 桥接 `EditorView` + 版本号 + 批注创建回调 |
| `src/renderer/.../editor/editor-commands.ts` | 格式化命令封装（bold/italic/heading/list/quote/code block/undo/redo） |
| `src/renderer/.../editor/toolbar-state.ts` | 从 `EditorView` 派生工具栏激活状态 |
| `src/renderer/.../notes/NotesToolbar.tsx` | 消费 ProseMirror context 驱动工具栏按钮 |
| `src/renderer/.../ui/RichInput.tsx` | 独立 ProseMirror 实例（`prosemirror-schema-basic`），用于聊天/知识库输入 |
| `src/renderer/.../document-viewer/NoteViewer.tsx` | 只读 ProseMirror 视图 |

### 清理（删除）

| 文件 | 原用途 |
|------|--------|
| `editor/theme.ts` | Lexical 主题 CSS 类映射 |
| `editor/CodeBlockBehaviorPlugins.tsx` | Lexical 代码块 markdown 快捷键 |
| `editor/CodeHighlightPlugin.tsx` | Lexical 代码高亮（Prism） |
| `editor/InitialContentPlugin.tsx` | Lexical 初始内容加载 |
| `editor/CodeBlockLanguageMenuPlugin.tsx` | Lexical 代码块浮层语言选择器 |
| `editor/code-block-utils.ts` | Lexical 代码块语言操作 helper |
| `editor/plugins/annotations/AnnotationAnchorPlugin.tsx` | Stub（逻辑已内联到 Shell） |
| `editor/plugins/annotations/AnnotationInteractionPlugin.tsx` | Stub |
| `editor/plugins/annotations/AnnotationSyncPlugin.tsx` | Stub |

### 依赖变更

- **移除**：`lexical`、`@lexical/clipboard`、`@lexical/code`、`@lexical/html`、`@lexical/link`、`@lexical/list`、`@lexical/mark`、`@lexical/markdown`、`@lexical/react`、`@lexical/rich-text`、`@lexical/selection`
- **保留**（已有）：`prosemirror-commands`、`prosemirror-history`、`prosemirror-inputrules`、`prosemirror-keymap`、`prosemirror-markdown`、`prosemirror-model`、`prosemirror-schema-basic`、`prosemirror-schema-list`、`prosemirror-state`、`prosemirror-view`、`markdown-it`

### 命名修正

- `lexicalJsonToMarkdown` → `pmJsonToMarkdown`（调用方：`NoteParser.ts`、`ThumbnailService.ts`）
- `markdownToLexicalJson` → `plainTextOrMarkdownToPmJson`（旧别名已删除）
- `notesEditorNodes` / `notesMarkdownTransformers`（空数组导出，已删除）
- `CREATE_ANNOTATION_COMMAND`（未使用常量，已删除）

### CSS 修复

- `config.ts` 中所有节点的 `toDOM` 已添加 `.notes-*` class，与 `styles.css` 中的选择器对齐
- `styles.css` 注释从 "shared Lexical editor" 改为 "ProseMirror"

### 文档更新

- `CLAUDE.md`：富文本技术栈从 Lexical 改为 ProseMirror
- `docs/architecture/doiy-target-architecture.md`：第 9 节完整重写为 ProseMirror 架构

## 数据兼容性

- 笔记存储格式：ProseMirror doc JSON（`{ type: "doc", content: [...] }`）
- `normalizeNoteContent` 支持 PM JSON / Markdown / 纯文本输入，遇到 Lexical JSON 抛出明确错误
- 已有笔记如果为纯文本或 Markdown 格式，会被自动转换为 PM JSON
