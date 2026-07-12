# Embedding RAG 解析链路与可观测性落地说明（2026-04-16）

## 目标

本文记录当前代码中“文档解析 -> chunk -> embedding/FTS -> 索引替换 -> 检索问答”的实际落地链路，并补充日志排障入口，便于后续稳定迭代。

> 2026-06-11 更新：查询侧已由聊天页和知识库页共同收敛到 `PipelineRegistry`。知识库模式会经 `KnowledgePipeline -> AgentQueryEngine -> HybridSearchService` 完成 RAG 闭环，并把检索 chunks 注入最终模型 prompt。

## 一、整体链路（当前实现）

```mermaid
flowchart LR
  A[Document upload/update] --> B[scheduleDocumentIngest]
  B --> C[AgentOrchestrator ingest job]
  C --> D[IngestPipelineService]
  D --> E[ChunkingService extract/normalize]
  E --> F[buildChunks]
  F --> G[EmbeddingService embedBatch]
  G --> H[RetrievalRepository replaceDocumentIndex]
  H --> I[document_index_status = ready]
  J[PipelineRegistry] --> N[KnowledgePipeline]
  N --> O[AgentQueryEngine]
  O --> K[HybridSearchService]
  K --> L[VectorSearchService]
  K --> P[FtsSearchService]
  L --> Q[RRF fusion + rerank]
  P --> Q
  Q --> M[top chunks + citations]
  M --> O
```

关键文件：
- `src/main/services/retrieval/index.ts`
- `src/main/services/retrieval/IngestPipelineService.ts`
- `src/main/services/retrieval/ChunkingService.ts`
- `src/main/services/retrieval/EmbeddingService.ts`
- `src/main/services/retrieval/RetrievalRepository.ts`
- `src/main/services/agent/AgentQueryEngine.ts`

## 二、解析与 ingest 细节

### 1) 文档内容提取

`ChunkingService.extractNormalizedText` 按类型处理：
- `pdf`：使用 `pdfjs-dist/legacy/build/pdf.mjs` 逐页抽取文本。
- `note`：读取 Lexical JSON 并转 Markdown 再归一化。
- `md`：直接读取文本并归一化。
- `web`：若是“仅链接占位”内容，标记 `skipped`。

归一化策略：
- 统一换行 `\r\n -> \n`
- 清理 `\u0000`、多空白、多空行
- trim

### 2) content version 与一致性

`content_version = sha256(normalizedText)`，由 `ChunkingService.computeContentVersion` 计算。

`IngestPipelineService` 的守卫逻辑：
- 任务启动后先写 `indexing` 状态。
- 若入参 `targetContentVersion` 与当前内容版本不一致，返回 `stale/superseded`，不覆盖新版本。
- embedding 完成后再次读取文档并重算版本，若变化则标记 `stale`，阻止旧结果落库。

### 3) 整文重建写入

当前采用“按文档整文重建”：
- 重新切 chunk
- 全量 embedding
- 事务内删除旧 `chunks/embeddings` 并写入新索引
- 更新 `document_index_status=ready`

`replaceDocumentIndex` 在单事务中执行原子替换，避免半成品索引暴露。

## 三、检索与可溯源

- Chat 与知识库页的流式 query 入口统一先走 `PipelineRegistry`。
- `default` 模式跳过前置 RAG 注入，但 Agent 仍可按需调用 `knowledge_search` 工具。
- `knowledge` 模式进入 `KnowledgePipeline`，由 `AgentQueryEngine` 调用 `HybridSearchService`。
- `HybridSearchService` 同时使用向量召回与 FTS 召回，通过 RRF 融合候选，再进入 rerank；rerank 失败时回退融合排序。
- 向量候选来自 `chunks + embeddings + document_index_status(ready)`，FTS 候选来自 `chunks_fts`。
- 返回 top chunks，并由 `CitationBuilderService` 生成 citation；`AgentQueryEngine` 会把命中的 chunks 注入最后一条 user message。
- citation 字段最小集：`documentId/documentName/quote/page/paragraph`。
- 知识库页聚焦查询会通过 `mode='focused'` 与 `contextDocumentIds` 限定检索范围。

约束：仅使用检索命中的 chunk 生成引用，不做全文回扫补引用。

## 四、索引状态模型

表：`document_index_status`

状态枚举：
- `pending`
- `indexing`
- `ready`
- `failed`
- `stale`
- `skipped`

恢复策略：
- 启动时 `recoverPendingIndexes` 扫描 `pending/stale/indexing` 与 `content_version != indexed_version` 文档并重入队。

## 五、配置面（Embedding 独立配置）

设置页已分离生成模型与 embedding 模型配置：
- `embeddingBaseUrl`
- `embeddingModel`
- `embeddingApiKey`（安全存储）
- `embeddingDimensions`（可选）

关键文件：
- `src/renderer/src/components/settings/SettingsPage.tsx`
- `src/main/services/preferences/PreferenceService.ts`
- `src/main/services/agent/PiModelResolver.ts`（`resolveEmbeddingConfig`）
- `src/main/ipc/handlers/settings.ts`

失败行为：
- embedding 配置缺失（如 baseUrl/model）会在 ingest 时报错并落 `failed` 状态。

## 六、可观测性（pino 接入点）

当前统一 logger：`src/main/services/logging/LoggerService.ts`
- 开发环境：`pino-pretty`
- 生产环境：JSON logs

已接入模块：
- `chat.stream`：`ChatStreamService`（流式开始、模型请求、失败/取消）
- `agent.query`：`AgentQueryEngine`（查询开始、模型请求、完成/失败）
- `chat.message`：`ChatMessageService`（消息 parts JSON 解析失败）
- `ipc.agent`：`agent` handler（query result payload 非法）
- `retrieval.repo`：`RetrievalRepository`（embedding `vector_json` 解析失败）

建议日志过滤关键字：
- `module=chat.stream`
- `module=agent.query`
- `module=chat.message`
- `module=ipc.agent`
- `module=retrieval.repo`

## 七、PDF 索引失败排查清单

1. 先看索引状态：
- `document_index_status.status`
- `error_message`

2. 再看日志：
- `module=retrieval.repo` 是否有向量 JSON 解析告警
- `module=agent.query`/`chat.stream` 是否有上游失败

3. PDF 常见原因：
- `pdfjs-dist` 解析异常（损坏文件/加密文件）
- 文档提取为空（扫描件无 OCR 文本层）
- embedding 接口失败（baseUrl/key/model/维度不匹配）
- 在 ingest 期间文档内容再次变更触发 `stale`

4. 快速验证：
- 修改 embedding 配置后手动触发重建索引。
- 对同文档执行一次 ingest，确认 `status=ready` 且 `chunk_count > 0`。

## 八、后续增强建议

- 在 `IngestPipelineService` 增加分阶段结构化日志（extract/chunk/embed/replace）。
- 将 ingest 错误分类为标准错误码（配置错误、PDF解析错误、embedding网络错误、版本冲突）。
- 为 PDF 加入“文本层为空”显式错误提示，减少误判。

## 九、删除文档时的索引清理说明

当前“知识库删除文档”走 UI/IPC 正常链路时，会同时清理检索与审计相关数据：

1. `knowledge:delete-document` 成功删除文档后，调用 `RetrievalRepository.deleteDocumentArtifacts(documentId)`。
2. 该方法会删除：
   - `embeddings`
   - `chunks_fts`
   - `chunks`
   - `document_index_status`
   - `citations`
3. 数据库层还存在 `documents -> chunks -> embeddings` 的级联外键约束，作为额外兜底。

注意：
- 如果绕过 IPC，只直接调用 `DocumentService.deleteDocument()`，不会主动删除 `citations`（因为 `citations` 无外键级联约束）。
- 生产/产品侧应统一通过 IPC 删除入口，避免遗留孤儿审计记录。

## 十、引用点击跳转（Chat / Knowledge）

当前引用卡片支持点击后打开原文档，并按 citation 粒度做最佳努力定位：

1. Chat 流与 Knowledge 查询面板都支持点击 citation。
2. 若 citation 带 `documentId`：
   - 打开对应文档标签。
   - 写入 `citationFocus`（`page/paragraph/quote`）。
3. Viewer 侧定位策略：
   - PDF：优先按 `quote` 在文本层匹配，未命中则回退到 `page` 锚点滚动。
   - Markdown：优先按 `quote` 匹配段落，回退到 `paragraph` 序号。
   - Note：按 `quote` 在渲染文本中匹配并滚动。
4. 若 citation 无 `documentId` 但有 `url`（例如外链引用），则打开 Web 标签页。

说明：
- 该能力为“best effort”定位；如果源文档已更新导致文本偏移，仍可能只能跳到页级或接近段落。
- 精确字符级选区回跳需后续引入稳定 offset/range（如 chunk 内 start/end）后再增强。

## 十一、字符级 Range 定位（v2 增强）

当前已在 chunk/citation 链路增加字符级范围字段：

- `startOffset`
- `endOffset`
- `offsetScope`（`document` 或 `region`）

落地规则：

1. ingest 切 chunk 时写入 `chunks.start_offset/end_offset/offset_scope`。
2. citation 透传同样字段到：
   - `agent.query.meta`
   - `chat message citation part`
   - `citations` 审计表
3. 点击引用后，viewer 优先按 offset 定位，再回退 quote/page/paragraph。

当前精度说明：

- PDF：`offsetScope=region`（按 page 文本）支持字符级高亮并滚动到对应范围。
- Markdown/Note：先尝试 offset 切片命中，再回退 quote/paragraph，属于 best effort（受 Markdown/Lexical 渲染差异影响）。
