# Wiki / Embedding 双链路状态角标与右键重试（2026-05-01）

## 背景

文档存在两条独立管线：

- **Embedding（检索索引）**：已有 `document_index_status` 与 `knowledge:document-index-status-changed` 推送；失败时卡片角标缺少详细错误与右键重试。
- **Wiki（编译）**：`WikiCompilerService` 将模型错误吞为 `WikiTaskResult.status === 'skipped'`，agent job 仍为 succeeded，渲染层此前无法感知失败。

## 实现概要

1. **SQLite `wiki_source_status`**（迁移 `user_version = 14`）：`source_id`、`status`、`error_code`、`error_message`、`updated_at`，外键到 `documents`。
2. **`WikiStatusRepository`**：读写状态并广播 `knowledge:document-wiki-status-changed`（广播模式对齐 `RetrievalRepository` 的 index 推送）。
3. **`WikiCompilerService` / `WikiSchedulerService`**：入队与编译各阶段写入 `compiling` / `succeeded` / `failed`（含错误码与消息）。
4. **IPC**：`knowledge:get-document-wiki-status`、`knowledge:retry-wiki-compile`、`knowledge:retry-document-ingest`；`list-documents` / `list-documents-for-note` 响应附带 `indexStatusByDocumentId` 与 `wikiStatusByDocumentId`，减少首屏 N+1。
5. **Renderer**：`useKnowledgeDataStore.documentWikiStatusMap`；`KnowledgeCard` 左上 embedding 角标失败时展示 `errorMessage` tooltip；右上 Wiki 失败时 `BookX` 角标；`KnowledgeGrid` 右键在对应链路失败时显示「重新生成 Wiki」「重新索引」。

## 相关文件

- 主进程：`WikiStatusRepository.ts`、`WikiCompilerService.ts`、`WikiSchedulerService.ts`、`handlers/knowledge.ts`、`DatabaseService.ts`、`RetrievalRepository.ts`、`channels.ts`
- 共享 / 预加载：`shared/ipc.ts`、`preload/index.ts`
- 渲染：`useKnowledgeDataStore.ts`、`useKnowledgeActionsStore.ts`、`KnowledgeCard.tsx`、`KnowledgeGrid.tsx`

## 验证建议

- Wiki 429 / 配额错误：右上 `BookX`、hover 含错误信息、右键「重新生成 Wiki」。
- 索引失败：左上 `AlertTriangle`、hover 含 `errorMessage`、右键「重新索引」。
- 两路同时失败：两角标并存，两项菜单均可点。
