# 知识库网页链接导入（含 Twitter 接口预留）迭代记录

- 日期：2026-04-06
- 目标：新增“导入网页链接”能力；Twitter/X 链接做专门分流并仅预留接口；网页卡片维持既有样式，预览先占位，底部信息展示类型与添加时间。

## 本次改动

### 1) IPC 与类型
- 扩展 `SupportedFileType` 支持 `web`：`src/shared/ipc.ts`
- 新增 API：
  - `createDocumentFromWebLink(folderId, url)`
  - `prepareTwitterImport(url)`（预留）
  - `openWebDocument(documentId)`
- 新增 IPC 通道：`src/main/ipc/channels.ts`
  - `knowledge:create-document-from-web-link`
  - `knowledge:prepare-twitter-import`
  - `knowledge:open-web-document`
- preload 暴露对应方法：`src/preload/index.ts`
- main handler 新增 payload 与处理逻辑：`src/main/ipc/handlers/knowledge.ts`

### 2) 知识服务
- `DocumentService` 新增：
  - URL 分类与 Twitter/X 识别
  - `prepareTwitterImport` 预留返回：`{ supported: false, reason: 'NOT_IMPLEMENTED' }`
  - `createDocumentFromWebLink`：
    - 非 Twitter：创建 `web` 类型文档，内容先写链接占位
    - Twitter/X：进入预留分支（当前未实现）
  - `openWebDocument`：
    - 从网页占位 Markdown 中提取真实 URL
    - 返回 URL 给渲染层，由应用内 WebTab 打开
- `MIME_TYPES` 增加 `web -> text/markdown`
- 服务导出补充：`src/main/services/knowledge/index.ts`

### 3) Renderer 接入
- store 新增 action：
  - `createDocumentFromWebLink`
  - `openWebDocument`
  - 文件：`src/renderer/src/store/useKnowledgeActionsStore.ts`
- 工具栏“导入”菜单新增“导入网页链接”，复用 `KnowledgeModal` 输入 URL
  - 文件：`src/renderer/src/components/knowledge/KnowledgeToolbar.tsx`
- 知识卡片点击行为调整：
  - `web` 类型在应用内新开标签页打开真实网页
  - 其他类型继续在应用内打开
  - 文件：`src/renderer/src/components/knowledge/KnowledgeGrid.tsx`

### 4) 卡片展示
- `KnowledgeCard` 增加 `web` 标签（“网页”）
- 文档卡片底部 meta 对 `web` 改为显示 `createdAt`（添加时间），其余类型保持显示文件大小
- 文件：`src/renderer/src/components/knowledge/KnowledgeCard.tsx`

### 5) 兼容修正
- viewer store 的 `FileType` 增加 `web`，避免类型不兼容
  - 文件：`src/renderer/src/store/useDocumentViewerStore.ts`
- 缩略图服务允许 `web` 复用 markdown 缩略图流程
  - 文件：`src/main/services/thumbnail/ThumbnailService.ts`

### 6) 应用内 WebTab
- Tabs 增加 `viewerUrl` 字段，用于标记网页标签页。
- `useTabStore` 新增 `openWebLinkInTab(url, title)`，支持按 URL 复用已有标签页。
- `App.tsx` 内容区新增 `WebViewer` 渲染分支；网页标签页不显示额外顶栏 URL。
- 文件：
  - `src/shared/ipc.ts`
  - `src/main/services/tabs/TabService.ts`
  - `src/renderer/src/store/useTabStore.ts`
  - `src/renderer/src/App.tsx`
  - `src/renderer/src/components/document-viewer/WebViewer.tsx`

## 结果说明
- 已支持在知识库中导入普通网页链接。
- 点击网页卡片时会在应用内新开标签页展示真实 URL，而不是仅打开占位文档。
- Twitter/X 链接已分流到预留接口，当前明确提示“暂未支持”。
- 网页卡片样式与现有卡片保持一致，预览先占位，底部可显示类型与添加时间。

## 验证
- 已执行：`pnpm typecheck`（通过）
- 建议手测：
  1. 导入普通网页链接，验证卡片生成与展示。
  2. 点击网页卡片，验证应用内新标签页打开真实网页且不创建文档 viewer tab。
  3. 同一网页重复打开，验证复用已有 WebTab（不重复创建）。
  4. 导入 Twitter/X 链接，验证预留提示且不产生异常。
  5. 回归导入文件/导入笔记/拖拽上传。
