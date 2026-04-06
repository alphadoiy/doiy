# Agent Editor 实施清单（可行性与任务分解）

**日期**：2026-04-06  
**状态**：🟡 待实施（已完成架构可行性分析）

---

## 1. 目标与范围

在**不迁移 Lexical 内核**的前提下，分阶段落地：

1. Lexical 扩展点与 Electron 三层边界固化
2. Selection Toolbar（划词浮层）
3. AI 生成/替换（流式预览 + Accept/Reject）
4. 评论/批注系统（选区标注 + 侧栏线程）
5. 统一 Agent Editor 交互流（入口、审阅、记录）

> 结论：整体可行。当前最大缺口是 **AI 流式 IPC 合同** 与 **批注锚点模型**。

---

## 2. 当前可复用基础（已存在）

### 2.1 编辑器与状态
- `src/renderer/src/components/notes/editor/NotesEditorShell.tsx`
  - LexicalComposer、OnChangePlugin、NodeTransform
- `src/renderer/src/components/notes/editor/commands.ts`
  - 格式化命令与 toolbar 状态
- `src/renderer/src/store/useNotesStore.ts`
  - notes 数据、草稿与持久化动作
- `src/renderer/src/store/notesWorkflowMachine.ts`
  - autosave / save-before-switch 编排

### 2.2 Electron 三层边界
- `src/shared/ipc.ts`（共享类型与 WorkbenchApi）
- `src/preload/index.ts`（`window.workbench.*` 桥）
- `src/main/ipc/channels.ts`（IPC 通道常量）
- `src/main/ipc/index.ts`（handler 注册入口）

### 2.3 持久化基础
- `src/main/services/database/DatabaseService.ts`（migration 机制）
- `src/main/services/notes/NoteService.ts`（notes CRUD 与内容规范化）

---

## 3. 分阶段实施清单（推荐顺序）

## Phase A：扩展边界固化（先做）

### 目标
把“插件能力”和“跨进程能力”变成可扩展骨架，不改变现有 Notes 核心体验。

### 任务
- [ ] 固化 Notes editor 插件注册入口（避免后续散落接线）
- [ ] 在 `shared/preload/main` 定义 AI 与批注的 IPC 类型骨架
- [ ] 补充关键代码注释：`editor.update()` 修改边界、Renderer/Main 职责边界

### 关键文件
- `src/renderer/src/components/notes/editor/NotesEditorShell.tsx`
- `src/shared/ipc.ts`
- `src/preload/index.ts`
- `src/main/ipc/channels.ts`
- `src/main/ipc/index.ts`

### 验收标准（DoD）
- [ ] 现有 Notes 功能不回退（新建/编辑/切换/保存/删除）
- [ ] 新增 contract 通过 `pnpm typecheck`

---

## Phase B：Selection Toolbar（MVP）

### 目标
实现 TipTap 风格划词浮层，为评论与 AI 入口提供统一触发点。

### 任务
- [ ] 新增 `SelectionToolbarPlugin`（监听 `SELECTION_CHANGE_COMMAND`）
- [ ] 仅在 `RangeSelection && !collapsed` 时展示
- [ ] 支持滚动容器与视口边界定位
- [ ] 按钮最小集合：格式化 / 添加评论 / AI 操作

### 建议新增文件
- `src/renderer/src/components/notes/editor/plugins/selectionToolbar/SelectionToolbarPlugin.tsx`
- `src/renderer/src/components/notes/editor/plugins/selectionToolbar/useSelectionAnchor.ts`
- `src/renderer/src/components/notes/editor/plugins/selectionToolbar/ToolbarPopover.tsx`

### 验收标准（DoD）
- [ ] 鼠标选区与键盘选区都可触发
- [ ] 点击工具栏按钮不丢选区
- [ ] 滚动后定位稳定，无明显抖动

---

## Phase C：AI 生成/替换（MVP）

### 目标
先做“可审阅替换”闭环：流式预览、Accept 写入、Reject 丢弃。

### 任务
- [ ] 定义 AI 请求/响应/取消语义（`requestId + abort`）
- [ ] Main 增加 AI handler（先支持单一模式：改写）
- [ ] Renderer 增加 `aiStore + aiAgentMachine`
- [ ] 流式结果只进预览，Accept 时在 `editor.update()` 内写入

### 关键文件
- `src/shared/ipc.ts`
- `src/main/ipc/channels.ts`
- `src/main/ipc/index.ts`
- `src/main/ipc/handlers/ai.ts`（新增）
- `src/preload/index.ts`
- `src/renderer/src/store/useAiStore.ts`（新增）
- `src/renderer/src/store/aiAgentMachine.ts`（新增）

### 验收标准（DoD）
- [ ] 选中文本可触发 AI 改写并看到预览
- [ ] Accept 后写入文档且可 Undo
- [ ] Reject 不改动文档
- [ ] 取消请求可立即停止流

---

## Phase D：评论/批注系统

### 目标
实现选区评论、文中高亮、侧栏线程联动的基础版。

### 任务
- [ ] DB 增加 `annotations`、`annotation_comments`
- [ ] 增加 annotations IPC + preload API + renderer store
- [ ] 编辑器内实现 Annotation 标记节点/标记能力
- [ ] 侧栏线程与文中定位联动
- [ ] 先落基础锚点；重锚定（fuzzy）后置

### 关键文件
- `src/main/services/database/DatabaseService.ts`
- `src/main/ipc/channels.ts`
- `src/main/ipc/index.ts`
- `src/main/ipc/handlers/annotations.ts`（新增）
- `src/main/services/annotations/AnnotationService.ts`（新增）
- `src/shared/ipc.ts`
- `src/preload/index.ts`
- `src/renderer/src/store/useAnnotationsStore.ts`（新增）
- `src/renderer/src/components/notes/AnnotationsSidebar.tsx`（新增）

### 验收标准（DoD）
- [ ] 选区可创建评论并持久化
- [ ] 文中高亮与侧栏线程可互相定位
- [ ] resolve 状态可展示

---

## Phase E：Unified Agent Editor

### 目标
把 Bubble Menu / 评论 / AI 面板整合成一致交互流。

### 任务
- [ ] 统一入口：选区后可直接进入评论或 AI
- [ ] 明确 autosave 与 AI review 并发策略
- [ ] 增加 AI 操作记录（本地审计）

### 关键文件
- `src/renderer/src/components/notes/NotesPage.tsx`
- `src/renderer/src/components/notes/NotesEditor.tsx`
- `src/renderer/src/store/notesWorkflowMachine.ts`
- `src/renderer/src/store/aiAgentMachine.ts`
- `src/main/services/database/DatabaseService.ts`（新增 `ai_actions`）

### 验收标准（DoD）
- [ ] 评论与 AI 在统一入口下可用
- [ ] AI 审阅态不引发保存冲突
- [ ] 可查看近期 AI 操作记录

---

## 4. 风险与策略

1. **AI 流式与 autosave 冲突**
   - 策略：review 阶段仅预览，不写文档；Accept 后一次性写入并保存。
2. **批注锚点漂移**
   - 策略：先基础锚点；后续再补 quote + prefix/suffix 的重锚定。
3. **跨 block 替换破坏文档结构**
   - 策略：所有替换必须在 `editor.update()` 内做节点级操作。

---

## 5. 验证清单（每阶段通用）

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] 手工回归 Notes：新建 / 编辑 / 自动保存 / 切换 / 删除 / 重命名
- [ ] 阶段能力 E2E（按各阶段 DoD）

---

## 6. 里程碑建议

- M1：完成 Phase A + B（有可用划词入口）
- M2：完成 Phase C（AI 改写闭环）
- M3：完成 Phase D（批注基础闭环）
- M4：完成 Phase E（统一 Agent Editor 交互）
