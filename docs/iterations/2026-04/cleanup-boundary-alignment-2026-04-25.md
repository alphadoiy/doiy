# 清理与边界收口 - 2026-04-25

## 背景

本次迭代目标是低风险清理：

1. 消除 Renderer 组件层对 `window.workbench.*` 的直接调用，统一收口到 zustand store action。
2. 删除确认无引用的冗余文件与仓库噪音文件，降低维护负担。

## 变更范围

### 1) NotesSidebar 删除流程改为走 store action

- 文件：`src/renderer/src/store/useNotesStore.ts`
  - 新增 action：`listLinkedDocumentNames(noteId)`。
  - action 内封装 `window.workbench.listDocumentsForNote`，失败时返回空数组并记录日志。

- 文件：`src/renderer/src/components/notes/NotesSidebar.tsx`
  - 删除组件内 `window.workbench` 直接调用。
  - 删除确认前改为调用 `useNotesStore(s => s.listLinkedDocumentNames)` 获取关联文档名。
  - 既有确认文案与删除链路保持不变。

### 2) NotesEditorShell AI Edit 事件订阅改为走 store

- 文件：`src/renderer/src/store/useAiEditStore.ts`
  - 新增 action：`subscribeStreamEvents()`。
  - 在 action 内完成 `window.workbench.onAiEditStreamEvent` 订阅，并转发到既有 `handleStreamEvent`。

- 文件：`src/renderer/src/components/notes/editor/NotesEditorShell.tsx`
  - 删除组件内 `window.workbench?.onAiEditStreamEvent`。
  - 改为调用 store 的 `subscribeStreamEvents()` 并在 `useEffect` cleanup 中释放。

### 3) 冗余文件清理

- 删除：
  - `src/renderer/src/components/knowledge/knowledge.css`（当前页面已使用 `knowledge-minimal.css`）
  - `src/renderer/src/components/knowledge/knowledgeData.ts`（无引用）
  - `./.DS_Store`
  - `./docs/.DS_Store`
  - `./src/renderer/src/components/notes/.DS_Store`
  - `./src/renderer/src/components/notes/editor/.DS_Store`

- `.gitignore` 已包含 `.DS_Store`，无需新增规则。

## 验证

- `pnpm typecheck` 通过。
- `pnpm build` 通过。
- 组件边界检查：
  - `src/renderer/src/components/notes/NotesSidebar.tsx` 不再包含 `window.workbench`。
  - `src/renderer/src/components/notes/editor/NotesEditorShell.tsx` 不再包含 `window.workbench`。

## 影响与回滚

- 本次仅涉及 Renderer store/组件与无引用文件删除；无 IPC 协议变更、无数据库迁移。
- 若需回滚，可按文件级直接恢复本次改动。