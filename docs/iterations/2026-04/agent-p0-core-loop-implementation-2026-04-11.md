# Agent P0 核心闭环实现记录（2026-04-11）

## 本次目标

将 Agent 从“可调用骨架”提升到“可用最小闭环”，覆盖：

1. `agent_jobs` 持久化与重启恢复；
2. `agent:query` 从占位回答升级为真实检索结果；
3. `runId` 统一为 run logger 权威来源；
4. renderer 通过 zustand store 接入 query 与任务事件。

## 代码变更摘要

### 1) Main：任务持久化与恢复

- `src/main/services/database/DatabaseService.ts`
  - 新增 migration V6：为 `agent_jobs` 增补 `run_id`、`started_at`、`finished_at` 字段与索引。

- `src/main/services/agent/AgentOrchestrator.ts`
  - 增加 `recoverPersistedJobs()`：
    - 启动时将 `running/retrying` 任务置回 `queued`；
    - 加载历史任务快照回灌到 `AgentJobQueue`；
    - 中断的 `agent_runs` 标记为 `AGENT_RUN_INTERRUPTED`。
  - 在队列状态变更时落库 `agent_jobs` 快照（upsert）。
  - direct query 走 run 生命周期（start/finish/log），不再绕过 run logger。

- `src/main/services/agent/AgentRunLogger.ts`
  - 新增 `markRunningRunsInterrupted()`，用于启动恢复时收口异常中断 run。

- `src/main/services/agent/index.ts`
  - 初始化顺序调整：创建 orchestrator 后先执行 `recoverPersistedJobs()`，再启动 scheduler。

### 2) Main：Query 最小可用检索

- `src/main/services/agent/AgentQueryEngine.ts`
  - `execute(request, runId)` 使用外部 canonical `runId`。
  - 文档检索路径：
    - focused：优先 `contextDocumentIds`；
    - global：全库文档上限采样。
  - 内容抽取：
    - md/web/note：段落切块（note 通过 `lexicalJsonToMarkdown`）；
    - pdf：前 N 页文本提取（复用 `pdfjs-dist` 方案）。
  - 轻量词匹配打分，返回 top-k citation（含 `page/paragraph/quote`）。
  - top citation 写入 `citations` 表（`answer_run_id=runId`）。

### 3) Renderer：store 接入与页面消费

- 新增 `src/renderer/src/store/useAgentStore.ts`
  - 封装 `query/startJob/cancelJob/syncJobs/subscribeEvents` action。
  - 维护 `jobs/logsByJobId/latestQueryResult/isQuerying/error`。

- `src/renderer/src/store/index.ts`
  - 导出 `useAgentStore`。

- `src/renderer/src/store/useKnowledgeActionsStore.ts`
  - `submitQuery` 改为调用 `useAgentStore.query(...)`，不再 console stub。

- `src/renderer/src/App.tsx`
  - App 层统一订阅 Agent 事件并拉取初始 jobs。

- `src/renderer/src/components/knowledge/KnowledgePage.tsx`
  - 增加最小 Agent 状态展示区：`querying/status/error/latest answer/citations`。

## 当前语义与取舍

1. **恢复策略**：P0 采用 at-least-once，重启后回放 queued 与中断任务；幂等控制留待后续阶段。
2. **查询策略**：P0 为轻量 lexical retrieval，不包含模型网关推理，不等价于最终 Hybrid Search。
3. **runId 语义**：统一由 `AgentRunLogger.startRun()` 生成，贯穿 query 结果、run 审计与 citation 关联。

## 后续建议（P1）

1. 引入 `AgentJobRepo/AgentRunRepo`，从 orchestrator 抽离 SQL；
2. 引入 retry/backoff 与幂等键；
3. 接入 BM25+向量混合检索；
4. 接入模型网关与 token budget。
