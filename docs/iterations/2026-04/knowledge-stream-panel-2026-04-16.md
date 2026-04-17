# 知识库问答流式面板改造（2026-04-16）

## 目标

将知识库页底部问答升级为“可流式渲染的折叠面板”，并收敛为 CLI 风格单会话交互：
- 移除会话切换与顶部控制栏
- 仅保留一个绝对定位的展开/折叠按钮
- 空消息状态下只显示输入框

## 主要改动

1. 新增/调整 `useKnowledgeQueryStore`
   - 基于 `queryAgentStream` + `onAgentQueryStreamEvent` 实现流式状态更新。
   - 将 `agent.query.delta/tool/meta/complete` 事件映射为单消息流更新。
   - 移除多会话数据结构，改为单会话消息列表。
   - 内置命令处理：`/new`、`/clear`、`/help`。

2. 新增 `KnowledgeQueryPanel`
   - 折叠面板交互（展开查看历史，收起仅保留输入区）。
   - 消息区可滚动查看历史。
   - 工具调用结果以内联可展开块展示（输入/输出）。
   - 顶部栏移除，仅保留右上角绝对定位展开/折叠按钮。
   - 当消息为空时不渲染历史占位块，仅显示输入框。
   - 当输入以 `/` 开头时弹出命令下拉（`/new`、`/clear`、`/help`），点击后自动插入命令 mention。
   - 消息渲染支持命令 mention 高亮，强化 CLI 交互识别。

3. 知识库页接线
   - `KnowledgePage` 移除旧的 agent 摘要框，改为挂载 `KnowledgeQueryPanel`。
   - `useKnowledgeActionsStore.submitQuery` 改为调用 `useKnowledgeQueryStore.submitPrompt`，保留按当前文件夹构建 `contextDocumentIds` 的行为。

4. 样式补充
   - 在 `knowledge-minimal.css` 新增 `kb-agent-history` 滚动条样式。

## 结果

- 知识库问答已具备完整流式体验。
- 面板交互形态支持折叠、滚动与 CLI 命令输入，且无会话切换干扰。
- 保持主页面结构简单，避免引入额外复杂抽象。
