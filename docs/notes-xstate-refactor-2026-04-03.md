# Notes XState 重构记录

**日期**：2026-04-03  
**状态**：✅ 已完成类型校验

---

## 本次改动目标

将 Notes 的职责拆分为两层：

- **Zustand**：负责笔记实体数据、当前草稿、IPC 调用边界
- **XState**：负责自动保存、保存状态、切换笔记前保存、加载流程编排

这次重构不改动 SQLite / IPC / Lexical 的基础能力，只调整前端状态组织方式。

---

## 关键改动

### 1. `useNotesStore.ts`

文件：`src/renderer/src/store/useNotesStore.ts`

重构后 store 只保留数据状态：

- `notes`
- `currentNoteId`
- `currentNote`
- `persistedNote`
- `isLoading`
- `error`

新增/保留的 action：

- `loadNotes()`
- `loadNoteById(id)`
- `createNote(title, content)`
- `createNoteFromDocument(documentId, title)`
- `updateDraft(updates)`
- `persistCurrentDraft()`
- `deleteNote(id)`
- `clearCurrentNote()`

同时补充了给 workflow 使用的桥接函数：

- `hasCurrentNoteInStore()`
- `hasUnsavedChangesInStore()`
- `loadNoteIntoStore(id)`
- `persistCurrentDraftInStore()`

### 2. `notesWorkflowMachine.ts`

文件：`src/renderer/src/store/notesWorkflowMachine.ts`

新增 Notes workflow machine，专门管理以下流程：

- 页面启动 `BOOT`
- 列表加载完成 `NOTES_LOADED`
- 标题/正文编辑后进入 `autosavePending`
- 自动保存进入 `saving`
- 保存成功短暂进入 `saved`
- 保存失败进入 `error`
- 切换笔记时根据 dirty/saving 状态决定先保存还是直接切换

核心状态：

- `idle`
- `loading`
- `autosavePending`
- `saving`
- `savingBeforeSwitch`
- `loadingSelection`
- `saved`
- `error`

### 3. `NotesPage.tsx`

文件：`src/renderer/src/components/notes/NotesPage.tsx`

改为在页面层创建唯一 workflow actor，并将同一个 `workflowRef` 传给编辑器。

这样避免了之前“页面和编辑器各自创建一台 machine，导致切换流程和保存状态分裂”的问题。

### 4. `NotesEditor.tsx`

文件：`src/renderer/src/components/notes/NotesEditor.tsx`

编辑器不再自己创建 machine，而是消费页面传入的 `workflowRef`：

- 标题变化：`updateDraft + EDIT_TITLE`
- 正文变化：`updateDraft + EDIT_CONTENT`
- 保存状态 UI：通过 workflow snapshot 派生
- 错误信息：优先展示 workflow 错误，回退到 store 错误

### 5. IPC 契约对齐

在重构中修正了 Notes renderer store 对 IPC 返回值的错误假设。

实际契约是：

- `listNotes()` → `IpcResponse<Note[]>`
- `getNote()` / `createNote()` / `updateNote()` / `createNoteFromDocument()` → `IpcResponse<Note>`

因此 store 中不再使用错误的：

- `result.data.notes`
- `result.data.note`

统一改为直接读取：

- `result.data`

---

## 受影响文件

### 新增

- `src/renderer/src/store/notesWorkflowMachine.ts`
- `docs/notes-xstate-refactor-2026-04-03.md`

### 修改

- `src/renderer/src/store/useNotesStore.ts`
- `src/renderer/src/store/index.ts`
- `src/renderer/src/components/notes/NotesPage.tsx`
- `src/renderer/src/components/notes/NotesEditor.tsx`
- `src/main/ipc/index.ts`

---

## 验证结果

已执行：

```bash
pnpm typecheck
```

结果：通过。

---

## 当前结构

重构后 Notes 分层如下：

- **Zustand store**：笔记数据 + IPC
- **XState machine**：自动保存 / 保存状态 / 切换编排
- **NotesEditorShell**：Lexical runtime
- **NotesToolbar**：编辑命令 UI
- **NotesPage**：统一持有 workflow actor

---

## 后续建议

当前类型与结构已经收口，后续可以继续补：

- 保存失败后的显式重试入口
- 离开页面/关闭窗口前的未保存保护
- 新建笔记后自动选中与 workflow 状态进一步统一
- 针对 Knowledge -> Notes 跳转做一次手动回归验证
