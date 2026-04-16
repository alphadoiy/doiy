# Chat 工具调用仅事件场景去除“未生成回答”兜底（2026-04-16）

## 问题

在 Chat 模式下，当模型只产生工具调用事件（如 `web_fetch`），但没有文本 delta 时，服务端会回退为固定文案“未生成回答。”，导致前端显示误导性结果并污染后续上下文。

## 改动

### 1) AgentQueryEngine 工具事件场景兜底调整

- 文件：`src/main/services/agent/AgentQueryEngine.ts`
- 增加 `hasToolEvent` 状态，监听 `toolcall_*` 与 `tool_execution_end`。
- 当 `skipKnowledgeRetrieval=true` 且无文本输出时：
  - 若存在工具事件：返回空字符串（不再注入“未生成回答。”）
  - 若无工具事件：仍返回“未生成回答。”作为兜底

### 2) ChatStreamService 前端注入保护

- 文件：`src/main/services/chat/ChatStreamService.ts`
- 在最终补写文本时，显式忽略 `"未生成回答。"`，避免该文案落盘为 assistant 文本内容。

## 结果

- 工具调用成功但无文本 delta 的场景下，前端不会再出现“未生成回答。”占位文案。
- 会保留工具卡片事件展示，不再把失败感知写入历史上下文。

