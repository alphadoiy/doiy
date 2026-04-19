# Agent 模型解析统一（主进程 / Worker）

日期：2026-04-19

## 背景

主进程链路（`AgentQueryEngine`、`RerankService`）使用 `resolveModelConfig` 解析模型，  
但 `agent-worker` 内部有一套独立的模型解析逻辑，存在行为分叉风险。

## 变更

1. 新增共享解析模块：`src/shared/model/resolveModel.ts`
   - 导出 `resolveModelFromSettings({ providerName, modelId, baseUrl })`
   - 统一内置 provider 优先 + OpenAI-compatible fallback 逻辑
2. `src/main/services/agent/PiModelResolver.ts`
   - 改为复用 `resolveModelFromSettings`
3. `src/main/workers/agent-worker.ts`
   - 删除本地 `resolveModel` 实现
   - 改为复用 `resolveModelFromSettings`

## 结果

- 模型解析规则在主进程与 worker 端完全一致。
- 后续 provider/model fallback 行为只需维护一处共享实现。
