# Agent pi-mono 深度精简重构（2026-04-16）

## 背景

本次重构以 pi-mono 为基准，去掉过渡期适配层与重复类型定义，收敛事件协议与调用链路，降低 Agent 运行时复杂度。

## 本次改动

### 1) 合并 `PiAgentAdapter` 到 `AgentQueryEngine`

- 文件：`src/main/services/agent/AgentQueryEngine.ts`
- 变更：
  - 移除对 `PiAgentAdapter` 的依赖，`AgentQueryEngine` 直接创建 `@mariozechner/pi-agent-core` 的 `Agent` 实例
  - 内联事件订阅与转发逻辑（delta / tool start / tool delta / tool complete / tool error）
  - 内联 abort 转发与生命周期清理
  - `onEvent` 统一改为使用 `src/shared/ipc.ts` 的 `AgentStreamEventKind` + `AgentStreamEventPayloadMap`

### 2) 收敛模型解析 API

- 文件：`src/main/services/agent/PiModelResolver.ts`
- 变更：
  - 将原先 `resolveModel` + `resolveApiKey` 调整为单入口 `resolveModelConfig(app, modelIdOverride?)`
  - 返回 `{ model, apiKey }`，调用方只需一次解析

### 3) 删除重复流式事件类型

- 文件：
  - `src/main/services/agent/types.ts`
  - `src/main/services/agent/AgentOrchestrator.ts`
- 变更：
  - 删除 `AgentQueryStreamUpdateKind` / `AgentQueryStreamUpdate`
  - `AgentOrchestrator` 内部事件类型改为从 `src/shared/ipc.ts` 推导，避免第三套协议定义

### 4) Chat 消息类型精简

- 文件：`src/main/services/chat/ChatStreamService.ts`
- 变更：
  - 移除本地 `CoreMessage` 兼容别名
  - 改为更直接的 `ChatModelMessage` 类型（`{ role, content }`）
  - 工具事件解析类型改为复用 `AgentStreamEventPayloadMap` 的工具事件 payload 联合类型

## 结果

- Agent 执行链路变为：`AgentQueryEngine -> pi-agent-core Agent`，减少中间层。
- 事件协议统一到 `ipc.ts`，减少重复定义和维护成本。
- Chat 与 Agent 的消息/事件类型边界更清晰，后续演进更直接。

