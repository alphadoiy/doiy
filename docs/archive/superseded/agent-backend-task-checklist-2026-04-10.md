# Doiy Agent 后端任务清单（一次性全量版）

> 已归档：该清单是 2026-04 的一次性规划，部分事项已落地，部分事项已被当前 Pipeline/Agent/Wiki 实现替代。当前规范以 `docs/references/`、`docs/architecture/` 与 2026-06 查询链路收敛记录为准。

版本：v1.0  
更新时间：2026-04-10

> 目标：基于当前 Doiy 代码，落地可运行的本地 Agent 后端（编排、检索、引用、审计、后台巡检、Wiki 维护），不再拆分阶段。
> 参考：可借鉴 `/Users/alphadoiy/Coding/claude/free-code` 的可用特性设计（如 `AGENT_TRIGGERS`、`VERIFICATION_AGENT`、`EXTRACT_MEMORIES`、`TOKEN_BUDGET`、零遥测约束）。

## 1. 架构与模块落地

- [ ] 新增 `src/main/services/agent/AgentOrchestrator.ts`，作为所有 Agent 任务统一入口（query/ingest/lint/extract/write）。
- [ ] 新增 `src/main/services/agent/AgentScheduler.ts`，支持前台触发、空闲触发、定时触发三种调度。
- [ ] 新增 `src/main/services/agent/AgentJobQueue.ts`，提供多队列（`interactive`、`background`、`maintenance`）与并发控制。
- [ ] 新增 `src/main/services/agent/AgentRunLogger.ts`，统一任务日志写入（数据库 + `log.md` 追加）。
- [ ] 新增 `src/main/services/agent/index.ts` 导出统一初始化与服务访问函数。

## 2. 数据模型与迁移

- [ ] 在 `DatabaseService` 新增 migration（V5+），创建 `agent_runs` 表（任务实例、状态、耗时、错误、触发来源）。
- [ ] 创建 `agent_jobs` 表（队列项、优先级、重试次数、下一次执行时间、幂等键）。
- [ ] 创建 `chunks` 表（文档分块内容、顺序、页码/段落偏移、token 数）。
- [ ] 创建 `embeddings` 表并启用 `sqlite-vec` 向量索引（chunk_id + vector）。
- [ ] 创建 `citations` 表（answer_id -> source chunk/document/page/paragraph 映射）。
- [ ] 创建 `memories` 表（抽取记忆、来源事件、置信度、关联 wiki 页面）。
- [ ] 创建 `wiki_pages` 与 `wiki_links` 表（页面元信息、链接关系、最后维护时间）。
- [ ] 为高频查询字段补索引（`status`、`document_id`、`updated_at`、`run_id`）。

## 3. 知识处理与检索链路

- [ ] 新增 `src/main/services/retrieval/IngestPipelineService.ts`：文档解析 -> 分块 -> 向量化 -> 入库。
- [ ] 在 `DocumentService` 的上传/新建成功后，发布 ingest 任务到 `AgentJobQueue`（替代仅缩略图思路）。
- [ ] 新增 `src/main/services/retrieval/ChunkingService.ts`，定义统一 chunk 策略（按类型、最大 token、重叠窗口）。
- [ ] 新增 `src/main/services/retrieval/EmbeddingService.ts`，封装本地/远端 embedding 调用。
- [ ] 新增 `src/main/services/retrieval/HybridSearchService.ts`，实现 BM25（FTS5）+ 向量召回 + 融合排序。
- [ ] 新增 `src/main/services/retrieval/CitationBuilderService.ts`，输出可跳转引用（文档、页码或段落）。
- [ ] 新增 `src/main/services/retrieval/index.ts`，统一导出检索能力。

## 4. Wiki 自维护能力

- [ ] 约定本地 Wiki 根目录：`{userData}/wiki/`。
- [ ] 新增 `src/main/services/wiki/WikiStorageService.ts`，封装 `index.md`、`log.md`、topic pages 的读写。
- [ ] 新增 `src/main/services/wiki/WikiIndexService.ts`，维护全局目录 `index.md`（页面链接 + 摘要）。
- [ ] 新增 `src/main/services/wiki/WikiMaintenanceService.ts`，处理页面新增、更新、重命名、归档。
- [ ] 新增 `src/main/services/wiki/WikiLintService.ts`，检查断链、孤岛页、冲突信息并输出修复建议。
- [ ] 在 Agent 完成 ingest/query/extract/lint 后，统一追加审计记录到 `log.md`。

## 5. 模型网关与路由

- [ ] 新增 `src/main/services/model/EngineManager.ts`，统一 Provider 接口（OpenAI 兼容、Ollama、LM Studio）。
- [ ] 新增 `src/main/services/model/ModelProviderRegistry.ts`，管理 provider 配置、可用模型和能力标签。
- [ ] 新增 `src/main/services/model/ModelRouter.ts`，实现规则路由（本地敏感优先、本地优先、成本优先、质量优先）。
- [ ] 新增 `src/main/services/model/VerificationService.ts`，对总结/翻译/改写任务进行交叉核验。
- [ ] 为模型调用与失败类型定义统一错误码（超时、鉴权失败、配额不足、模型不可用）。

## 6. Memory & Extraction

- [ ] 新增 `src/main/services/memory/MemoryExtractionService.ts`，消费高价值事件并抽取记忆。
- [ ] 新增 `src/main/services/memory/AnnotationService.ts`，管理划线批注与来源锚点。
- [ ] 建立事件触发点：文档划线、截图追问、总结确认、用户手动收藏。
- [ ] 抽取结果写入 `memories`，并触发 `WikiMaintenanceService` 更新关联页面。

## 7. IPC 与 Preload API 扩展

- [ ] 在 `src/main/ipc/channels.ts` 新增 `agent:*` 通道：
  - [ ] `agent:start-job`
  - [ ] `agent:get-job`
  - [ ] `agent:list-jobs`
  - [ ] `agent:cancel-job`
  - [ ] `agent:query`
  - [ ] `agent:rebuild-index`
  - [ ] `agent:run-lint`
- [ ] 新增 `src/main/ipc/handlers/agent.ts`，完成 payload 校验、错误映射、响应封装。
- [ ] 更新 `src/main/ipc/index.ts` 注册 Agent handlers。
- [ ] 更新 `src/preload/index.ts` 暴露 `window.workbench.agent.*` API。
- [ ] 更新 `src/shared/ipc.ts`，补充 Agent 请求/响应类型与事件 payload 类型。

## 8. 事件流与可观测性

- [ ] 新增推送事件：`agent:job-status-changed`、`agent:run-log-appended`、`agent:wiki-updated`。
- [ ] 统一任务状态枚举：`queued`、`running`、`succeeded`、`failed`、`cancelled`、`retrying`。
- [ ] 为每个 run/job 分配 traceId，贯穿日志、数据库记录和 IPC 事件。
- [ ] 增加结构化日志字段（模块、动作、耗时、错误码、文档/会话上下文）。

## 9. 安全与边界约束

- [ ] 保持 `contextIsolation=true`、`nodeIntegration=false`，Agent 能力仅通过 IPC 白名单调用。
- [ ] 为外部工具调用建立 allowlist（本地文件、日历等），默认拒绝未授权工具。
- [ ] 模型密钥使用系统安全存储（Keychain/Credential Locker），禁止明文落盘。
- [ ] 对文档/笔记读取权限做最小化约束（仅在任务上下文范围内读取）。

## 10. 测试与验收清单

- [ ] 单元测试：队列调度、路由策略、引用构建、wiki lint 规则。
- [ ] 集成测试：文档导入到可检索闭环、query 返回引用可跳转、失败重试机制。
- [ ] IPC 合同测试：`agent:*` 通道输入校验与错误码一致性。
- [ ] 性能验收：万级 chunk 检索延迟、长任务并发稳定性、空闲巡检对前台影响。
- [ ] 离线验收：断网场景下本地检索和本地模型问答可用。

## 11. 文档与运维任务

- [ ] 更新 `docs/references/ipc-contract.md`，补充 Agent IPC 协议。
- [ ] 更新 `docs/references/module-responsibilities.md`，纳入 Agent/Model/Retrieval/Wiki 模块边界。
- [ ] 更新 `docs/architecture/doiy-target-architecture.md`，同步最新后端模块图。
- [ ] 新增故障排查文档（队列卡住、索引失败、向量库损坏、wiki 写入冲突）。
- [ ] 新增本地数据备份与恢复说明（数据库 + wiki 目录）。

## 12. 完成定义（DoD）

- [ ] 代码层：Agent 全链路可在主进程独立运行，不依赖渲染进程常驻。
- [ ] 能力层：query/ingest/lint/extract 四条主流程均可执行并可审计。
- [ ] 体验层：回答必须带引用，引用可在右侧文档预览正确跳转。
- [ ] 稳定性：任务失败可重试，系统重启后队列可恢复。
- [ ] 合规性：无遥测回传，密钥安全存储，所有跨进程调用可追踪。

## 13. 对齐 free-code 的专项任务

- [ ] `AGENT_TRIGGERS` 对齐：在 `AgentScheduler` 增加本地 cron/idle 触发能力，支持后台维护任务自动拉起。
- [ ] `VERIFICATION_AGENT` 对齐：在总结、翻译、改写链路强制引入二次核验步骤，可配置“失败回退为草稿”策略。
- [ ] `EXTRACT_MEMORIES` 对齐：在 query 结束后挂 memory extraction hook，抽取结果异步写入 `memories` 与 wiki。
- [ ] `TOKEN_BUDGET` 对齐：在模型层增加 token 预算统计、告警阈值和硬预算拦截。
- [ ] `BUILTIN_EXPLORE_PLAN_AGENTS` 对齐：为 Doiy 预置至少两类 Agent preset（探索型、执行型）及默认路由策略。
- [ ] `COMPACTION_REMINDERS` / `CACHED_MICROCOMPACT` 对齐：实现长上下文压缩与缓存复用，降低重复 query 成本。
- [ ] `SLOW_OPERATION_LOGGING` 对齐：为慢检索、慢模型响应、慢索引任务输出结构化慢日志。
- [ ] 零遥测对齐：默认不接入任何外发 telemetry（OpenTelemetry/Sentry/GrowthBook 上报路径），仅保留本地日志与本地诊断。

## 14. free-code 机制到 Doiy 的文件级映射（可直接开工）

### 14.1 Query 内核（对齐 QueryEngine）

- [ ] 新增 `src/main/services/agent/AgentQueryEngine.ts`
  - [ ] 定义统一入口：`submit(input: AgentQueryInput): AsyncGenerator<AgentEngineEvent>`
  - [ ] 统一编排：检索、模型调用、工具调用、引用组装、后处理 hook
  - [ ] 统一维护：usage 统计、错误分类、任务状态推进
- [ ] 新增 `src/main/services/agent/types.ts`
  - [ ] `AgentQueryInput`、`AgentEngineEvent`、`AgentRunContext`、`AgentUsage`
- [ ] 改造 `src/main/services/agent/AgentOrchestrator.ts`
  - [ ] 改为仅负责任务路由和生命周期，不直接写业务逻辑
  - [ ] 所有 query 类任务转发到 `AgentQueryEngine`

### 14.2 Tool/Task 统一协议（对齐 Tool.ts + Task.ts）

- [ ] 新增 `src/main/services/agent/tools/Tool.ts`
  - [ ] 定义 `ToolDef`（`name`、`inputSchema`、`call`、`isReadOnly`、`isConcurrencySafe`）
- [ ] 新增 `src/main/services/agent/tools/index.ts`
  - [ ] 统一注册内建工具，支持按策略过滤（前台/后台/只读）
- [ ] 新增 `src/main/services/agent/tasks/Task.ts`
  - [ ] 定义 `TaskType`、`TaskStatus`、`TaskStateBase`、`isTerminalTaskStatus`
- [ ] 新增 `src/main/services/agent/tasks/index.ts`
  - [ ] 任务类型注册中心（类似 `getTaskByType`）
- [ ] 新增 `src/main/services/agent/tasks/TaskFramework.ts`
  - [ ] `registerTask`、`updateTaskState`、`evictTerminalTask`、`pollTasks`

### 14.3 Subagent 运行时（对齐 AgentTool + runAgent + forkedAgent）

- [ ] 新增 `src/main/services/agent/subagents/AgentRunner.ts`
  - [ ] 负责运行单个子代理任务（同步与后台两种）
- [ ] 新增 `src/main/services/agent/subagents/SubagentContext.ts`
  - [ ] 提供 `createSubagentContext(parent, overrides)`，默认隔离、按需共享
- [ ] 新增 `src/main/services/agent/subagents/CacheSafeContext.ts`
  - [ ] 定义 `CacheSafeParams`，保证 fork 请求前缀可复用
- [ ] 新增 `src/main/services/agent/subagents/AgentPresets.ts`
  - [ ] 内置 `explore`、`plan`、`verification` 三类预设
- [ ] 新增 `src/main/services/agent/subagents/AgentPolicy.ts`
  - [ ] 约束各预设允许/禁止的工具集合（只读代理严禁写入）

### 14.4 Trigger 与调度（对齐 AGENT_TRIGGERS + cronScheduler）

- [ ] 新增 `src/main/services/agent/scheduler/CronStore.ts`
  - [ ] 存储位置：`{userData}/.doiy/scheduled_tasks.json`
  - [ ] 支持 durable + session-only 两类任务
- [ ] 新增 `src/main/services/agent/scheduler/CronScheduler.ts`
  - [ ] 1s tick + file watcher + lock 机制 + missed task 处理
  - [ ] 输出统一事件：`onFireTask(task)`、`onMissed(tasks)`
- [ ] 新增 `src/main/services/agent/scheduler/IdleTrigger.ts`
  - [ ] 系统空闲触发 lint / wiki maintenance
- [ ] 改造 `src/main/index.ts`
  - [ ] app ready 后初始化并启动 scheduler
  - [ ] app quit 前优雅停止 scheduler 与任务

### 14.5 Memory 抽取（对齐 EXTRACT_MEMORIES）

- [ ] 新增 `src/main/services/memory/MemoryPostQueryHook.ts`
  - [ ] 在 query 完成后异步触发，不阻塞主响应
- [ ] 新增 `src/main/services/memory/MemoryExtractor.ts`
  - [ ] 使用 forked query 上下文抽取 durable memories
- [ ] 新增 `src/main/services/memory/MemoryToolPolicy.ts`
  - [ ] 仅允许读工具 + 受控写入 memory/wiki 目录
- [ ] 改造 `src/main/services/agent/AgentQueryEngine.ts`
  - [ ] 增加 post-query hook 链：`extractMemories`、`appendRunLog`

### 14.6 Verification Agent（对齐 VERIFICATION_AGENT）

- [ ] 新增 `src/main/services/agent/verification/VerificationRunner.ts`
  - [ ] 执行“证据优先”验证流程并产出 `PASS/FAIL/PARTIAL`
- [ ] 新增 `src/main/services/agent/verification/VerificationPolicy.ts`
  - [ ] 限制项目目录写操作，仅允许临时目录临时脚本
- [ ] 新增 `src/main/services/agent/verification/types.ts`
  - [ ] `VerificationCheckResult`、`VerificationVerdict`

### 14.7 IPC 与事件（让前端可观测）

- [ ] 改造 `src/main/ipc/channels.ts`
  - [ ] 增加：`agent:start-job`、`agent:get-job`、`agent:list-jobs`、`agent:cancel-job`
  - [ ] 增加：`agent:query`、`agent:run-verification`、`agent:run-lint`
  - [ ] 增加事件：`agent:task-status-changed`、`agent:task-log-appended`、`agent:scheduled-task-fired`
- [ ] 新增 `src/main/ipc/handlers/agent.ts`
  - [ ] 入参校验、错误码映射、IpcResponse 封装
- [ ] 改造 `src/main/ipc/index.ts`、`src/preload/index.ts`、`src/shared/ipc.ts`
  - [ ] 完整补齐 `window.workbench.agent.*` 类型与桥接

### 14.8 数据与状态（承载任务运行时）

- [ ] 改造 `src/main/services/database/DatabaseService.ts`
  - [ ] 增加 migration：`agent_runs`、`agent_jobs`、`scheduled_tasks`、`memories`、`citations`
- [ ] 新增 `src/main/services/agent/repository/AgentRunRepo.ts`
- [ ] 新增 `src/main/services/agent/repository/AgentJobRepo.ts`
- [ ] 新增 `src/main/services/memory/MemoryRepo.ts`
- [ ] 新增 `src/main/services/retrieval/CitationRepo.ts`

### 14.9 可观测与诊断（对齐 slow-operation logging）

- [ ] 新增 `src/main/services/agent/observability/AgentLogger.ts`
  - [ ] 结构化日志字段：`traceId`、`runId`、`jobId`、`taskType`、`durationMs`、`errorCode`
- [ ] 新增 `src/main/services/agent/observability/SlowOpTracker.ts`
  - [ ] 慢操作阈值告警（检索/模型/索引）
- [ ] 新增 `src/main/services/agent/observability/RunAuditWriter.ts`
  - [ ] 落库 + 追加 `wiki/log.md`

### 14.10 对应现有文件改动清单

- [ ] 改 `src/main/index.ts`（初始化 agent runtime、scheduler、graceful shutdown）
- [ ] 改 `src/main/ipc/index.ts`（注册 agent handler）
- [ ] 改 `src/main/ipc/channels.ts`（扩展 agent 通道）
- [ ] 改 `src/preload/index.ts`（暴露 agent API）
- [ ] 改 `src/shared/ipc.ts`（新增 agent 类型）
- [ ] 改 `src/main/services/database/DatabaseService.ts`（新增 migration）
- [ ] 改 `docs/references/ipc-contract.md`（补 `agent:*` 协议）
