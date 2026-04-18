# 统一文档解析架构（Web: Markdown 协商 + Trafilatura Fallback）

更新时间：2026-04-18

## 1. 目标

将当前分散在 `ChunkingService` 中的“按类型解析”收敛为统一解析链路，满足：

1. 解析架构清晰（输入/输出契约统一）。
2. 可扩展（新增文档类型时只加插件，不改主流程）。
3. 与现有 RAG ingest 无缝衔接（chunk/embed/index 流程尽量不动）。

---

## 2. 当前链路（As-Is）

当前入口与主链路：

1. 文档创建/上传：`knowledge.ts` -> `DocumentService`
2. 调度 ingest：`scheduleDocumentIngest`
3. 执行 ingest：`IngestPipelineService.ingestDocument`
4. 解析文本：`ChunkingService.extractNormalizedText(document)`
5. 切块：`ChunkingService.buildChunks`
6. 向量化：`EmbeddingService.embedBatch`
7. 索引替换：`RetrievalRepository.replaceDocumentIndex`

Web 调度的实现约束（已落地）：

1. `web` 类型在 `scheduleDocumentIngest` 阶段跳过 `contentVersion` 预取。
2. 避免在调度阶段触发网页抓取，减少重复网络请求与队列延迟。

当前类型解析位置：

1. `pdf`：`ChunkingService.readPdfRegions`
2. `md/note`：`extractNormalizedText` 内分支处理
3. `web`：目前多数是“链接占位文档”，被识别为 `WEB_PLACEHOLDER_NOT_INDEXABLE` 并 `skipped`

结论：链路已闭环，但“类型分支耦合在单文件中”，扩展新类型会持续增加条件分支。

---

## 3. 目标链路（To-Be）

统一为 7 个阶段，任何文档类型都走同一主干：

1. `Source Resolve`：定位原始输入（文件路径、URL、note 内容等）。
2. `Extract`：提取原始文本/Markdown。
3. `Normalize`：统一清洗规则（空白、换行、无效字符）。
4. `Regionize`：输出结构化区域（page/section）。
5. `Chunk`：按统一策略切块。
6. `Embed`：向量化。
7. `Persist`：原子替换索引与状态更新。

其中 `1~4` 归入新的“解析层（Parser Layer）”，`5~7` 延用现有 retrieval 层能力。

---

## 4. 统一契约（核心）

建议新增统一接口（示意）：

```ts
type DocumentParser = {
  supports(input: ParseInput): boolean
  parse(input: ParseInput): Promise<ParseResult>
}

type ParseInput = {
  documentId: string
  fileType: 'pdf' | 'md' | 'note' | 'web' | string
  source: {
    filePath?: string
    url?: string
    text?: string
  }
  options?: {
    strictMarkdownNegotiation?: boolean
    allowWebFallback?: boolean
    allowWebLiveFetch?: boolean
  }
}

type ParseResult = {
  text: string
  regions: RegionText[]
  skipped: boolean
  skipReason?: string
  metadata?: Record<string, unknown>
}
```

`IngestPipelineService` 只依赖 `ParseResult`，不关心具体类型细节。

---

## 5. Web 解析统一策略（Markdown 协商 + Trafilatura Fallback）

Web 类型建议采用两段式解析：

1. `MarkdownNegotiationParser`
   - 请求头：`Accept: text/markdown`
   - 成功条件：响应 `Content-Type` 为 markdown（白名单）
   - 成功则直接返回 markdown 内容

2. `TrafilaturaFallbackParser`
   - 协商失败后调用 Python `trafilatura` 提取正文并输出 markdown
   - 保持轻依赖，不引入浏览器运行时
   - fallback 失败时返回标准错误码

3. ingest 过程中对 `web` 类型跳过“第二次源内容重读校验”
   - 减少重复抓取与日志噪音
   - 防止一次 ingest 内重复触发 negotiation/fallback

建议错误码：

1. `ERR_MARKDOWN_NEGOTIATION_FAILED`
2. `ERR_WEB_FALLBACK_PARSE_FAILED`
3. `ERR_WEB_CONTENT_EMPTY`
4. `ERR_WEB_PARSE_TIMEOUT`

---

## 6. 设计模式落地（增强扩展性）

统一解析层建议采用“轻量组合”模式，避免过度设计：

1. `Strategy`（核心）
   - 每个文档类型一个策略实现：
     - `PdfParser`
     - `MarkdownFileParser`
     - `NoteParser`
     - `WebParser`
   - 目标：新增类型时仅新增类，不修改主流程。

2. `Factory + Registry`
   - `DocumentParserRegistry` 负责注册/查找 parser。
   - `IngestPipelineService` 不再感知 `if (fileType === ...)`，仅通过 registry 获取 parser。
   - 目标：降低类型分支耦合，支持按模块增量注册。

3. `Chain of Responsibility`（Web 专用，可选）
   - 当前 `WebParser` 采用双节点责任链：
     - `WebMarkdownNegotiationParser` -> `WebTrafilaturaParser` -> 失败
   - 后续如需扩展解析节点（如特定站点适配），可按责任链追加而不影响主流程。

4. `Template Method`
   - 抽象 `BaseParser` 固化共性流程：
     - `resolveSource() -> extract() -> normalize() -> regionize() -> validate()`
   - 各 parser 只覆写差异化步骤。
   - 目标：减少重复代码和“每种 parser 行为不一致”的风险。

5. `Adapter`
   - `WebTrafilaturaParser` 通过 runner 适配 Python 脚本结果到统一接口。
   - 目标：避免业务层直接耦合 Python CLI 细节。

设计模式与当前代码映射建议：

1. `Strategy/Factory`：`src/main/services/parsing/DocumentParserRegistry.ts`
2. `Template Method`：`src/main/services/parsing/parsers/BaseParser.ts`
3. `Chain`：`src/main/services/parsing/parsers/WebParser.ts`
4. `Adapter`：`src/main/services/parsing/parsers/WebTrafilaturaParser.ts`

---

## 7. 模块拆分建议（最小侵入）

### 7.1 新增目录

`src/main/services/parsing/`

建议结构：

1. `DocumentParserRegistry.ts`
2. `types.ts`
3. `normalizers/TextNormalizer.ts`
4. `parsers/MarkdownFileParser.ts`
5. `parsers/NoteParser.ts`
6. `parsers/PdfParser.ts`
7. `parsers/WebMarkdownNegotiationParser.ts`
8. `parsers/WebTrafilaturaParser.ts`
9. `runners/TrafilaturaRunner.ts`
10. `parsers/WebParser.ts`（协商 + fallback）

### 7.2 现有模块改造

1. `ChunkingService`
   - 从“按类型解析”改为“消费 `ParseResult` + 专注切块”。
2. `IngestPipelineService`
   - 解析入口改为调用 `DocumentParserRegistry.parse(...)`。
3. `DocumentService`
   - 为 `web` 文档增加“抓取后回填内容”能力（更新文档内容与元数据）。
4. `AgentOrchestrator`（可选）
   - 增加 `web_fetch` 任务类型，用于异步抓取网页并回填，再触发 ingest。

---

## 8. 新增文档类型的标准步骤

以“新增 `docx`”为例，仅需：

1. 新建 `DocxParser`，实现 `DocumentParser`。
2. 在 `DocumentParserRegistry` 注册。
3. 补充错误码与单测。

无需改动：

1. `IngestPipelineService` 主流程。
2. 向量化与索引逻辑。
3. 查询与引用逻辑。

---

## 9. 迁移计划（建议）

### Phase 1（低风险重构）

1. 抽出 `parsing` 目录与统一接口。
2. 先迁移 `md/note/pdf` parser，行为保持一致。
3. 保持 `buildChunks`、`embed`、`replaceDocumentIndex` 不变。

### Phase 2（接入网页真实解析）

1. 实现 `WebMarkdownNegotiationParser`。
2. 接入 `WebTrafilaturaParser` 作为 fallback。
3. `web` 文档从“占位可跳过”升级为“协商或 fallback 成功则可索引”。

### Phase 3（可观测性与治理）

1. 增加 parse 阶段日志：`module=parsing.*`
2. 增加解析指标：成功率、平均耗时、fallback 比例、失败码分布。
3. 增加站点黑白名单与超时/重试策略配置。

---

## 10. 与现有职责边界对齐

职责归属保持不变：

1. `services/knowledge/*`：文档元数据与内容持久化
2. `services/parsing/*`：文档解析与结构化文本产出（新增）
3. `services/retrieval/*`：切块、向量化、检索与索引
4. `services/agent/*`：任务调度与后台编排

这样可以把“解析能力”从检索实现细节里解耦，形成稳定的可扩展层。
