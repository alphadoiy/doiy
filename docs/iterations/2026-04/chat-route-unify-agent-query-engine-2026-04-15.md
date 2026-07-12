# Chat 路由统一到 AgentQueryEngine（2026-04-15）

## 目标

- 消除 Chat 与 Agent 两套模型调用链路。
- 保留现有 `chat.stream.*` IPC 事件合同，降低前端改造成本。
- 让 Chat 路由直接复用 Agent 的工具调用能力与日志能力。

## 代码变更

1. `src/main/services/chat/ChatStreamService.ts`
   - 移除直接 `streamText + createOpenAI` 调用。
   - 改为委托 `getAgentQueryEngine().execute(...)` 执行。
   - 保留 `chat.stream.*` 事件发射，按 Agent delta 映射为 chat delta。
   - chat 路由参数固定 `skipKnowledgeRetrieval=true`，仅使用会话上下文。

2. `src/main/services/agent/index.ts`
   - 暴露 `getAgentQueryEngine()`，供 Chat 服务复用单例引擎。

3. `src/main/services/agent/AgentQueryEngine.ts`
   - 扩展执行选项：`modelId`、`systemPrompt`、`modelMessages`、`skipKnowledgeRetrieval`。
   - 支持外部传入会话消息，适配 Chat 场景。

## 文档变更

- `docs/architecture/doiy-target-architecture.md`
  - 更新为“Chat 与 Agent 共享 AgentQueryEngine”。
- `docs/references/ipc-contract.md`
  - 增加 Chat 章节并明确统一执行链路语义。
- `docs/archive/superseded/agent-workspace-tools-streaming-plan-2026-04-15.md`
  - 记录“Chat 路由已统一接入 AgentQueryEngine”的实现进度。
