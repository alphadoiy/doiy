# Notes 存储格式统一为 Lexical JSON（2026-04-04）

## 背景

在知识库笔记缩略图链路中，主进程按 Lexical JSON 解析笔记内容，但线上存在历史 Markdown 内容，导致 `JSON.parse` 报错。

为统一入口/出口并保留完整编辑器状态，本次将 Notes 内容存储统一为 **Lexical EditorState JSON 字符串**。

## 变更摘要

1. 编辑器保存链路改为 JSON：
   - `NotesEditorShell` 不再导出 Markdown
   - `OnChangePlugin` 直接 `JSON.stringify(editorState.toJSON())`

2. 编辑器加载链路改为 JSON：
   - `NotesEditorShell` 使用 `editor.parseEditorState(content)` + `editor.setEditorState(...)`

3. NoteViewer 只读展示改为 JSON：
   - 移除 `importMarkdownToEditor`
   - 直接按 Lexical JSON 解析渲染

4. 主进程 Notes 服务增加统一归一化与迁移：
   - 新增 `normalizeNoteContent`：写入时统一为 Lexical JSON
   - 新增 `maybeMigrateNoteContent`：读取时将历史 Markdown 自动迁移并回写 DB
   - 适配 `listNotes/getNote/getNotesForDocument/createNote/updateNote`

5. IPC 文档更新：
   - `docs/references/ipc-contract.md` 中 notes content 示例调整为 JSON
   - 备注区声明存储格式为 Lexical JSON，并说明历史内容自动迁移

## 影响

- 新创建/更新的笔记统一为 Lexical JSON 存储
- 历史 Markdown 笔记在首次读取时自动迁移
- 知识库缩略图链路可稳定执行 Lexical JSON → Markdown → marknative 渲染

