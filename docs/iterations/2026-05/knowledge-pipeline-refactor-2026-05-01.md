# Knowledge 全链路重构（全栈）

**日期**：2026-05-01  
**范围**：Main + Preload + Renderer

## 本次目标

- 用单一推送通道 `knowledge:document-pipeline-changed` 统一索引/Wiki/缩略图状态。
- 渲染层合并知识库三份 store（data/navigation/ui）为 `useKnowledgeStore`。
- 引入 `folderSessionMachine` 统一编排 boot / 导航 / 上传 / 实时推送。
- 删除 `knowledgeIndexWorkflowMachine` 与 `documentCardPipelineMachine`，卡片状态改为纯函数 selector。

## 关键改动

### 1) 主进程推送汇聚

- 新增 [`src/main/services/knowledge/DocumentPipelineService.ts`](../../../src/main/services/knowledge/DocumentPipelineService.ts)
  - `notifyDocumentPipelineChanged({ documentId, folderId?, index?, wiki?, thumbnail? })`
  - 内部统一 `broadcastToRenderers(IPC_CHANNELS.knowledgeDocumentPipelineChanged, payload)`

- 改造状态写入处：
  - [`RetrievalRepository.upsertIndexStatus`](../../../src/main/services/retrieval/RetrievalRepository.ts) -> 改为推送 `index`
  - [`WikiStatusRepository.setStatus`](../../../src/main/services/wiki/WikiStatusRepository.ts) -> 改为推送 `wiki`
  - [`ThumbnailService.generateThumbnail`](../../../src/main/services/thumbnail/ThumbnailService.ts) -> 推送 `thumbnail`，并补齐 `generating` 阶段

- 删除旧推送通道：
  - `knowledge:document-index-status-changed`
  - `knowledge:document-wiki-status-changed`
  - `thumbnail:status-changed`

### 2) Shared / Preload IPC

- [`src/shared/ipc.ts`](../../../src/shared/ipc.ts)
  - 新增 `DocumentPipelineChangedPayload`
  - `WorkbenchApi` 新增 `onDocumentPipelineChanged`
  - 移除 `onDocumentIndexStatusChanged` / `onDocumentWikiStatusChanged` / `onThumbnailStatusChanged`

- [`src/preload/index.ts`](../../../src/preload/index.ts)
  - 暴露 `onDocumentPipelineChanged`
  - 移除旧三种订阅实现

### 3) 渲染层状态与编排

- 新增 [`src/renderer/src/store/useKnowledgeStore.ts`](../../../src/renderer/src/store/useKnowledgeStore.ts)
  - 合并原 `useKnowledgeDataStore` / `useKnowledgeNavigationStore` / `useKnowledgeUIStore`
  - 引入 `pipelineStatusMap` 与 `pendingUploadByDocumentId`

- 新增 [`src/renderer/src/store/folderSessionMachine.ts`](../../../src/renderer/src/store/folderSessionMachine.ts)
  - 统一 `BOOT`、`NAVIGATE`、`GO_BACK`、`GO_FORWARD`、`START_UPLOAD`、`PIPELINE_PUSH`
  - 上传进入 `uploadSettling`，等待索引推送收敛

- 新增 [`src/renderer/src/store/documentPipelineSelectors.ts`](../../../src/renderer/src/store/documentPipelineSelectors.ts)
  - `getEmbeddingBadge` / `getWikiBadge` / `isPipelineBusy`

- 重写 [`useKnowledgeActionsStore`](../../../src/renderer/src/store/useKnowledgeActionsStore.ts)
  - 读写统一走 `useKnowledgeStore`
  - 增加 `bindFolderSessionSend`
  - 订阅改为 `subscribePipelineUpdates`

- 重写 [`KnowledgeGrid`](../../../src/renderer/src/components/knowledge/KnowledgeGrid.tsx)
  - 不再手动订阅 index/wiki/thumbnail
  - 仅使用 `folderSessionMachine` 启动与路由事件

- 重写 [`KnowledgeCard`](../../../src/renderer/src/components/knowledge/KnowledgeCard.tsx)
  - 删除 per-card machine
  - 从 `pipelineStatusMap` + selector 计算角标/忙碌态

### 4) 删除遗留文件

- `src/renderer/src/store/useKnowledgeDataStore.ts`
- `src/renderer/src/store/useKnowledgeNavigationStore.ts`
- `src/renderer/src/store/useKnowledgeUIStore.ts`
- `src/renderer/src/store/knowledgeIndexWorkflowMachine.ts`
- `src/renderer/src/store/documentCardPipelineMachine.ts`

## 兼容策略

- 本次采用**一次性切换**，不保留旧推送通道兼容层。
