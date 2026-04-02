# 文档预览器功能实现记录

**日期**：2026-04-02  
**功能**：用户点击知识库文档后在新 Tab 页预览完整内容，支持文本选中和悬浮菜单交互

---

## 实现概述

### 核心功能

1. **PDF 渲染**：使用 `pdfjs-dist` 进行 Canvas 渲染 + 文本层叠加，支持缩放和文本选中
2. **Markdown 渲染**：使用 `react-markdown` + `remark-gfm` 进行格式化显示
3. **Tab 页集成**：点击文档在新 Tab 页打开，已打开的文档复用现有 Tab
4. **选中悬浮菜单**：选中文本后出现浮动菜单（解释/翻译/总结/复制），目前为占位逻辑

### 技术选型

| 功能 | 库 | 版本 | 说明 |
|------|-----|------|------|
| PDF 渲染 | pdfjs-dist | ^5.6.205 | 已有依赖，Canvas + TextLayer |
| Markdown | react-markdown | ^10.1.0 | 新安装 |
| GFM 扩展 | remark-gfm | ^4.0.1 | 新安装（表格、任务列表等）|

---

## 新增/修改文件

### 新增文件

```
src/renderer/src/
├── store/
│   └── useDocumentViewerStore.ts    # 预览状态管理
├── components/
│   └── document-viewer/
│       ├── index.ts                  # 模块导出
│       ├── DocumentViewer.tsx        # 统一入口组件
│       ├── PdfViewer.tsx             # PDF 渲染组件
│       ├── MarkdownViewer.tsx        # Markdown 渲染组件
│       ├── SelectionPopover.tsx      # 选中悬浮菜单
│       └── document-viewer.css       # 最小 CSS（文本层、滚动条）
```

### 修改文件

| 文件 | 修改内容 |
|------|----------|
| `src/main/services/knowledge/DocumentService.ts` | 添加 `readDocumentContent()` 函数 |
| `src/main/services/knowledge/index.ts` | 导出新函数 |
| `src/main/ipc/channels.ts` | 添加 `knowledgeReadDocumentContent` 通道 |
| `src/main/ipc/handlers/knowledge.ts` | 注册读取内容 handler |
| `src/preload/index.ts` | 暴露 `readDocumentContent` API |
| `src/types/electron.d.ts` | 添加类型声明 |
| `src/renderer/src/store/useTabStore.ts` | 添加 `viewerDocId` 字段和 `openDocumentInTab` action |
| `src/renderer/src/store/index.ts` | 导出新 store 和 selector |
| `src/renderer/src/App.tsx` | 路由到 DocumentViewer 组件 |
| `src/renderer/src/components/knowledge/KnowledgeGrid.tsx` | 点击文档调用 `openDocumentInTab` |

---

## IPC 接口变更

### 新增接口

**`knowledge:read-document-content`**

```typescript
// Request
{ documentId: string }

// Response
{
  ok: true,
  data: {
    content: ArrayBuffer | string,  // PDF 返回 ArrayBuffer，MD 返回 string
    mimeType: string,               // "application/pdf" | "text/markdown"
    document: Document              // 文档元信息
  }
}
```

---

## Store 设计

### useDocumentViewerStore

```typescript
interface DocumentViewerState {
  currentDocId: string | null;
  document: ViewerDocument | null;
  content: ArrayBuffer | string | null;
  mimeType: string | null;
  isLoading: boolean;
  error: string | null;
  selection: SelectionInfo | null;  // { text: string; rect: DOMRect }
}

interface DocumentViewerActions {
  openDocument: (documentId: string) => Promise<void>;
  closeDocument: () => void;
  setSelection: (selection: SelectionInfo | null) => void;
  clearSelection: () => void;
}
```

### useTabStore 扩展

```typescript
// Tab 类型新增字段
type Tab = {
  // ... existing fields
  viewerDocId?: string;  // 文档预览 Tab 专用
};

// 新增 action
openDocumentInTab: (documentId: string, documentName: string) => void;

// 新增 selector
selectActiveViewerDocId: (s: TabState) => string | undefined;
```

---

## 关键实现细节

### PDF 文本层

- 使用 `pdfjs-dist` 的 `TextLayer` 类渲染透明文本层
- 文本层叠加在 Canvas 上方，`opacity: 0.3` + `pointer-events: all`
- 支持原生文本选中，选中高亮通过 `::selection` 伪类

### 悬浮菜单定位

1. 监听 `mouseup` 事件获取选区
2. 使用 `range.getBoundingClientRect()` 获取选区位置
3. 计算菜单位置（默认在选区上方居中）
4. 边界检测防止超出视口
5. 使用 `createPortal` 渲染到 `document.body`

### Tab 复用逻辑

- 打开文档时先检查是否已有相同 `viewerDocId` 的 Tab
- 有则激活现有 Tab，无则创建新 Tab
- Tab ID 格式：`tab-viewer-{documentId}-{timestamp}`

---

## 后续扩展点

1. **AI 功能接入**：悬浮菜单的解释/翻译/总结当前为 `console.log` 占位，后续接入 AI 服务
2. **PDF 虚拟滚动**：大文件性能优化，按需渲染可视区域页面
3. **代码高亮**：Markdown 代码块添加语法高亮（`rehype-prism` 或 `shiki`）
4. **搜索功能**：文档内搜索（PDF 文本层 + MD 全文）
5. **批注功能**：用户可在选中文本上添加笔记

---

## 构建验证

```
✓ main bundle:    36.01 kB
✓ preload bundle:  3.86 kB  
✓ renderer bundle: 2,502.74 kB JS + 58.49 kB CSS
✓ pdf.worker:     1,244.25 kB (独立 chunk)
```

构建通过，无错误/警告。
