# Doiy Agent 工作区与工具化执行方案（2026-04-15）

> 已归档：该计划记录 2026-04 的实现方向，后续已由 pi-agent 事件、ChatStreamService 适配层与 PipelineRegistry 收敛。当前规范以 `docs/references/`、`docs/architecture/` 与 2026-06 查询链路收敛记录为准。

## 背景

当前 Doiy 主进程已具备 Agent 基础运行骨架（`AgentOrchestrator`、`AgentJobQueue`、`AgentScheduler`、`AgentRunLogger`、`agent:*` IPC），但尚未形成“可控工作区 + 统一工具协议 + 子代理执行 + 完整流式工具事件”的闭环能力。

目标是在现有架构上，补齐 Agent 的可执行能力边界，并确保前后端围绕流式协议达成稳定合同。

---

## 目标

1. Agent 在受控工作区内安全执行工具调用。
2. 主进程形成统一工具协议与注册机制，避免执行逻辑散落。
3. 支持子代理隔离执行（含 cwd/worktree）。
4. 流式协议不仅输出文本，还下发工具生命周期事件，满足前端可视化展示。
5. 协议先评审后实现，保证前后端一致与向后兼容。

---

## 范围（本期）

### In Scope

- `src/main/services/agent/` 下 Runtime 分层完善（orchestrator/engine/tools/subagents）。
- 工作区权限模型与路径校验。
- 工具协议定义与最小工具集接入（只读工具 + 安全网络抓取）。
- 子代理执行上下文与隔离模式（至少 worktree）。
- `agent.query-stream-event` 流式协议补全（含工具事件）。
- IPC 合同文档与前端消费约定同步。

### Out of Scope（后续）

- 全量模型网关/路由策略细化。
- 全量混合检索（向量+BM25）深度优化。
- 全量 memory/verification 自动化策略调优。

---

## 分阶段实施

## P0：Runtime 分层基线

- 明确职责边界：
  - `AgentOrchestrator`：任务生命周期、重试、取消、状态广播。
  - `AgentQueryEngine`：query 编排（检索/工具/模型/后处理）。
  - `ToolRegistry`：工具注册与选择。
  - `WorkspaceGuard`：路径与权限校验。
- 保持现有持久化（`agent_jobs`、`agent_runs`、`agent_job_idempotency`）不破坏。

## P1：工作区上下文与安全边界

- 新增 `AgentWorkspaceContext`：
  - `baseCwd`
  - `additionalWorkingDirectories`
  - `mode`（readonly/edit）
- 所有文件与命令工具统一经过 `WorkspaceGuard` 判定。
- 禁止越界路径访问，危险路径操作返回结构化错误。

### 权限策略设计（参考 free-code）

> 参考对象：`/Users/alphadoiy/Coding/claude/free-code`  
> 原则：借鉴权限分层模型，不直接复制运行时实现细节。

Doiy v1 建议采用以下权限上下文（优先参考 free-code）：

- `mode`: `default | plan | acceptEdits | bypassPermissions | dontAsk`（对齐 free-code 风格，保留扩展位）
- `additionalWorkingDirectories`: 会话级附加工作区目录
- `alwaysAllowRules`: 白名单规则（工具/命令/路径模式）
- `alwaysDenyRules`: 黑名单规则（优先级最高）
- `alwaysAskRules`: 强制二次确认规则
- `shouldAvoidPermissionPrompts`: 后台任务或无交互场景自动拒绝提示型权限

持久化策略：

- `additionalWorkingDirectories` 允许写入用户设置并在重启后恢复。

决策顺序建议：

1. `alwaysDenyRules` 命中即拒绝
2. 工作区越界（`baseCwd + additionalWorkingDirectories` 外）即拒绝
3. `alwaysAskRules` 命中则请求确认
4. `alwaysAllowRules` 命中则放行
5. 未命中规则按 `mode` 默认策略处理（默认 ask）

## P2：工具协议与注册中心

- 在 `src/main/services/agent/tools/` 定义 `ToolDef`：
  - `name`
  - `parameters`（对齐 Vercel AI SDK `tool().parameters`）
  - `call`
  - `checkPermissions`
  - `isReadOnly`
  - `isConcurrencySafe`
- 提供 `ToolRegistry` 与按策略过滤能力（前台/后台/只读）。
- 首批工具建议：
  - 文件读取（read）
  - 文件匹配（glob）
  - 内容搜索（rg）
  - 网页抓取（web-fetch）

### v1 工具清单与分级（参考 free-code）

#### A. 内建基础工具（MVP 必需）

1. `read`：读取文件内容（只读）
2. `glob`：按模式查找文件（只读）
3. `rg`：内容检索（只读）
4. `web-fetch`：网页抓取（只读，网络域名可配置 allowlist）

#### B. MCP 工具（PRD 首期）

1. `mcp.file-search`（只读）
2. `mcp.calendar-read`（只读）

#### C. 策略分组（注册中心内置）

- `readOnlyTools`
- `writeTools`
- `backgroundSafeTools`
- `agentDisallowedTools`（禁止递归/高风险工具）

> 约束：所有工具在注册时必须声明 `isReadOnly` 与 `isConcurrencySafe`，否则不允许进入 `ToolRegistry`。

### 入参/返回 Schema 适配（Vercel AI SDK）

为降低后续模型切换成本，工具定义建议直接对齐 Vercel AI SDK 的 `tool()` 习惯用法（`parameters` + 结构化 output）：

1. 每个工具都提供 `parameters`（JSON Schema 或 Zod）用于参数验证。
2. 每个工具都提供结构化输出约束（可由 schema 或运行时校验保证），避免“字符串拼接型”不可消费结果。
3. `call()` 返回值必须满足 `outputSchema`，并可被统一序列化为流式工具事件 payload。
4. 所有工具错误统一映射为结构化错误对象（`code/message/details`），禁止仅抛裸字符串。

建议的 Doiy `ToolDef`（示意）：

```ts
type ToolDef<TInput, TOutput> = {
  name: string
  description: string
  parameters: TInput
  outputSchema: TOutput
  isReadOnly: boolean
  isConcurrencySafe: boolean
  checkPermissions: (ctx: ToolPermissionContext, input: TInput) => Promise<void>
  call: (input: TInput, ctx: ToolRuntimeContext) => Promise<TOutput>
}
```

与 Vercel AI SDK 对接建议：

- 在模型调用层将 `ToolDef` 转为 SDK `tools` 描述（名称、描述、input schema）。
- 工具执行结果统一回填为结构化 `tool-result` 数据，再映射到 Doiy 的 `agent.query.tool.*` 事件。
- 本期仅适配 **最新 Vercel AI SDK 的 `streamText` 工具调用**，不做旧版本兼容分支。

## 当前实现进度（2026-04-15）

- 已落地：`streamText + fullStream` 驱动的 Agent Query 流式执行。
- 已落地：只读工具 `read / glob / rg / web_fetch` 及工作区路径约束（`baseCwd + additionalWorkingDirectories`）。
- 已落地：`agent.query.tool.start|delta|complete|error` IPC 事件下发，`agent.query.delta` 纯文本事件保留。
- 已落地：工具事件 `state` 语义，前端可按 `state === 'result'` 消费完整结果。
- 已落地：`additionalWorkingDirectories` 偏好持久化读写能力（PreferenceService）。
- 已落地：Chat 对话路由统一接入 `AgentQueryEngine`，`chat:start-stream` 不再维护独立模型调用链路。

## P3：子代理与隔离执行

- 在 `src/main/services/agent/subagents/` 实现：
  - `AgentRunner`
  - `SubagentContext`
  - `AgentPolicy`（子代理可用工具白名单）
- 支持：
  - cwd override
  - worktree isolation
- 子代理结果回流主 run，统一落日志与状态。

## P4：流式协议补全（含工具事件）

- 统一走单通道：`agent:query-stream-event`
- 生命周期：`start -> update* -> complete`
- 必备归属字段：`traceId`、`jobId`、`streamId`、`seq`、`timestamp`

### 工具事件（本期必须）

在流式事件中新增以下 `kind`：

- `agent.query.tool.start`
- `agent.query.tool.delta`
- `agent.query.tool.complete`
- `agent.query.tool.error`

同时保留纯文本增量事件：

- `agent.query.delta`（纯文本 delta 事件）

建议 payload 字段（v1）：

- `toolCallId`
- `toolName`
- `status`
- `inputPreview`
- `outputPreview`
- `startedAt`
- `finishedAt`
- `error`（可选）

前端基于以上事件构建“工具调用时间线/折叠详情/失败高亮”。

与前端约定（必须遵守）：

1. **不要在 args 没准备好时操作业务逻辑**：仅当工具事件 `state === 'result'` 才消费完整参数/结果。
2. Loading 状态优先渲染 `inputPreview`，用于大参数（如超长 JSON）下的即时反馈与 UX 提升。

补充建议：为前端稳定渲染，`agent.query.tool.*` 事件统一包含以下公共字段：

- `toolCallId`
- `toolName`
- `jobId`
- `streamId`
- `seq`
- `timestamp`

工具事件 payload 的 schema 也建议用 Zod 定义并落在 `src/shared/ipc.ts` 对应类型旁，确保：

1. Main 发送前可校验
2. Preload/Renderer 类型一致
3. 与 Vercel AI SDK tool-result 结构稳定映射

## P5：高级能力开关化接入

- `verification`
- `extract memories`
- `token budget`
- `triggers`

通过 feature flag 或配置启用，避免侵入主执行链路。

---

## IPC 协议协作要求（前后端联合）

该项为实施前置条件：

1. 先做协议评审会议（Main + Preload + Renderer）。
2. 冻结 `AgentStreamEvent` v1 字段与状态机。
3. 约定新增字段仅做向后兼容扩展，不做破坏式替换。
4. `docs/references/ipc-contract.md` 与 `src/shared/ipc.ts` 同步更新并同版本发布。

---

## 数据与审计

- 延续 `agent_runs` / `agent_jobs` / `agent_job_idempotency`。
- 参考 free-code 的可追溯思路，增加工具调用级别审计（可落 `runId + toolCallId + status + duration + errorCode + inputPreview + outputPreview`）。
- 继续写入本地 `wiki/log.md` 作为运行轨迹补充。

失败与重试策略：

- 参考 free-code：工具失败必须事件化上报（不吞错），交由上层编排决定继续/中断。
- Job 级保留现有 retry/backoff；工具调用级不做静默自动重试。

---

## 已确认决策（2026-04-15）

1. 权限模式优先参考 free-code。
2. 工具首期只做只读工具。
3. MCP 首期可纳入（`mcp.file-search`、`mcp.calendar-read`）。
4. 工具分级策略参考 free-code。
5. `additionalWorkingDirectories` 支持持久化恢复。
6. 仅适配最新 Vercel AI SDK `streamText` 工具调用，不兼容旧版本。
7. 仅在 `state === 'result'` 时消费完整工具结果；Loading 期间使用 `inputPreview` 提升 UX。
8. `delta` 作为独立纯文本事件。
9. 审计字段与追溯思路参考 free-code。
10. 失败与重试语义参考 free-code。

---

## 验收标准（DoD）

1. Agent 可在受控工作区内稳定执行工具链。
2. 越界或危险操作可被拦截并返回可展示错误。
3. 子代理可隔离执行并回传结果到主任务。
4. 流式协议支持文本与工具事件，前端可完整展示执行过程。
5. 系统重启后任务恢复、幂等键、防重复提交均可用。
