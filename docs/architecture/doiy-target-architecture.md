# Doiy 目标架构与模块设计（MVP -> v0.3）

更新时间：2026-06-11

## 1. 架构目标

围绕 `PRD.md` 的“搜-读-写 + 本地优先 + 模型可控”目标，采用 Electron 三层架构：

- Main（系统能力与业务服务）
- Preload（安全 API 网关）
- Renderer（UI 与交互编排）

原则：

1. 所有文件 IO、密钥读取、系统能力都在 Main。
2. Renderer 只做状态与视图，不直接触达 Node。
3. IPC 协议稳定优先，功能增量演进。

## 2. 推荐目录（基于当前工程现状）

```txt
doiy/
  electron.vite.config.ts
  src/
    main/
      index.ts
      ipc/
        channels.ts
        handlers/
          window.ts
          tabs.ts
          knowledge.ts
          notes.ts
          agent.ts
      services/
        window/
          WindowService.ts
        preferences/
          PreferenceService.ts
        tabs/
          TabService.ts
        knowledge/
        notes/
        thumbnail/
        agent/
        aiEdit/
        chat/
          pipelines/
        database/
    preload/
      index.ts
    renderer/
      index.html
      src/
        main.tsx
        App.tsx
        components/
        store/
    shared/
      ipc.ts
      editor/
    types/
      electron.d.ts
```

> 说明：`src/app`、`src/domains` 当前并非既有目录；如后续采用领域化重构，请以“演进方案”单独评审后再落地。

## 3. 模块职责定义

## 3.1 Main 层

1. `WindowService`
- 创建窗口、置顶、窗口状态持久化、托盘与快捷键（后续）。

2. `PreferenceService`
- 统一配置读写（替代散落在 `src/main/index.ts` 的 JSON 读写）。

3. `ModelProviderRegistry`
- 管理 Provider 配置（OpenAI 兼容、Ollama、LM Studio）。

4. `ModelRoutingService`
- 根据策略路由模型（通用/推理/本地敏感）。

5. `KnowledgeIngestService`
- 文档导入、分块、向量化、索引入库。

6. `HybridSearchService`
- BM25 + 向量检索融合，返回引用片段。

7. `SecretStoreService`
- API Key 安全存储（Keychain/Credential Locker）。

8. `AgentOrchestrator`
- Agent 任务统一入口，负责 query / ingest / lint / extract / verification 任务路由。

9. `AgentJobQueue`
- 后台任务队列、并发控制、任务状态流转。

10. `AgentScheduler`
- 定时/空闲触发后台 Agent 任务，负责周期性 lint 等调度。

11. `AgentQueryEngine`
- Agent query 模型执行面，负责 Hybrid Search 预检索、RAG 上下文注入、citation、工具调用、pi-agent 流式事件与回答组装。
- `default/knowledge` Pipeline 共享同一 QueryEngine 实例与同一 tools 集合；`wiki` Pipeline 使用独立 `WikiQueryService`。

12. `RuntimeRegistry`
- 多运行时注册中心，统一管理 Node/Python 等 provider 的 detect / health / provision / execute。
- 负责 capability 到 provider 的解析与运行时状态快照汇总。

13. `HealthCheckScheduler`
- 周期巡检运行时健康状态，驱动 `runtime:status-changed` 事件推送。
- 与 `RuntimeRegistry` 解耦，避免业务域自行维护分散定时器。

14. `BundledPythonManager`
- 统一管理 bundled Python 路径解析、默认 venv 根目录、venv 创建与包安装。
- 提供跨平台（darwin/win/linux, arch）可执行路径与 venv python/pip 解析。

15. `ChatPipelineRegistry`
- Chat 与知识库流式 query 的前置路由层，根据 `mode/pipelineMode` 将请求分派到不同 Pipeline 策略。
- 当前 Pipeline：
  - `DefaultPipeline`：复用 `AgentQueryEngine`，`skipKnowledgeRetrieval=true`
  - `KnowledgePipeline`：复用 `AgentQueryEngine`，`skipKnowledgeRetrieval=false`，并下传 `queryMode/contextDocumentIds`
  - `WikiPipeline`：委托 `WikiQueryService`，基于 wiki 文档回答，并支持可选 insight 写回
- 位于 `src/main/services/chat/pipelines/`，通过 `registerPipeline` / `resolvePipeline` 管理。

16. `AgentRunLogger`
- 运行日志写入 SQLite 与本地 `wiki/log.md`。

17. `AiEditService`
- 笔记编辑器 AI 辅助编辑会话管理（基于 `pi-agent-core` 的 Tool Call Agent）。
- 将文档 Markdown 交给 Agent，通过结构化工具集（doc_read / doc_plan / clarify / doc_edit / doc_insert / doc_append / doc_rewrite）编辑文档。
- 管理 session 生命周期、进度推送、用户交互式澄清（clarify）、abort 处理。
- 编辑结果以 Markdown 返回，Renderer 端计算 diff 并渲染 accept/reject 预览。

## 3.2 Preload 层

- 暴露统一 API 对象 `window.workbench`，按功能域分组方法（Window / Tabs / Knowledge / Notes / Annotations / Settings / Chat / Agent / Runtime）
- 入参与返回值保持稳定类型定义
- 所有异常返回结构化错误对象

## 3.3 Renderer 层

1. `workspace` 域
- 顶部工作区导航条、三栏布局、窗口交互状态。

2. `chat` 域
- 消息流、消息块、重试/追问/改写。
- 渲染层仍消费 `chat.stream.*` 协议；主进程先经 `PipelineRegistry` 路由，随后由 `AgentQueryEngine` 或 `WikiQueryService` 执行。
- 输入框支持 Pipeline Mode 选择器（默认模式 / 知识库模式 / Wiki 模式），通过 `useChatStore.pipelineMode` 管理，经 IPC `mode` 字段传递至后端 `PipelineRegistry` 路由。

3. `knowledge` 域
- 文档导入、索引状态、引用预览与跳转。

4. `settings` 域
- 模型配置、路由策略、MCP 工具授权。
- 对用户默认展示“可用性优先”的 Runtime 摘要；运行时细节与调试动作下沉到诊断区，避免暴露环境细节给普通用户。

5. `agent` 域（待补齐）
- 对话输入、Agent 任务状态、后台日志、引用与任务结果展示。

## 4. 关键数据流

## 4.1 模型问答流

1. Renderer 提交问题与上下文
2. Main 根据入口选择链路：`chat:start-stream` 直接进入 `ChatStreamService`，知识库页 `agent:query-stream` 创建 query job
3. 两个入口在 `PipelineRegistry` 收敛到 `default/knowledge/wiki` Pipeline
4. `default/knowledge` 由 `AgentQueryEngine` 解析模型配置并通过 pi-agent 运行模型与工具；`wiki` 由 `WikiQueryService` 基于 wiki 文档回答
5. 主进程通过统一流事件封套回传流式事件
6. Renderer 按 `streamId` 归并事件并组装消息块渲染

推荐流事件建模：

- 归属层级：`traceId -> jobId -> streamId -> clientViewId?`
- 最小归属单位：`streamId`
- 生命周期约束：`start -> update* -> complete|error`
- 扩展方式：保持单一 IPC 推送通道，通过新增 `kind` 扩展事件语义

## 4.2 RAG 流

1. 用户导入文档
2. `KnowledgeIngestService` 解析+切块+向量化
3. 写入 SQLite（元数据）与向量索引
4. 知识库模式提问时，`KnowledgePipeline` 调用 `AgentQueryEngine`
5. `AgentQueryEngine` 调用 `HybridSearchService`，执行向量召回 + FTS 召回 + RRF 融合 + rerank
6. 检索命中的 chunks 被注入最终模型 prompt，并通过 citation 事件返回给前端
7. LLM 生成答案并附带引用

## 4.3 Agent Runtime 流（当前已落地骨架）

1. Renderer 通过 `window.workbench.agent.*` 发起 query 或后台任务
2. Main `AgentOrchestrator` 创建任务并写入 `AgentJobQueue`
3. `AgentJobQueue` 执行任务，`AgentRunLogger` 记录 run 与日志
4. 任务状态与日志通过 IPC 事件推送给 Renderer
5. `AgentScheduler` 可定时触发后台任务（当前内置 lint 占位任务）


## 4.4 Runtime 管理流（v0.13 新增）

1. Renderer 通过 `window.workbench.getRuntimeStatus()` 拉取运行时快照。
2. Main `runtime:get-status` handler 注册 sender 订阅并返回当前状态。
3. `HealthCheckScheduler` 周期触发 `RuntimeRegistry.healthCheck(...)`，更新缓存。
4. Main 发布 `runtime:status-changed` 推送（有订阅者定向推送，无订阅者广播）。
5. Renderer `useRuntimeStore` 消费推送并更新 settings 页 runtime 状态。

补充策略：

- 普通用户路径：优先展示“是否可用”与“是否需要修复”。
- 诊断路径：按需查看 runtime 来源、版本、执行路径与错误细节。

## 5. 与当前代码映射
- `src/main/index.ts`：入口组装（窗口创建 + IPC 注册）
- `src/main/ipc/handlers/*`：IPC 处理
- `src/main/services/*`：窗口、偏好、tabs、knowledge、notes 等领域服务
- `src/main/services/agent/*`：Agent 骨架（队列、调度、query、日志）
- `src/preload/index.ts`：桥接 API 暴露
- `src/renderer/src/App.tsx`：工作区布局编排（标签栏 + 侧边栏 + 内容区路由）
- `src/renderer/src/store/*`：zustand 状态与 IPC action 封装
- `src/renderer/src/components/document-viewer/*`：文档查看器（含 PDF / Markdown / Note / WebTab）

当前新增映射（Agent）：

1. `src/main/services/agent/AgentJobQueue.ts`
2. `src/main/services/agent/AgentOrchestrator.ts`
3. `src/main/services/agent/AgentQueryEngine.ts`
4. `src/main/services/agent/AgentScheduler.ts`
5. `src/main/services/agent/AgentRunLogger.ts`
6. `src/main/ipc/handlers/agent.ts`
7. `src/preload/index.ts` 已新增 Agent API 桥接
8. `src/shared/ipc.ts` 已新增 Agent 类型定义
9. `src/main/services/chat/ChatStreamService.ts` 负责聊天 stream 生命周期、消息落库、工具审批与前端事件适配
10. `src/main/services/chat/pipelines/` Pipeline Mode 路由层（DefaultPipeline / KnowledgePipeline / WikiPipeline / PipelineRegistry）
11. `src/renderer/src/components/chat/ModeSelector.tsx` 前端 Pipeline 模式选择器组件

当前新增映射（Runtime）：

1. `src/main/services/runtime/RuntimeRegistry.ts` — 运行时注册、能力路由、状态汇总
2. `src/main/services/runtime/providers/NodeRuntimeProvider.ts` — Node runtime provider
3. `src/main/services/runtime/providers/PythonRuntimeProvider.ts` — Python runtime provider（bundled/venv/custom/system 探测）
4. `src/main/services/runtime/BundledPythonManager.ts` — bundled Python 与 venv 管理
5. `src/main/services/runtime/HealthCheckScheduler.ts` — 周期巡检
6. `src/main/services/runtime/index.ts` — lifecycle/init/shutdown + status push
7. `src/main/ipc/handlers/runtime.ts` — runtime:get-status/detect/health-check/provision
8. `src/preload/index.ts` 已新增 Runtime API 桥接与 status-changed 订阅
9. `src/shared/ipc.ts` 已新增 Runtime 类型与 WorkbenchApi 合同
10. `src/renderer/src/store/useRuntimeStore.ts` — runtime 状态管理与事件消费
11. `src/renderer/src/components/settings/SettingsPage.tsx` — runtime 可用性摘要 + 诊断入口

当前新增映射（AI Edit）：

1. `src/main/services/aiEdit/AiEditService.ts` — AI 编辑 Agent 会话管理、进度推送、clarify 交互
2. `src/main/services/agent/tools/docEditTools.ts` — Agent 工具集定义（7 个工具）
3. `src/main/ipc/handlers/aiEdit.ts` — AI Edit IPC handler（start / cancel / clarify-response）
4. `src/renderer/src/store/useAiEditStore.ts` — AI Edit 状态管理（状态机 + diff 计算 + stream 事件消费）
5. `src/renderer/src/components/notes/editor/AiEditBar.tsx` — 浮动输入栏
6. `src/renderer/src/components/notes/editor/AiDiffReviewBar.tsx` — diff 审阅栏（accept/reject）
7. `src/renderer/src/components/notes/editor/AiProgressBar.tsx` — 进度条组件
8. `src/renderer/src/components/notes/editor/AiClarifyCard.tsx` — Agent 交互式问答卡片

## 6. 三阶段实施计划

## Phase 1（当前到 MVP 基础）

- 完成 Main 服务层最小拆分：window/preferences/ipc
- 建立 IPC 协议文档
- 打通模型配置 + 健康检查

## Phase 2（RAG 可用）

- 完成导入、索引、混合检索
- 回答附带引用并支持预览跳转

## Phase 3（可扩展）

- 接入 MCP 基础工具
- 工具授权与调用日志
- 完成故障诊断与日志规范

## 7. 技术决策建议（针对当前规模）

1. 先“服务分层 + 协议稳定”，再追求复杂状态框架。
2. 先保障单机可靠性（本地存储、错误恢复），再做高级特性。
3. 先实现核心链路闭环：模型配置 -> 问答 -> 引用 -> 可追溯。
4. Agent 能力优先沉入 Main 层统一运行时，不把队列、调度、日志散落到各业务服务。
5. 后台任务必须统一走状态机/队列模型，避免各模块私有定时器失控。

## 8. Agent 当前落地状态（2026-06-11）

已完成：

1. Main 层 Agent runtime 骨架
2. `agent:*` IPC 通道与 preload 桥接
3. SQLite migration V5：
   - `agent_runs`
   - `agent_jobs`
   - `citations`
   - `memories`
4. 本地 `wiki/log.md` 运行日志追加
5. 周期性 scheduler 骨架
6. `agent_jobs` 持久化与重启恢复（queued 回放、running 中断恢复）
7. Hybrid Search 检索链路（向量召回 + FTS 召回 + RRF 融合 + rerank）与段落/页级引用
8. P1 Runtime hardening：Repo 分层、任务 retry/backoff、`agent:start-job` 幂等键
9. 主聊天页与知识库页流式 query 收敛到 `PipelineRegistry`
10. 知识库模式 RAG：检索 chunks 注入最终模型 prompt，并返回 citation
11. Wiki 查询 Pipeline：基于 wiki 文档回答，支持可选 insight 写回

未完成：

1. 后台 lint / extract / write / verification 的真实业务闭环
2. Wiki 编译与自维护质量继续增强
3. 可配置 token budget 与更细粒度模型路由策略
4. 更完整的工具审批恢复与失败补偿

## 9. Notes 编辑器架构（2026-04-19 更新，Lexical → ProseMirror 迁移完成）

编辑器底层已从 Lexical 完整迁移至 ProseMirror。分层如下：

1. **共享 Schema 与序列化**：`src/shared/editor/config.ts`
   - `notesSchema`：基于 `prosemirror-schema-basic` 扩展，覆盖所有节点 `toDOM` 以输出 `.notes-*` CSS 类
   - 自定义节点：`code_block`（`language` attr）、list nodes（`prosemirror-schema-list`）
   - 自定义 mark：`annotation`（`ids` attr，DOM 输出 `span.notes-annotation-mark`）
   - Markdown 序列化 / 反序列化：`plainTextOrMarkdownToPmJson()` / `pmJsonToMarkdown()`
   - 内容标准化：`normalizeNoteContent()` 接受 PM JSON、Markdown 或纯文本；拒绝 Lexical JSON
   - 代码语言配置：`src/shared/editor/code-languages.ts`

2. **Shell 组合层**：`NotesEditorShell`（`src/renderer/src/components/notes/editor/NotesEditorShell.tsx`）
   - 创建 `EditorState`（schema + plugins）和 `EditorView`，通过 `useEffect` 管理生命周期
   - ProseMirror 插件：`history()`、markdown input rules、自定义 keymap、`baseKeymap`、bridge plugin
   - Bridge plugin 负责：序列化内容变更回调、空状态检测、批注激活 ID 追踪、版本号递增、代码高亮（highlight.js）
   - 批注实现：mark 应用 + `useAnnotationsStore` + DOM dataset 同步 + 点击/滚动交互
   - 通过 `ProseMirrorEditorProvider` 将 `EditorView` + `version` 暴露给 React 子树

3. **React 桥接层**：`prosemirror-context.tsx`
   - `ProseMirrorEditorProvider`：提供 `{ view, version, onCreateAnnotation }`
   - `useProseMirrorEditorContext()`：消费 hook

4. **命令层**：`editor-commands.ts`
   - 封装 ProseMirror commands（`toggleMark`、`setBlockType`、`wrapIn`、`wrapInList`、undo/redo）
   - 所有函数接收 `EditorView | null`，null 时 no-op
   - `setCodeBlockLanguage()`：遍历选区深度修改 `code_block` 的 `language` attr

5. **工具栏状态**：`toolbar-state.ts`
   - `getToolbarState(view)`：从 `view.state.selection` 派生 mark/node 激活状态
   - `useToolbarState()`：基于 context 的 `view` + `version` 做 `useMemo` 驱动更新

6. **Workflow 层**：`notesWorkflowMachine.ts`（XState，自动保存 + 切换前保存 + 加载编排）

7. **Store 层**：
   - `useNotesStore.ts` — 笔记 CRUD + draft 管理 + IPC 边界
   - `useAnnotationsStore.ts` — 批注线程、激活状态、事件订阅与维护入口

8. **页面装配层**：`NotesPage.tsx` 组合 `NotesSidebar` 与 `NotesEditor`

9. **其他 ProseMirror 表面**：
   - `RichInput`（`src/renderer/src/components/ui/RichInput.tsx`）：独立 ProseMirror 实例，使用 `prosemirror-schema-basic`，用于聊天/知识库输入框
   - `NoteViewer`（`src/renderer/src/components/document-viewer/NoteViewer.tsx`）：只读 ProseMirror 视图，使用 `notesSchema` + `editable: () => false`

存储格式：笔记内容以 ProseMirror doc JSON 字符串持久化（`doc.toJSON()`），通过 `normalizeNoteContent` 在读取时标准化。

Annotations domain（已落地）：

1. **Shared Contract**：`src/shared/ipc.ts` — `AnnotationStatus`、`AnchorPayloadV1`、`AnnotationThread` 等类型

2. **Main Domain Service**：`src/main/services/annotations/AnnotationService.ts` — CRUD + `reanchorNote()` 维护入口
3. **IPC Handler**：`src/main/ipc/handlers/annotations.ts`
4. **Database**：V8 migration（`annotations`、`annotation_comments`、`annotation_events`）
5. **编辑器内批注**：通过 ProseMirror `annotation` mark 实现
   - 创建：工具栏触发 → `handleCreateAnnotation` → `addMark` + store `createFromSelection`
   - 交互：bridge plugin 追踪选区中的 annotation mark → `setActiveAnnotationId`
   - 渲染：`syncAnnotationDom` 同步 DOM `data-annotation-status` / `data-annotation-state`

运行边界：

- Renderer 组件禁止直接调用 `window.workbench.*`，统一通过 zustand action 间接触发
- 批注锚定使用 ProseMirror mark + `AnchorPayloadV1`（textQuote + nodePath 双选择器）

当前未完成部分：

1. 真正的 runtime-first-v1 reanchor engine
2. 批注链路单元测试与 UI 回归

## 10. AI Edit 架构（2026-04-19 新增）

基于 Tool Call Agent 架构的笔记编辑器 AI 辅助编辑功能。

### 10.1 整体设计

```
┌─────────────────────────── Renderer ───────────────────────────┐
│  NotesEditorShell                                              │
│  ┌────────┐  ┌──────────┐  ┌──────────────┐  ┌─────────────┐  │
│  │AiEditBar│  │AiProgress│  │AiClarifyCard │  │AiDiffReview │  │
│  └────┬───┘  └────▲─────┘  └──────▲───────┘  └─────┬───────┘  │
│       │           │               │                 │          │
│  ┌────▼───────────┴───────────────┴─────────────────▼───────┐  │
│  │                    useAiEditStore                         │  │
│  │  idle → running → reviewing → (accepted | rejected)      │  │
│  └────┬──────────────────────▲──────────────────────────────┘  │
└───────┼──────────────────────┼─────────────────────────────────┘
        │ IPC                  │ stream-event
┌───────▼──────────────────────┴─────────────────────────────────┐
│                        Main Process                            │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                   AiEditService                         │   │
│  │  - session lifecycle (start / cancel / respondClarify)  │   │
│  │  - pi-agent-core Agent runner                           │   │
│  │  - progress emission + clarify Promise bridge           │   │
│  └───────────────────────┬─────────────────────────────────┘   │
│                          │                                     │
│  ┌───────────────────────▼─────────────────────────────────┐   │
│  │               docEditTools (7 tools)                    │   │
│  │  doc_read → doc_plan → [clarify] → edit/insert/append   │   │
│  │                                    [doc_rewrite]         │   │
│  └─────────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────┘
```

### 10.2 Agent 工作流

强制执行顺序：

1. **doc_read** — 读取文档，获取行号化的 Markdown 内容
2. **doc_plan** — 意图分类（add / modify / rewrite）并输出结构化编辑计划
3. **clarify**（可选）— 当意图模糊、位置不明或需确认破坏性操作时暂停执行向用户提问
4. **编辑工具** — 按计划执行 doc_edit / doc_insert / doc_append / doc_rewrite
5. **验证** — 每次编辑后工具返回更新后的文档，Agent 自检；最多 5 轮修正

意图防护机制：

- `doc_plan` 会拒绝 intent 与工具选择不匹配的计划（如 intent="add" 却使用 doc_rewrite）
- `doc_rewrite` 有三重防护：plan intent 须为 "rewrite" + 用户命令含重写关键词 + 变更比例 >50%
- `clarify` 工具使用 session preferences 缓存，同一 session 相同问题不重复询问

### 10.3 Clarify 双向 IPC

`clarify` 工具的交互式问答需要主进程 Agent 暂停并等待 Renderer 用户输入：

1. Agent 调用 `clarify` 工具 → `ctx.requestClarification()` 创建 Promise
2. Service 将 `pendingClarify = { questionId, resolve, reject }` 存入 session
3. 通过 `ai-edit:stream-event` 的 `ai-edit.clarify` kind 推送问题到 Renderer
4. `useAiEditStore` 设置 `pendingClarify` 状态 → `AiClarifyCard` 渲染选项
5. 用户点击选项 → `respondClarify` action → IPC 调用 `ai-edit:clarify-response`
6. 主进程 `respondClarify()` resolve Promise → Agent 继续执行

取消时 `AbortController.signal` 会 reject pending Promise，确保不会悬挂。

### 10.4 AI Suggestion Review

1. AI 编辑启动时 `useAiEditStore` 保留编辑前的 `originalDocJson` 快照
2. Agent 文档工具每次成功写入后推送 `ai-edit.review.draft`，携带当前 `draftMarkdown`
3. Renderer 将 draft 转为 `modifiedDocJson`；`NotesEditorShell` 参考 Tiptap AI Changes 的 review flow：将 modified doc 作为当前编辑器文档，再用原始 snapshot 生成 live `AiSuggestion[]`
4. Agent 完成后 `ai-edit.completed` 携带 `finalMarkdown`，同一套 suggestion review 进入可接受/拒绝状态
5. suggestion 生成优先使用 `prosemirror-changeset`，保留原文 range、新文 range、插入/删除文本与变更类型，避免 markdown 字符 offset 作为权威坐标
6. `aiDiffPlugin` 通过 `Decoration.inline`（绿色插入）、`Decoration.widget`（红色删除 span 与单条 accept/reject 操作）渲染 suggestion
7. 用户 accept all → 保存当前 modified doc；reject all → 恢复 original doc；单条 accept/reject → 当前文档中移除或回滚该 suggestion，全部处理完后保存最终文档

### 10.5 日志体系

三层结构化日志（pino），覆盖完整生命周期：

| 层级 | Logger module | 记录内容 |
|------|--------------|---------|
| Agent Tools | `ai-edit.tools` | 工具调用参数、意图分类、计划审批、编辑结果、防护拦截 |
| Service | `ai-edit.service` | Session 生命周期、Agent 耗时、进度推送、clarify 交互、工具启停 |
| Renderer Store | `ai-edit.store` | 流事件消费、状态流转、用户操作（accept/reject/cancel） |
