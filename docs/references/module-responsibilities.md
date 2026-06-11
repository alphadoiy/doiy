# 模块职责边界

版本：v0.5  
更新时间：2026-06-11

## Main（src/main/index.ts 及后续 services）

职责：

1. 窗口与系统行为（创建、置顶、控制）
2. 本地文件读写与偏好持久化
3. IPC handler 注册与业务编排
4. Agent runtime 编排（任务队列、调度、审计日志、查询骨架）
5. 数据库迁移与本地后台任务生命周期管理

非职责：

1. UI 渲染与组件状态
2. 视图布局与样式细节
3. 直接承担长期状态展示逻辑

## Main 内部模块边界（2026-04-11）

### `services/knowledge/*`

职责：

1. 知识库文件夹、文档元数据与文件内容管理
2. 文件导入、重命名、移动、删除
3. 文档读取与基础预览支撑
4. 按笔记 ID 查询「笔记导入」类文档（`fileType='note'`，`storage_path` 为笔记 ID）供上层编排使用

非职责：

1. LLM 推理
2. Agent 任务编排
3. 混合检索排序策略
4. 单独决定「删笔记时是否删知识库映射」——该顺序由 IPC `notes:delete` handler 编排（先删关联 `documents` 与检索工件，再删 `notes` 行）

### `services/notes/*`

职责：

1. Notes 表 CRUD（`list` / `get` / `create` / `update` / `delete`）
2. 与知识库文档的关联：`createNoteFromDocument`、`getNotesForDocument` 等
3. 编辑器内容格式的持久化边界

非职责：

1. Agent 记忆抽取
2. Wiki 写回
3. 级联删除知识库中 `fileType='note'` 的导入行（由 `src/main/ipc/handlers/notes.ts` 调用 `knowledge` + `retrieval` 完成，见 `docs/references/ipc-contract.md` 中 `notes:delete`）

### `services/thumbnail/*`

职责：

1. 文档缩略图队列与生成
2. 生成状态广播

非职责：

1. 通用 Agent 队列调度
2. 检索或问答逻辑

### `services/agent/*`

职责：

1. Agent 任务统一入口与任务队列管理
2. `AgentQueryEngine` 负责 query 模型执行面：Hybrid Search 预检索、RAG 上下文注入、citation 事件、工具集、pi-agent 流式事件与回答组装
3. `AgentOrchestrator` 负责任务创建、队列执行、取消、运行状态广播、本地审计记录与任务持久化恢复
4. Agent Repository 分层（Job/Run/Idempotency）与重试/退避策略执行

非职责：

1. 直接承担渲染层状态管理
2. 直接持有 UI 组件逻辑
3. 绕过 IPC 直接暴露给 Renderer
4. 决定聊天/知识库/wiki 模式路由策略（由 `services/chat/pipelines/*` 负责）

### `services/chat/*`

职责：

1. Chat 会话、消息、parts 与 stream 事件的持久化和前端适配
2. `ChatStreamService` 负责 `chat:start-stream` 生命周期、工具审批、取消、消息落库与 `chat:stream-event` 推送
3. `services/chat/pipelines/*` 负责统一 Pipeline Mode 路由：
   - `default`：复用 `AgentQueryEngine`，跳过前置 RAG 注入
   - `knowledge`：复用 `AgentQueryEngine`，运行 Hybrid Search 并将检索上下文注入 prompt
   - `wiki`：委托 `WikiQueryService` 基于 wiki 文档回答，可选写回 insight
4. 为主聊天页和知识库页流式查询提供同一套 pipeline 策略入口

非职责：

1. 文档导入、分块、embedding 与索引重建
2. 直接实现 Hybrid Search 排序策略
3. 直接管理 wiki 文档编译与存储

### `services/aiEdit/*`

职责：

1. AI 辅助编辑 Agent 会话管理（单活跃 session，start / cancel / respondClarify）
2. 通过 `pi-agent-core` Agent 运行 LLM Tool Call 工作流
3. 进度事件推送（5 阶段，通过 `ai-edit:stream-event` 推送到 Renderer）
4. 交互式澄清（clarify）：暂停 Agent 等待用户选择，通过 Promise bridge 实现双向 IPC
5. System Prompt 构建与文档编辑工具集编排

非职责：

1. Diff 计算与 UI 渲染（由 Renderer `useAiEditStore` 承担）
2. 文档持久化（Agent 仅在内存中操作 Markdown，持久化由 Renderer 通过 `useNotesStore` 完成）
3. 模型选择与 API Key 管理（委托 `PiModelResolver`）

### `services/agent/tools/docEditTools.ts`

职责：

1. 定义 AI Edit Agent 的 7 个工具（doc_read / doc_plan / clarify / doc_edit / doc_insert / doc_append / doc_rewrite）
2. 维护 `DocEditContext`（工作区 Markdown、编辑日志、意图状态、session preferences）
3. 工具级防护逻辑（强制 read→plan 顺序、rewrite 三重防护、搜索精度检查、模糊匹配建议）
4. 工具级结构化日志（`ai-edit.tools` logger）

非职责：

1. Agent 生命周期管理（由 `AiEditService` 承担）
2. IPC 通信（工具通过 `ctx.emitProgress` / `ctx.requestClarification` 回调间接与 Renderer 交互）
3. LLM 调用与模型配置

### `services/database/*`

职责：

1. SQLite 连接、migration、基础存储生命周期
2. Agent 运行时表、Notes、Knowledge 元数据表初始化

非职责：

1. 业务编排
2. IPC 协议处理

## Preload（src/preload/index.ts）

职责：

1. 通过 contextBridge 暴露白名单 API
2. 屏蔽底层 IPC 细节给渲染层
3. 将 Agent / Knowledge / Notes / Window API 统一成稳定桥接层

非职责：

1. 业务决策逻辑
2. 文件系统直接操作
3. 数据持久化或后台调度

## Renderer（src/*）

职责：

1. UI 与用户交互
2. 状态管理与展示逻辑
3. 调用 preload API 发起系统操作
4. 订阅 Agent 事件并展示任务状态、日志、回答与引用

非职责：

1. 直接访问 Node API
2. 直接持久化关键配置到系统目录
3. 直接执行 Agent 后端任务
