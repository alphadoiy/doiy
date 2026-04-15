# Chat ToolCall 生命周期渲染（2026-04-15）

## 本次改动

1. 在 Chat 流式协议中新增 `chat.stream.tool` 事件，用于前端实时接收工具调用生命周期。
2. 主进程 `ChatStreamService` 将 Agent 工具事件映射为 Chat 工具事件，并同步写入 assistant message parts。
3. 前端 `useChatStore` 支持 `chat.stream.tool`，按 `toolCallId` 合并工具状态（running/done/error）。
4. `MessageBubble` 工具块按工具名选择图标，并在头部展示运行中/完成/失败状态。

## 结果

- 聊天窗口可实时看到工具调用卡片从 loading 到完成/失败的完整状态变化。
- 工具输入/输出预览会持续更新，最终结果可折叠查看。
