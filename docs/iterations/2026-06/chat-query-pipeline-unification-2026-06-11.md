# Chat / Knowledge / Wiki 查询链路收敛（2026-06-11）

关联 commit：`73645e9 Unify chat query pipelines`

## 背景

主聊天页、知识库页底部输入框和 Wiki 查询曾经存在多条相近但不完全一致的查询路径，容易出现“聊天页行为正常、知识库页参数丢失”或“检索有 citation 但 chunks 未进入最终 prompt”的问题。

本次收敛后的目标是：入口可以不同，但模式路由、RAG 注入和 Wiki 查询语义统一由同一组 Pipeline 负责。

## 当前三条链路

### 1) 默认聊天链路

```txt
Renderer useChatStore
  -> chat:start-stream
  -> ChatStreamService
  -> PipelineRegistry(default)
  -> DefaultPipeline
  -> AgentQueryEngine(skipKnowledgeRetrieval=true)
  -> DoiyAgentHarnessRunner / pi-agent
```

语义：
- 不做前置 RAG 注入，优先保留完整对话上下文。
- Agent 工具集仍可用，模型需要时可以主动调用 `knowledge_search`。
- `ChatStreamService` 负责会话、消息落库、工具审批、取消和 `chat:stream-event` 前端适配。

### 2) 知识库 RAG 链路

```txt
主聊天页: useChatStore -> chat:start-stream
知识库页: useKnowledgeQueryStore -> agent:query-stream
  -> PipelineRegistry(knowledge)
  -> KnowledgePipeline
  -> AgentQueryEngine(skipKnowledgeRetrieval=false, mode/contextDocumentIds)
  -> HybridSearchService
  -> DoiyAgentHarnessRunner / pi-agent
```

语义：
- 主聊天页和知识库页都会进入同一个 `KnowledgePipeline`。
- `HybridSearchService` 执行向量召回 + FTS 召回 + RRF 融合 + rerank。
- `AgentQueryEngine` 会发送 citation meta，并把 top chunks 注入最终模型 prompt。
- 知识库页传入的 `mode='focused'` 和 `contextDocumentIds` 会保留，用于限定检索范围。

### 3) Wiki 查询链路

```txt
主聊天页: useChatStore -> chat:start-stream
知识库页: useKnowledgeQueryStore -> agent:query-stream
  -> PipelineRegistry(wiki)
  -> WikiPipeline
  -> WikiQueryService
  -> WikiAgentEngine
```

语义：
- Wiki 查询基于已编译/维护的 wiki 文档回答，不走知识库 RAG 预检索。
- `wikiWriteback=true` 时，查询完成后允许通过 `wiki_persist_insight` 写回 insight；关闭后只回答不写回。
- Wiki 文档编译仍是手动触发链路，例如 `knowledge:retry-wiki-compile`。

## 已修正的问题

1. `KnowledgePipeline` 现在会把 `contextDocumentIds` 与 `queryMode` 下传给 `AgentQueryEngine`，知识库页聚焦检索不会在 pipeline 下丢失范围。
2. `AgentQueryEngine` 在传入 `modelMessages` 时也会把 `knowledgeContext` 注入最后一条 user message，避免只有 citation 展示、没有 RAG grounding 的半闭环。
3. `agent:query-stream` 在传入 `pipelineMode` 时与聊天页共用 `PipelineRegistry`，不再维护另一套模式分发。
4. 旧的“执行前按 finishReason/length 阻断写工具”护栏已不保留；工具执行审批和写权限仍由当前工具授权链路负责。

## 当前边界

- `chat:start-stream` 是主聊天页入口；`agent:query-stream` 是知识库页 query job 入口。二者入口不同，但 `default/knowledge/wiki` 策略收敛到同一个 pipeline 注册表。
- `agent:query` 是非流式直接 query API，不经过 `PipelineRegistry`，仍直接调用 `AgentQueryEngine`。
- 默认模式不是 RAG 模式；它只保留按需工具搜索能力。
- Wiki 查询不是知识库 RAG；它依赖 wiki 文档与 wiki agent 工具。

## 验证

- 提交 `73645e9` 的 pre-commit hook 已运行 lint 与 typecheck。
- 后续如修改 pipeline 参数，应重点验证：
  - 知识库页 focused 查询是否继续传递 `contextDocumentIds`
  - citation 是否出现，并且检索 chunks 是否进入最终 prompt
  - wiki 模式下 `wikiWriteback=false` 是否不会写回 insight
