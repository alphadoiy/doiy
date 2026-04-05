# Notes 编辑器架构评审（对标 tiptap）

**日期**：2026-04-03  
**结论**：当前架构整体合理，已具备「编辑器运行时 + 功能拆分 + 外部工作流编排」的清晰分层；但距离 tiptap 风格的强扩展内核仍有一层抽象需要补齐。

---

## 1. 当前架构评估

以 `src/renderer/src/components/notes/editor` 与 `notes` 页面层实现为基准，现有设计具备以下优点：

1. **运行时壳层清晰**
   - `NotesEditorShell` 负责 LexicalComposer 生命周期、初始化、渲染骨架与基础插件挂载。
2. **编辑能力职责分离**
   - `commands.ts` 聚合命令能力；
   - `context.ts` 暴露工具栏状态与命令；
   - `theme.ts` 与 `markdown.ts` 各自管理渲染主题与序列化。
3. **业务状态与编辑内核解耦**
   - 编辑器仅负责内容编辑；
   - 自动保存、切换前保存、加载流程由 `notesWorkflowMachine.ts` 编排；
   - 持久化与 IPC 边界集中在 `useNotesStore.ts`。

该分层已经符合「可维护、可演进、边界明确」的工程目标。

---

## 2. 与 tiptap 架构对照

tiptap 的核心优势是 Extension-first：节点、命令、键盘快捷键、输入规则、插件都以扩展协议统一注册与组合。

当前 Notes 编辑器与 tiptap 的相似点：

- 具备可分模块组织的能力（theme / commands / features / markdown）。
- 页面层与编辑器层边界清晰，便于后续替换或升级编辑器能力。

当前差距：

1. **扩展注册机制尚未统一**
   - 目前为手动 import + 组合，新增能力仍需修改多个文件。
2. **命令体系尚未扩展化**
   - `createNotesEditorCommands` 以固定对象导出，缺少“按扩展注入命令”的机制。
3. **序列化策略单一**
   - 以 Markdown 作为主持久化格式，面对复杂自定义节点时存在信息损失风险。

---

## 3. 演进建议（保持当前代码风格前提下）

建议按低风险渐进方式补齐扩展层，而不是一次性重构：

1. 定义 `NotesEditorExtension` 协议（声明 nodes/plugins/commands/transformers）。
2. 在 `NotesEditorShell` 中统一收集并注册 extension，替代手工拼接。
3. 将工具栏按钮从“固定命令绑定”演进为“能力发现 + 渲染映射”。
4. 为复杂节点预留双轨序列化策略（Markdown + JSON snapshot）以降低未来迁移成本。

---

## 4. 结论

当前实现并非“偏离 tiptap 思路”，而是**已经走在正确方向上的 v1 架构**。  
如果目标是更贴近 tiptap 的可插拔能力，下一步应优先补齐 Extension Registry，而不是推翻现有 Notes 工作流与 store 组织。
