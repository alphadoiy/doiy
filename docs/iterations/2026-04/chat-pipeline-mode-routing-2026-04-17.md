# Chat Pipeline Mode Routing（2026-04-17）

## 目标

- 在对话页输入框增加模式选择器，将原有模型选择替换为 Pipeline 模式切换（默认模式 / 知识库模式）。
- 默认模式不走 RAG 预检索，保留完整上下文窗口供 Agent 推理；知识库模式走 HybridSearch 预检索并注入 chunk 上下文。
- 所有模式共享同一套 tools（`knowledge_search`、`note_write` 等），Pipeline 仅控制预检索行为和 prompt 组装。
- 架构可扩展：新增模式只需扩展联合类型、实现 Pipeline、注册即可。

## 核心约束

`AgentQueryEngine.execute()` 内部的 `buildAgentTools()` 始终无条件调用，tools 集合与 Pipeline 模式无关。即使在默认模式下，Agent 仍可按需调用 `knowledge_search` 工具。Pipeline 是轻量策略层，仅为 `AgentQueryEngine.execute()` 构建不同的 `ExecuteOptions`。

## 代码变更

### 新增文件

1. `src/main/services/chat/pipelines/types.ts`
   - `ChatPipeline` 接口、`PipelineContext`、`PipelineResult`、共享类型导出。

2. `src/main/services/chat/pipelines/PipelineRegistry.ts`
   - `registerPipeline(mode, pipeline)` / `resolvePipeline(mode)` 注册与解析。

3. `src/main/services/chat/pipelines/DefaultPipeline.ts`
   - `skipKnowledgeRetrieval: true`，纯 Agent 对话，system prompt 简洁。

4. `src/main/services/chat/pipelines/KnowledgePipeline.ts`
   - `skipKnowledgeRetrieval: false`，走 HybridSearch 预检索，使用 QueryEngine 默认 system prompt（强调基于引用回答）。

5. `src/main/services/chat/pipelines/index.ts`
   - `initPipelines(queryEngine)` 注册两个 Pipeline，统一 re-export。

6. `src/renderer/src/components/chat/ModeSelector.tsx`
   - Radix `DropdownMenu` 组件，展示模式列表、当前选中状态、icon + label + description。

### 修改文件

1. `src/shared/ipc.ts`
   - 新增 `ChatPipelineMode = 'default' | 'knowledge'`。
   - 新增 `ChatPipelineModeConfig` 类型。
   - `StartChatStreamInput` 增加 `mode?: ChatPipelineMode` 字段。

2. `src/main/services/chat/ChatStreamService.ts`
   - `startStream` 读取 `input.mode`（缺省 `'default'`），传给 `runModelStream`。
   - `runModelStream` 通过 `resolvePipeline(mode).execute(ctx)` 委托执行，不再内联 QueryEngine 调用。

3. `src/main/services/chat/index.ts`
   - `initChatServices` 中调用 `initPipelines(getAgentQueryEngine())` 注册 Pipeline。

4. `src/renderer/src/store/useChatStore.ts`
   - `ChatState` 新增 `pipelineMode: ChatPipelineMode`（初始值 `'default'`）。
   - `ChatActions` 新增 `setPipelineMode(mode)`。
   - 新增 `selectChatPipelineMode` selector。
   - `sendMessage` 传递 `mode: get().pipelineMode`。

5. `src/renderer/src/components/chat/ChatInputBar.tsx`
   - `RichInput` 的 `toolbarLeft` 挂载 `ModeSelector` 组件。

6. `src/renderer/src/components/home/ChatInput.tsx`
   - 替换装饰性"对话模式"chip 为功能性 `ModeSelector` 组件。

### 依赖变更

- 新增 `@radix-ui/react-dropdown-menu`（已有 `@radix-ui/react-tooltip`，同族组件）。

## IPC 变更

`chat:start-stream` 请求新增可选字段 `mode?: ChatPipelineMode`：

| 字段 | 类型 | 说明 |
|------|------|------|
| `mode` | `'default' \| 'knowledge'` | Pipeline 模式，缺省 `'default'`。`'default'` 跳过预检索；`'knowledge'` 运行 HybridSearch 注入知识上下文。 |

IPC 通道名、返回结构、推送事件均无变化。

## 文档变更

- `docs/references/ipc-contract.md` — 版本升至 v0.10，`chat:start-stream` 请求增加 `mode` 字段说明。
- `docs/architecture/doiy-target-architecture.md` — 新增 `ChatPipelineRegistry` 模块职责、chat 域模式选择器说明、目录映射更新。

## 扩展方式

新增 Pipeline 模式（如 `'web-search'`）：

1. `src/shared/ipc.ts` — 扩展 `ChatPipelineMode` 联合类型。
2. `src/main/services/chat/pipelines/` — 创建 `WebSearchPipeline` 实现 `ChatPipeline` 接口。
3. `src/main/services/chat/pipelines/index.ts` — `initPipelines` 中注册。
4. `ModeSelector.tsx` 的 `PIPELINE_MODES` 常量 — 添加 UI 配置条目。

无需修改 IPC 通道、store 逻辑或 `ChatStreamService` 编排代码。
