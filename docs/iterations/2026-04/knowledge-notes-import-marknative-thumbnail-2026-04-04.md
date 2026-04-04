# 知识库导入笔记与 Markdown 缩略图渲染优化（2026-04-04）

## 本次目标

1. 知识库页右上角导入入口支持下拉菜单。
2. 新增“导入笔记”能力，支持多选批量导入到当前文件夹。
3. 将 Markdown 缩略图生成从简化 canvas 文本绘制升级为 Marknative 渲染，提升清晰度。
4. 修复导入笔记路径未触发缩略图生成的问题。

---

## 功能改动

### 1) Toolbar 导入入口升级为下拉

文件：`src/renderer/src/components/knowledge/KnowledgeToolbar.tsx`

- 原“上传文件”图标按钮改为“导入”下拉。
- 菜单项：
  - 导入文件（复用原 `uploadDocuments`）
  - 导入笔记（打开多选弹窗）

### 2) 导入笔记弹窗（支持多选）

文件：`src/renderer/src/components/knowledge/KnowledgeToolbar.tsx`

- 打开弹窗时调用 `useNotesStore.loadNotes()` 拉取笔记。
- 支持：
  - 单条勾选
  - 全选
  - 清空
- 批量导入策略：受限并发（上限 3），逐条调用 `createDocumentFromText`。
- 导入结果提供成功/失败汇总提示。

### 3) KnowledgeModal 可复用能力增强

文件：`src/renderer/src/components/knowledge/KnowledgeModal.tsx`

在保持原输入确认能力兼容的基础上，新增：

- `content`：自定义内容插槽（用于列表/多选等场景）
- `confirmDisabled`
- `confirmLoading`
- `maxWidthClassName`

并统一 danger 视觉 token 使用。

### 4) 笔记导入后缩略图补齐入队

文件：`src/main/services/knowledge/DocumentService.ts`

- `createDocumentFromText(...)` 在写入文档后补充：
  - `addThumbnailToQueue(id)`

修复之前“导入笔记文档一直 pending、无预览图”的问题。

---

## Markdown 缩略图方案调整（Marknative）

### 1) 依赖接入

文件：`package.json`

- 新增依赖：
  - `marknative`
  - `skia-canvas`
- 在 `pnpm.onlyBuiltDependencies` 增加 `skia-canvas`，避免安装时脚本被忽略导致原生模块缺失。

### 2) 生成逻辑替换

文件：`src/main/services/thumbnail/ThumbnailService.ts`

- `generateMdThumbnail(...)` 改为调用 `marknative.renderMarkdown`：
  - `format: 'png'`
  - `singlePage: true`
  - 自定义轻量主题（背景/文字/排版）
- 输出使用第一页 PNG 写入缩略图路径。

### 3) 与卡片容器尺寸适配（16:10）

文件：`src/main/services/thumbnail/ThumbnailService.ts`

- Markdown 渲染页尺寸调整为 `960x600`，与知识库卡片缩略图容器比例（`aspect-[16/10]`）一致。
- 通过主题中的 margin / typography / block spacing 下调内容密度，避免首行被过度放大导致“只看到一个字”。
- 目标是：在容器 `object-cover` 展示下，首屏能稳定看到有效文本区块而非单字符局部。


### 4) 已知注意事项（skia-canvas 原生模块）

若出现错误：

- `marknative requires skia-canvas ... Cannot find module '../v8'`

说明 `skia-canvas` 原生产物未正确安装。可执行：

```bash
pnpm rebuild skia-canvas
```

并确保 `package.json` 中已允许 `skia-canvas` 构建脚本。

---

## UI 细节修正

### 1) Notes 右键菜单视觉降噪

文件：`src/renderer/src/components/notes/NotesSidebar.tsx`

- 移除菜单层 `backdrop-blur/backdrop-saturate`，减少重叠和脏感。

### 2) 知识库文档右键菜单移除“创建笔记”

文件：`src/renderer/src/components/knowledge/KnowledgeGrid.tsx`

- 按产品调整，移除文档卡片右键中的“创建笔记”入口。

---

## 验证清单

1. 知识库右上导入下拉可见“导入文件/导入笔记”。
2. 导入笔记弹窗支持多选、全选、清空，确认后可批量导入。
3. 导入结果提示正确（成功/失败统计）。
4. 导入笔记后文档缩略图状态从 `pending -> generating -> ready/failed` 正常流转。
5. Markdown 缩略图不再是旧的简化文字占位效果，清晰度明显提升。
6. Markdown 缩略图在知识库卡片 `16:10` 容器中显示正常，不出现仅局部字符可见的问题。
7. `pnpm typecheck` 通过。

---

## 本次未改动

- 未新增或修改 IPC 协议（本轮都复用现有通道）。
- PDF 缩略图生成链路保持不变。

---

## 补充修复（2026-04-04）：缩略图空白与宽度对齐

### 问题

- 不同类型缩略图输出尺寸不统一，卡片端展示策略又区分 `md` 与其他类型（`contain` vs `cover`），容易出现缩放不一致，表现为空白感/内容过小。

### 修复

文件：`src/main/services/thumbnail/ThumbnailService.ts`

- 新增统一尺寸常量：
  - `THUMBNAIL_WIDTH = 960`
  - `THUMBNAIL_HEIGHT = 600`
- Markdown 缩略图继续按 `960x600` 输出（marknative page size）。
- PDF 缩略图改为两步：
  1. 先按原逻辑渲染第一页到 source canvas；
  2. 再居中绘制到固定 `960x600` 目标画布并输出，确保最终尺寸统一。

文件：`src/renderer/src/components/knowledge/KnowledgeCard.tsx`

- 统一图片展示策略为：`object-cover object-center`（所有文档类型一致）。
- 移除 `md` 专用 `object-contain + p-2`，避免宽度利用不足与视觉空白。

### 结果

- 所有缩略图（pdf/md/note）输出尺寸统一为 `960x600`（16:10）。
- 卡片容器（`aspect-[16/10]`）与缩略图宽高比完全对齐，缩放行为一致，空白问题明显缓解。
