# 知识库双链路（索引/embedding + Wiki）XState 与卡片 UI

**日期**：2026-05-01

## 目标

- 文件夹内索引与 Wiki 的 IPC 推送由同一台 XState 机过滤后写入 Zustand，避免 Grid 内两套逻辑分叉。
- 每张文档卡片使用并行状态机，显式映射 embedding 与 Wiki 生命周期；左上展示索引/嵌入态，右上展示 Wiki 全态（含 compiling / succeeded）。
- 上传后至首条索引推送前，用 `uploadProcessingByDocumentId` 提供 per-doc loading；索引推送后由机内 action 清除对应 id。

## 改动文件

| 文件 | 说明 |
|------|------|
| [`src/renderer/src/store/knowledgeIndexWorkflowMachine.ts`](../../../src/renderer/src/store/knowledgeIndexWorkflowMachine.ts) | 新增 `WIKI_STATUS_PUSH`、`upsertDocumentWikiStatus`；索引推送成功后 `clearUploadProcessingForDocument` |
| [`src/renderer/src/store/documentCardPipelineMachine.ts`](../../../src/renderer/src/store/documentCardPipelineMachine.ts) | 新建 parallel 机 + `selectDocumentPipelineIsBusy` |
| [`src/renderer/src/store/useKnowledgeDataStore.ts`](../../../src/renderer/src/store/useKnowledgeDataStore.ts) | `uploadProcessingByDocumentId` |
| [`src/renderer/src/store/useKnowledgeActionsStore.ts`](../../../src/renderer/src/store/useKnowledgeActionsStore.ts) | 上传成功后标记 processing；`loadDocuments` 合并后按已有索引行清理；导航/清空列表时重置 processing |
| [`src/renderer/src/components/knowledge/KnowledgeGrid.tsx`](../../../src/renderer/src/components/knowledge/KnowledgeGrid.tsx) | Wiki 订阅改为 `send({ type: 'WIKI_STATUS_PUSH', ... })` |
| [`src/renderer/src/components/knowledge/KnowledgeCard.tsx`](../../../src/renderer/src/components/knowledge/KnowledgeCard.tsx) | `useMachine(documentCardPipelineMachine)` + `SYNC`；角标与 busy ring |

## IPC 契约

无变更；`uploadProcessingByDocumentId` 仅渲染进程内存状态。
