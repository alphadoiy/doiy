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
| PDF 渲染 | **react-pdf** | ^10.4.1 | **React 封装库**，基于 pdfjs-dist |
| PDF 核心 | **pdfjs-dist** | 5.4.296 | **锁定版本**与 react-pdf 一致 |
| Markdown | react-markdown | ^10.1.0 | 新安装 |
| GFM 扩展 | remark-gfm | ^4.0.1 | 新安装（表格、任务列表等）|

### ⚠️ pdfjs-dist 版本管理

**版本锁定**：项目中显式安装 `pdfjs-dist@5.4.296`，与 `react-pdf@10.4.1` 的依赖版本保持一致。

**原因**：
1. 主进程的 `ThumbnailService` 需要直接使用 pdfjs-dist 生成 PDF 缩略图
2. 渲染进程通过 react-pdf 间接使用 pdfjs-dist
3. 必须确保两处使用相同版本，否则会出现 API/Worker 版本不匹配错误

**历史问题**：
- pdfjs-dist v5 使用了 ES2024 的 `Uint8Array.prototype.toHex`，Electron 不支持
- 初步尝试使用 legacy build，但代码复杂度高
- 最终迁移至 react-pdf，获得更好的封装和维护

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

### PDF 渲染（react-pdf）

- 使用 `react-pdf` 的 `<Document>` 和 `<Page>` 组件
- 自动导入 `AnnotationLayer.css` 和 `TextLayer.css`
- 支持原生文本选中和注释层
- 无需手动处理 Canvas 渲染和 TextLayer 生命周期
- **重要**：使用 `useMemo` 缓存 `file` prop 避免不必要的重新加载

```tsx
const file = useMemo(() => ({ data: content }), [content]);

<Document file={file}>
  {Array.from({ length: numPages }, (_, i) => (
    <Page
      key={i + 1}
      pageNumber={i + 1}
      scale={scale}
      renderTextLayer={true}
      renderAnnotationLayer={true}
    />
  ))}
</Document>
```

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

## 待办事项

1. **收紧选中文本悬浮菜单状态同步**
   - `src/renderer/src/components/document-viewer/SelectionPopover.tsx` 中的 `selectionchange` 监听当前基本为空逻辑，需要补上真实同步行为。
   - 当选区离开 `.pdf-viewer-scroll` / `.md-viewer-scroll` 容器，或选区被清空时，应明确关闭 popover，避免残留旧状态。

2. **重构文档预览状态模型以适配多 Tab**
   - `src/renderer/src/store/useDocumentViewerStore.ts` 当前是全局单实例状态，语义更接近“当前唯一文档”。
   - 当前多文档 Tab 切换虽可工作，但后续如果要增强预览页体验，建议按 tab 或 document 维度拆分/缓存 viewer 状态，避免后续功能叠加时状态互相覆盖。


---

## 构建验证

```
✓ main bundle:    36.01 kB
✓ preload bundle:  3.86 kB  
✓ renderer bundle: 2,526.96 kB JS + 69.84 kB CSS
✓ pdf.worker:     1,046.21 kB (标准 build)
```

构建通过，无错误/警告。

**优化结果**（与最初 legacy build 对比）：
- JS bundle: 2,679.41 kB → 2,526.96 kB（**-152 kB**）
- Worker: 1,298.21 kB → 1,046.21 kB（**-252 kB**）
- 总包体积减少 **404 kB**

---

## 问题排查记录

### 1. `n.toHex is not a function` 错误

- **时间**：2026-04-02
- **表现**：运行时报错，PDF 无法渲染
- **原因**：pdfjs-dist v5 默认使用 ES2024 新特性 `Uint8Array.prototype.toHex`
- **初步方案**：切换到 `pdfjs-dist/legacy/build/pdf.mjs` 和对应的 legacy worker
- **最终方案**：迁移至 `react-pdf` 库（更简洁，社区维护更好）

### 2. API/Worker 版本不匹配错误

- **时间**：2026-04-02
- **表现**：`UnknownErrorException: The API version "5.4.296" does not match the Worker version "5.6.205"`
- **原因**：
  - 项目原有 `pdfjs-dist@5.6.205` 依赖
  - react-pdf 依赖 `pdfjs-dist@5.4.296`
  - 主进程 ThumbnailService 使用旧版本，渲染进程使用新版本
- **解决**：
  1. 移除项目中的 `pdfjs-dist@5.6.205`
  2. 添加 `pdfjs-dist@5.4.296`（与 react-pdf 版本一致）
  3. 更新 ThumbnailService 改为使用 `pdfjs-dist/legacy/build/pdf.mjs`
  4. 使用 `useMemo` 缓存 `file` prop 避免 Warning

### 3. 迁移至 react-pdf（2026-04-02）

- **动机**：简化代码，避免手动管理 Canvas/TextLayer 生命周期
- **工作量**：重构 PdfViewer 组件（从 259 行减少至 110 行，**-58%**）
- **兼容性**：react-pdf 自动处理 pdfjs-dist 版本兼容问题
- **样式**：移除自定义 `.text-layer` CSS，使用 react-pdf 内置样式
- **性能**：总包体积减少 404 kB
