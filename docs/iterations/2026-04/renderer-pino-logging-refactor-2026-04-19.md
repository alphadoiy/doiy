# Renderer 日志改造：pino 重构（2026-04-19）

## 目标

将渲染进程日志从零散的 `console.*` 调用统一到 `pino`，形成结构化日志输出，并保留按模块分域的调用方式。

## 变更内容

1. 将 `src/renderer/src/lib/logger.ts` 从 console 包装器重构为真实 `pino` 实现。
2. 保留现有 `getLogger(module)` API，内部通过 `rootLogger.child({ module })` 生成模块 logger。
3. 保留 `setLogLevel(level)`，直接映射到 `pino` 的运行时级别设置。
4. 将渲染层残留 `console.log/info/warn/error/debug` 全部迁移为 `getLogger(...).<level>()` 调用。

## 影响范围

- `src/renderer/src/lib/logger.ts`
- `src/renderer/src/store/useWindowStore.ts`
- `src/renderer/src/store/useTabStore.ts`
- `src/renderer/src/store/useKnowledgeActionsStore.ts`
- `src/renderer/src/store/useChatStore.ts`
- `src/renderer/src/components/ui/ErrorBoundary.tsx`
- `src/renderer/src/components/document-viewer/SelectionPopover.tsx`
- `src/renderer/src/components/document-viewer/PdfViewer.tsx`
- `src/renderer/src/components/knowledge/KnowledgeGrid.tsx`

## 结果

渲染进程日志已统一为 `pino` 结构化输出，后续可直接接入日志聚合与检索流程，无需再依赖裸 `console`。
