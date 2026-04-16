# 知识库网页缩略图快照支持（2026-04-16）

## 背景

知识库 `web` 类型文档此前仅保存链接占位 Markdown，卡片缩略图展示为占位效果，缺少网页内容识别度。

## 本次改动

### 1) Web 缩略图改为优先抓取网页快照

- 文件：`src/main/services/thumbnail/ThumbnailService.ts`
- 新增 `generateWebThumbnail` 逻辑：
  - 从 `web` 文档的 Markdown 内容中提取 URL
  - 使用隐藏 `BrowserWindow` 加载网页并 `capturePage`
  - 用 `sharp` 统一裁剪到 `THUMBNAIL_CONFIG` 尺寸，保证卡片比例一致
  - 限时加载与抓图，避免任务长时间阻塞
- 新增失败回退策略：
  - 网页加载/抓图失败时，回退为基于占位 Markdown 的文本缩略图，避免空白卡片

### 2) Web 文档创建后接入缩略图队列

- 文件：`src/main/services/knowledge/DocumentService.ts`
- `createDocumentFromWebLink` 在写入文档后调用 `addThumbnailToQueue(id)`，确保网页文档会触发异步缩略图生成流程。

### 3) 启动时补偿历史 pending 缩略图

- 文件：
  - `src/main/services/thumbnail/ThumbnailService.ts`
  - `src/main/services/thumbnail/index.ts`
  - `src/main/index.ts`
- 新增 `enqueuePendingThumbnails()`，在应用启动后扫描 `thumbnail_status IS NULL / pending` 的文档并重新入队，避免历史网页卡片长期停留占位。

## 结果

- 新导入网页链接的卡片会优先显示网页快照缩略图。
- 当站点防抓取、超时或加载异常时，仍可回退展示文本缩略图，不影响卡片可用性。
- 历史 `pending` 文档会在启动后自动补偿生成，不需要手动重建文档。
