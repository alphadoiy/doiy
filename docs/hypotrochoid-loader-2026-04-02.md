# Hypotrochoid Loader 接入记录

**日期**：2026-04-02
**主题**：将前端多个 `Loader2` 加载图标替换为参考 `math-curve-loaders/hypotrochoid.html` 的共享 React 数学曲线 loader

---

## 实现概述

本次迭代新增了一个共享的 `HypotrochoidLoader` 组件，用于统一前端加载态视觉表现。

目标：

1. 将分散在不同业务组件中的 `Loader2 + animate-spin` 替换为统一的共享加载组件
2. 保留现有文案和布局，仅替换图形表现
3. 参考 `hypotrochoid.html` 的 SVG 数学曲线轨迹与粒子拖尾效果
4. 适配大尺寸居中加载态与小尺寸局部覆盖层两类场景

---

## 新增文件

```txt
src/renderer/src/components/ui/HypotrochoidLoader.tsx
```

### 组件设计

- 使用 **SVG + requestAnimationFrame + refs** 实现
- 使用归一化 `viewBox="0 0 100 100"`
- 由一条低透明度 path 和一组沿路径移动的粒子圆点组成
- 通过时间驱动参数变化，形成路径流动和轻微 breathing 效果
- 不使用 React state 做逐帧动画，避免频繁重渲染
- 颜色继承 `currentColor`，与现有 `text-(--on-surface-variant)` 等样式兼容

### 组件 Props

- `size?: number`
- `className?: string`
- `label?: string`
- `labelClassName?: string`
- `particleCount?: number`
- `durationMs?: number`
- `decorative?: boolean`

---

## 修改文件

| 文件 | 修改内容 |
|------|----------|
| `src/renderer/src/components/document-viewer/DocumentViewer.tsx` | 顶层“加载中...”状态改为 `HypotrochoidLoader` |
| `src/renderer/src/components/document-viewer/PdfViewer.tsx` | PDF 解析加载态与页级 loading 改为 `HypotrochoidLoader` |
| `src/renderer/src/components/knowledge/KnowledgeCard.tsx` | 缩略图“生成中...”状态改为 `HypotrochoidLoader` |
| `src/renderer/src/components/knowledge/knowledge.css` | 删除旧 spinner 相关死样式 |

---

## 替换详情

### 1. 文档查看器顶层加载态

文件：`src/renderer/src/components/document-viewer/DocumentViewer.tsx`

- 原实现：`Loader2 size={32} className="animate-spin"`
- 现实现：`HypotrochoidLoader size={32} label="加载中..." decorative={false}`

### 2. PDF 文档解析加载态

文件：`src/renderer/src/components/document-viewer/PdfViewer.tsx`

- 原实现：`Loader2 size={24} className="animate-spin"`
- 现实现：`HypotrochoidLoader size={24} label="解析 PDF 中..." decorative={false}`

### 3. PDF 页级 loading

文件：`src/renderer/src/components/document-viewer/PdfViewer.tsx`

- 原实现：小尺寸 `Loader2`
- 现实现：`HypotrochoidLoader size={20}`

### 4. 知识库缩略图生成中状态

文件：`src/renderer/src/components/knowledge/KnowledgeCard.tsx`

- 原实现：`Loader2 size={24} className="animate-spin"`
- 现实现：`HypotrochoidLoader size={24}` + 原有“生成中...”文字

---

## 实现细节

### 性能控制

为避免在 PDF 多页同时 loading 时动画开销过高：

- 小尺寸 loader 自动降低粒子数
- 小尺寸 loader 自动降低路径采样点数
- 所有动画通过 DOM ref 直接更新 SVG 属性
- 在组件卸载时取消 `requestAnimationFrame`

### 动效兼容

- 组件支持 `prefers-reduced-motion`
- 在 reduced motion 场景下降级为静态/弱动态显示

### 样式策略

遵循项目 Tailwind-first 规范：

- 布局与间距通过 JSX 内 `className` 控制
- 未新增额外 CSS 文件
- 删除了旧 spinner 残留样式，避免继续依赖 `animate-spin`

---

## 后续可选优化

1. 将 `KnowledgeGrid.tsx` 的空态“加载中...”也统一接入该 loader
2. 为 loader 增加更细的变体参数（如 compact / subtle）
3. 根据实际观感继续微调粒子数量、路径粗细和节奏
4. 若后续全局大量使用，可再抽一层 `LoadingState` 组件统一文案 + 图标布局

---

## 验证

建议验证：

1. 文档打开时顶层加载态是否正常显示
2. PDF 解析时带文案 loader 是否正常显示
3. PDF 多页 loading 时小尺寸 loader 是否清晰、不卡顿
4. 知识库缩略图生成中状态是否正常替换
5. `pnpm typecheck` 是否通过
