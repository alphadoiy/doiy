# 知识库底部 AI 输入框接入聊天模式链路（2026-05-06）

## 背景

知识库页面底部 AI 对话输入框原先仅走 `agent:query-stream` 的 `global/focused` 查询模式，无法复用聊天页的 `default/knowledge/wiki` 模式切换与 wiki 写回开关语义。

> 2026-06-11 更新：`73645e9` 修正了知识库 pipeline 下范围检索断开的后续问题。当前知识库提交会同时保留 `pipelineMode` 与 `mode/contextDocumentIds`，主进程 `queryTaskPipelineExecutor` 会把它们放入 `PipelineContext`，`KnowledgePipeline` 再下传给 `AgentQueryEngine`。

## 本次改动

1. 知识库底部输入框新增与聊天页一致的模式选择器（`ModeSelector`）。
2. 知识库提交流程透传聊天模式状态：
   - `pipelineMode`
   - `wikiWriteback`（仅 wiki 模式下透传）
3. IPC 合约扩展 `StartAgentQueryStreamInput`，支持：
   - `pipelineMode?: 'default' | 'knowledge' | 'wiki'`
   - `wikiWriteback?: boolean`
4. 主进程 `query` 任务支持按 `pipelineMode` 走聊天管线注册表（`resolvePipeline`），使知识库页链路与聊天页保持一致。
5. 清理冗余参数与耦合点：
   - 当时曾计划知识库提交不再同时透传 `mode/contextDocumentIds` 与 `pipelineMode`；后续已改为继续透传范围参数，以支持聚焦检索。
   - `agent` IPC handler 复用 `StartAgentQueryStreamInput` 类型，避免 payload 类型漂移。
   - 将 query 的 pipeline 执行逻辑抽离到 `queryTaskPipelineExecutor`，降低 `AgentOrchestrator` 对 chat 模块的直接依赖。

## 影响面

- Renderer
  - `KnowledgeQueryPanel`
  - `useKnowledgeActionsStore`
  - `useKnowledgeQueryStore`
- Shared
  - `src/shared/ipc.ts`
- Main
  - `src/main/ipc/handlers/agent.ts`
  - `src/main/services/agent/AgentOrchestrator.ts`
  - `src/main/services/agent/queryTaskPipelineExecutor.ts`
- 文档
  - `docs/references/ipc-contract.md`
