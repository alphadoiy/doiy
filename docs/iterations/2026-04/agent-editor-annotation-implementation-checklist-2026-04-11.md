# Agent Editor 批注系统实施 Checklist（维护优先版）

**日期**：2026-04-11  
**关联设计**：`docs/iterations/2026-04/agent-editor-annotation-architecture-blueprint-2026-04-11.md`  
**目标**：将蓝图拆解为可直接执行的文件级实施任务，优先保证可扩展性与长期维护成本。

---

## 0. 总体原则（实施阶段必须遵守）

1. 组件层不直接调用 `window.workbench.*`，所有 IPC 走 store action。
2. 不在编辑主链路引入字符串 offset 平移算法。
3. 编辑期锚定依赖 `@lexical/mark`；重锚定仅用于导入/迁移/恢复。
4. IPC、架构、迭代文档同步更新：
   - `docs/references/ipc-contract.md`
   - `docs/architecture/doiy-target-architecture.md`
   - 当前迭代文档（本文件）

---

## 1. Phase A：契约与类型骨架（先行冻结）

### A1. Shared 类型扩展

**文件**：`src/shared/ipc.ts`

- [x] 新增批注域类型：
  - [x] `AnnotationStatus`
  - [x] `AnchorPayloadV1`
  - [x] `Annotation`
  - [x] `AnnotationComment`
  - [x] `AnnotationThread`
  - [x] `ReanchorSummary`
- [x] 新增 IPC 输入输出类型：
  - [x] `CreateAnnotationFromSelectionInput`
  - [x] `AddAnnotationCommentInput`
  - [x] `UpdateAnnotationStatusInput`
  - [x] `DeleteAnnotationCommentInput`
  - [x] `ReanchorNoteInput`
- [x] 扩展 `WorkbenchApi`：
  - [x] `listAnnotationsForNote`
  - [x] `createAnnotationFromSelection`
  - [x] `addAnnotationComment`
  - [x] `updateAnnotationStatus`
  - [x] `deleteAnnotationComment`
  - [x] `reanchorAnnotationsForNote`
  - [x] `onAnnotationStatusChanged`
  - [x] `onAnnotationCommentAppended`
  - [x] `onAnnotationAnchorRelocated`

**DoD**
- [x] `pnpm typecheck` 通过
- [x] 命名与现有 `Agent/Notes` contract 风格一致

---

### A2. IPC channel 常量与注册

**文件**：
- `src/main/ipc/channels.ts`
- `src/main/ipc/index.ts`

- [x] 新增 `annotations:*` channel：
  - [x] `annotationsListForNote`
  - [x] `annotationsCreateFromSelection`
  - [x] `annotationsAddComment`
  - [x] `annotationsUpdateStatus`
  - [x] `annotationsDeleteComment`
  - [x] `annotationsReanchorNote`
  - [x] `annotationsStatusChanged`（event）
  - [x] `annotationsCommentAppended`（event）
  - [x] `annotationsAnchorRelocated`（event）
- [x] 在 `registerIpc` 注入 `registerAnnotationsHandlers`

**DoD**
- [x] 所有 channel 常量集中定义，无硬编码字符串

---

### A3. Preload bridge

**文件**：`src/preload/index.ts`

- [x] 暴露 annotations API 到 `window.workbench`
- [x] 事件订阅统一返回 disposer
- [x] 入参出参与 `src/shared/ipc.ts` 完全一致

**DoD**
- [x] Renderer 不需要直接接触 `ipcRenderer`

---

## 2. Phase B：Main 持久化与服务层

### B1. DB Migration（V8）

**文件**：`src/main/services/database/DatabaseService.ts`

- [x] 新增 `migrateToV8`：
  - [x] `annotations`
  - [x] `annotation_comments`
  - [x] `annotation_events`
- [x] 增加必要索引（note/status/created_at 维度）
- [x] 更新 `runMigrations` 顺序

**DoD**
- [x] 新装与升级安装都可正确迁移
- [x] 迁移幂等（重复启动不报错）

---

### B2. AnnotationService（领域服务）

**文件（新增）**：
- `src/main/services/annotations/AnnotationService.ts`
- `src/main/services/annotations/types.ts`
- `src/main/services/annotations/index.ts`

- [x] 实现：
  - [x] `listForNote(noteId)`
  - [x] `createFromSelection(input)`
  - [x] `addComment(input)`
  - [x] `updateStatus(input)`
  - [x] `deleteComment(input)`
  - [x] `appendEvent(annotationId, ...)`
- [x] 服务层只处理业务一致性，不含 UI 假设
- [x] 统一抛出结构化错误（handler 层映射到 `fail(code, message)`）

**DoD**
- [x] 覆盖基本约束（note 不存在、annotation 不存在、空评论）

---

### B3. IPC Handler（annotations）

**文件（新增）**：`src/main/ipc/handlers/annotations.ts`

- [x] 注册所有 `annotations:*` invoke handler
- [x] 添加事件广播（参照 `agent.ts`）
- [x] payload 校验失败统一 `INVALID_PAYLOAD`

**DoD**
- [x] 所有 handler 返回 `IpcResponse<T>`
- [x] 错误码可在 IPC 文档中枚举

---

## 3. Phase C：Renderer Store + 页面联动

### C1. annotations store

**文件（新增）**：`src/renderer/src/store/useAnnotationsStore.ts`

- [x] state：
  - [x] `threadsByNoteId`
  - [x] `activeAnnotationId`
  - [x] `isSyncing`
  - [x] `error`
  - [x] `lastReanchorSummary`
- [x] actions：
  - [x] `loadThreads(noteId)`
  - [x] `createFromSelection(noteId, anchor, draftComment?)`
  - [x] `addComment(annotationId, body)`
  - [x] `resolve(annotationId)`
  - [x] `reopen(annotationId)`
  - [x] `deleteComment(annotationId, commentId)`
  - [x] `requestReanchor(noteId)`
  - [x] `subscribeAnnotationEvents()`
- [x] selectors：
  - [x] `selectThreadsForCurrentNote`
  - [x] `selectActiveAnnotation`
  - [x] `selectAnnotationError`

**文件**：`src/renderer/src/store/index.ts`
- [x] re-export `useAnnotationsStore`

**DoD**
- [x] 组件层不直接出现 `window.workbench.annotations*`

---

### C2. Notes 页面接线

**文件**：
- `src/renderer/src/components/notes/NotesPage.tsx`
- `src/renderer/src/components/notes/NotesEditor.tsx`
- `src/renderer/src/components/notes/AnnotationsSidebar.tsx`

- [x] 页面级订阅 annotations 事件
- [x] note 切换时触发 `loadThreads(noteId)`
- [x] 错误态与空态展示（最小可用）
- [x] 增加最小线程侧栏（评论输入、resolve/reopen、reanchor 入口）

**DoD**
- [x] 切换 note 后线程数据不串 note

---

## 4. Phase D：Lexical 插件分层（Anchor / Interaction / Sync）

### D1. 引入 @lexical/mark

**文件**：`package.json`

- [ ] 新增依赖 `@lexical/mark`（与当前 lexical 版本对齐）

**DoD**
- [ ] 依赖安装后 typecheck 无版本冲突

---

### D2. 节点注册与主题

**文件**：
- `src/shared/editor/config.ts`
- `src/renderer/src/components/notes/editor/theme.ts`

- [ ] 在 `notesEditorNodes` 注册 mark 相关节点
- [ ] 新增批注 mark 高亮样式映射（按状态区分 attached/relocated/orphaned/resolved）

**DoD**
- [ ] mark 节点可正常序列化/反序列化

---

### D3. 三插件实现

**文件（新增）**：
- `src/renderer/src/components/notes/editor/plugins/annotations/AnnotationAnchorPlugin.tsx`
- `src/renderer/src/components/notes/editor/plugins/annotations/AnnotationInteractionPlugin.tsx`
- `src/renderer/src/components/notes/editor/plugins/annotations/AnnotationSyncPlugin.tsx`
- `src/renderer/src/components/notes/editor/plugins/annotations/types.ts`

**文件**：`src/renderer/src/components/notes/editor/NotesEditorShell.tsx`

- [ ] `AnnotationAnchorPlugin`：创建/更新/清理 annotation mark
- [ ] `AnnotationInteractionPlugin`：hover/click/active 联动
- [ ] `AnnotationSyncPlugin`：editor 事件 <-> store 同步桥
- [ ] 按顺序挂载插件（先 Anchor，再 Interaction，再 Sync）

**DoD**
- [ ] 选区创建批注后文中可见高亮
- [ ] 点击高亮与侧栏线程双向定位
- [ ] Undo/Redo 不破坏 mark 关联

---

## 5. Phase E：Sidebar 线程与统一入口

### E1. 侧栏线程组件

**文件（新增）**：
- `src/renderer/src/components/notes/AnnotationsSidebar.tsx`
- `src/renderer/src/components/notes/AnnotationThreadItem.tsx`

**文件**：`src/renderer/src/components/notes/NotesPage.tsx`

- [ ] 增加批注侧栏布局区域
- [ ] 线程列表、评论输入、resolve/reopen
- [ ] active thread 与 editor active mark 联动

**DoD**
- [ ] 线程增删改状态与文中高亮一致

---

### E2. Selection Toolbar 入口整合

**文件（新增/改造）**：
- `src/renderer/src/components/notes/editor/plugins/selectionToolbar/SelectionToolbarPlugin.tsx`
- `src/renderer/src/components/notes/editor/plugins/selectionToolbar/ToolbarPopover.tsx`

- [ ] 在选区浮层加入“添加评论”入口
- [ ] 保证点击按钮不丢选区
- [ ] 与 AI 入口并存（统一交互入口）

**DoD**
- [ ] 鼠标选区与键盘选区均可触发
- [ ] 滚动定位稳定

---

## 6. Phase F：Reanchor Engine（非主链路）

### F1. 引擎实现

**文件（新增）**：
- `src/main/services/annotations/reanchor/AnnotationReanchorEngine.ts`
- `src/main/services/annotations/reanchor/strategies/runtimeFirstV1.ts`

- [ ] 策略管线：
  - [ ] mark 直连
  - [ ] nodePath
  - [ ] textQuote exact
  - [ ] textQuote+context
  - [ ] textPosition fallback
  - [ ] orphaned
- [ ] 输出 `status/confidence/reason/nextAnchor`

**DoD**
- [ ] 导入/迁移场景可执行，不阻塞正常编辑链路

---

### F2. 触发入口

**文件**：
- `src/main/ipc/handlers/annotations.ts`
- `src/renderer/src/store/useAnnotationsStore.ts`

- [ ] 暴露 `annotations:reanchor-note` 手动维护入口
- [ ] store 提供 `requestReanchor(noteId)` action
- [ ] 返回 summary 并可视化提示

**DoD**
- [ ] reanchor 结果可审计（events + summary）

---

## 7. 测试与回归

### G1. 单元测试（建议新增）

**文件（新增）**：
- `src/main/services/annotations/__tests__/AnnotationService.test.ts`
- `src/main/services/annotations/reanchor/__tests__/runtimeFirstV1.test.ts`

- [ ] 生命周期流转测试
- [ ] reanchor 各分支测试

### G2. 集成回归清单

- [ ] 创建批注 -> 编辑文档 -> 定位仍可用
- [ ] 删除锚点文本 -> 标记 orphaned
- [ ] resolve/reopen 不破坏历史评论
- [ ] note 切换不串线程

### G3. 质量门禁

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] Notes 主流程回归（新建/编辑/自动保存/切换/删除/重命名）

---

## 8. 文档同步任务（必须）

1. `docs/references/ipc-contract.md`
- [ ] 新增 Annotations 章节
- [ ] 记录 invoke 合同、事件 payload、错误码

2. `docs/architecture/doiy-target-architecture.md`
- [ ] 增加 annotations domain 与 reanchor engine 责任边界
- [ ] 记录 Renderer 三插件分层

3. `docs/iterations/2026-04/`（本迭代）
- [ ] 记录最终实施偏差、取舍与后续债务

---

## 9. 建议实施顺序（依赖最少返工）

1. A（类型/协议）
2. B（DB + Main 服务）
3. C（store 接线）
4. D（Lexical 插件）
5. E（侧栏 + 统一入口）
6. F（reanchor 引擎）
7. G（测试与回归）
8. 文档同步（可分阶段并行，但每阶段结束必须更新）

---

## 10. 每阶段完成定义（统一）

每个 Phase 完成后必须满足：

- [ ] 类型层无 `any` 新增
- [ ] IPC 合同与实现一致
- [ ] 组件无直接 `window.workbench.*` 调用
- [ ] 回归清单通过
- [ ] 文档已同步
