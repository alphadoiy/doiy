# PDF 解析工具替换评估

> 创建日期：2026-04-30
> 状态：待决策

## 背景

当前 PDF 解析基于 `pdfjs-dist`（legacy build），存在以下局限：

- 逐页 `getTextContent()` 拼接纯文本，无语义结构
- 表格内容被展平为乱序文本
- 多栏 PDF 文本交错混排
- 无 OCR、无 AI 安全过滤

## 候选方案对比

### pdfjs-dist（当前）

- 零外部依赖，进程内调用，零延迟
- PDF 浏览（react-pdf）和缩略图生成已稳定
- RAG 提取质量：基础（纯文本流，无结构）

### opendataloader-pdf

- 结构化输出（Markdown / JSON / HTML），保留 heading / table / list 语义
- XY-Cut++ 多栏阅读顺序、表格边框检测 + 合并单元格
- Bounding box 坐标、OCR hybrid 模式、prompt injection 过滤
- 本地模式 >100 pages/s (CPU)
- **需要 Java 11+**，文件到文件 I/O，JVM 冷启动 1-3 秒

### MarkItDown（Microsoft）

- 底层 pdfminer.six，PDF 提取质量与 pdfjs 持平
- 表格保真度 ~0.273，heading 识别近乎为零
- 优势在多格式（docx / pptx / xlsx），不适合替换 PDF 解析
- 需要 Python 3.10+（项目已有 Python 环境）

### 结论

- **提升 PDF RAG 质量 → opendataloader-pdf**（唯一真正解决表格 / 多栏 / 阅读顺序问题的方案）
- **MarkItDown 不适合替换 PDF 解析**（质量无提升，可作为未来 docx/pptx 解析器）

## 当前 pdfjs-dist 使用范围

| 文件 | 用途 | 替换后方案 |
|------|------|-----------|
| `PdfParser.ts` (main) | RAG 文本提取 | opendataloader-pdf |
| `ThumbnailService.ts` (main) | 缩略图（渲染第1页为 PNG） | opendataloader → Markdown → marknative → PNG |
| `PdfViewer.tsx` (renderer) | PDF 页面浏览 | 保留 react-pdf（改用自带 worker 路径） |

## 替换后额外收益

- [ ] **PDF 阅读模式**：opendataloader Markdown 输出可通过 MarkdownViewer 渲染为可回流视图
- [ ] **精准引用定位**：JSON 输出的 bounding box 可实现像素级引用高亮
- [ ] **表格结构化**：Chat 回答中以 Markdown 表格呈现 PDF 表格内容
- [ ] **PDF 图片提取**：为未来多模态 RAG 打基础
- [ ] **AI 安全过滤**：索引前清除 hidden text / prompt injection 载荷
- [ ] **PDF 元数据**：自动填充 title / author / creation date

## 实施计划

### 阶段一：核心替换

- [ ] RuntimeRegistry 增加 Java Runtime provider（检测、健康检查）
- [ ] 新建 `OpenDataLoaderRunner`（类似 `TrafilaturaRunner`），管理 JVM 调用和临时文件
- [ ] 修改 `PdfParser.extract()`：Java 可用时走 opendataloader，不可用时回退 pdfjs
- [ ] 将 opendataloader Markdown/JSON 输出映射为 `RegionText[]`（复用 `splitMarkdownSections()`）

### 阶段二：缩略图迁移

- [ ] `generatePdfThumbnail()` 改为 opendataloader → Markdown → `generateMdThumbnailFromContent()`
- [ ] 验证缩略图视觉质量（内容结构风格 vs 页面截图风格）

### 阶段三：移除 main process 的 pdfjs-dist

- [ ] 确认 PdfParser 和 ThumbnailService 不再引用 pdfjs-dist
- [ ] `PdfViewer.tsx` worker 路径改为 react-pdf 自带路径
- [ ] 从 package.json dependencies 移除 pdfjs-dist（react-pdf 内置 worker）
- [ ] 删除 `src/types/pdfjs-dist.d.ts`

### 阶段四：增值功能（可选）

- [ ] PDF 阅读模式（Markdown 视图切换）
- [ ] Bounding box 精准引用高亮
- [ ] PDF 元数据自动填充
- [ ] 图片提取 + 多模态 RAG

## 风险与决策点

- **Java 依赖**：用户需预装 Java 11+，或应用捆绑 JRE（~150-200MB）。是否接受？
- **缩略图风格变化**：从"PDF 页面截图"变为"Markdown 结构渲染"。是否接受？
- **JVM 冷启动**：首次解析有 1-3 秒延迟。可通过批量处理缓解。
- **Fallback 策略**：Java 不可用时回退 pdfjs，需保留 pdfjs 作为可选依赖？
