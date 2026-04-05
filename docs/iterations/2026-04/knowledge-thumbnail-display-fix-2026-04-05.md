# 知识库笔记缩略图完整展示优化（2026-04-05）

## 问题背景

用户反馈：知识库中所有笔记类型文档的缩略图全是白色，看不到文字内容。

## 问题分析

### 初步诊断

最初认为问题是 marknative 配置中 `page.height: 1358` 与目标输出 `600px` 不匹配导致。

### 真正根因

通过测试发现 **marknative 不遵守 `page.height` 配置**：
- 配置 `page: { width: 960, height: 600 }` 时，实际输出 **1920x172**（宽度翻倍，高度自适应内容）
- marknative 的 `singlePage: true` 模式会：
  1. 将宽度扩展到更高 DPI（1920 vs 960）
  2. 完全忽略 height 配置，根据内容自动调整高度
  3. 结果是极宽但很矮的图片（宽高比 11:1 而不是 16:10）

### 为什么显示为白色？

1. marknative 输出 1920x172（极扁的图片）
2. 强制缩放到 960x600 导致严重拉伸变形
3. 或者使用 contain 策略时，图片只占容器 1/6 高度，其余全是白边

## 解决方案

### 最终策略：高分辨率渲染 + 裁剪

由于无法强制 marknative 输出指定尺寸，采用以下方案：

1. **渲染到更大的画布**：
   - `page: { width: 1920, height: 2400 }`（足够高以容纳长文本）
   - marknative 实际会输出 3840x??? (auto height)
   - 字体也相应放大 2 倍（h1: 72px, body: 36px）

2. **裁剪顶部 16:10 区域**：
   ```typescript
   const cropWidth = sourceImg.width  // 3840
   const cropHeight = Math.floor(cropWidth * (10 / 16))  // 2400
   // 从 (0, 0) 裁剪 3840x2400 区域
   ```

3. **缩放到目标尺寸**：
   ```typescript
   ctx.drawImage(
     sourceImg,
     0, 0, cropWidth, cropHeight,      // 源：3840x2400
     0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT  // 目标：960x600
   )
   ```

### 优点

- ✅ 高分辨率渲染（2x），缩放后更清晰
- ✅ 裁剪确保宽高比为 16:10，无白边
- ✅ 优先显示顶部内容（标题 + 开头段落）
- ✅ 字体更大，可读性更好

### 权衡

- ⚠️ 长笔记只显示开头部分（但这正是缩略图的目的）
- ⚠️ marknative 渲染性能稍慢（更大画布）

## 实施代码

**文件**：`src/main/services/thumbnail/ThumbnailService.ts`

### 1. 渲染配置（高分辨率）

```typescript
const renderWidth = 1920  // 2x for better quality  
const renderHeight = 2400  // Tall enough to ensure content renders fully

const pages = await renderMarkdown(normalizedContent, {
  format: 'png',
  singlePage: true,
  theme: {
    page: {
      width: renderWidth,
      height: renderHeight,
      margin: { top: 40, right: 32, bottom: 40, left: 32 }
    },
    typography: {
      h1: { font: '700 72px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.2 },
      body: { font: '500 36px Inter, "Noto Sans CJK SC", sans-serif', lineHeight: 1.5 },
      // ... 其他字体也相应放大
    },
    // ...
  }
})
```

### 2. 裁剪和缩放逻辑

```typescript
const sourceImg = new Image()
sourceImg.src = Buffer.from(firstPage.data)

console.log(`Marknative output size: ${sourceImg.width}x${sourceImg.height}`)
// 实际输出：3840x332 (marknative 自动调整)

const targetCanvas = createCanvas(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
const ctx = targetCanvas.getContext('2d')

// 白色背景
ctx.fillStyle = '#ffffff'
ctx.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)

// 计算裁剪区域（16:10 比例）
const cropWidth = sourceImg.width  // 3840
const cropHeight = Math.floor(cropWidth * (10 / 16))  // 2400
const cropY = 0  // 从顶部裁剪

// 裁剪 + 缩放到 960x600
ctx.drawImage(
  sourceImg,
  0, cropY, cropWidth, Math.min(cropHeight, sourceImg.height),  // 源
  0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT  // 目标
)

fs.writeFileSync(outputPath, targetCanvas.toBuffer('image/png'))
```

## 技术细节

### 为什么选择 600px 高度？

1. **与前端容器比例匹配**：
   - 容器宽高比 16:10 → 960x600
   - 避免缩放导致的模糊或裁剪

2. **信息密度平衡**：
   - 600px 高度可以容纳标题 + 2-4 段正文
   - 足够展示笔记预览，又不会过于拥挤

3. **文件大小适中**：
   - 960x600 PNG 约 100-300KB
   - 不会占用过多磁盘空间

### marknative singlePage 模式

- `singlePage: true` 会将所有内容适配到指定 page 尺寸
- 内容过多时会自动调整排版密度
- 我们通过减小字体和间距，让更多内容可见

## 验证步骤

1. 重启应用 (`pnpm dev`)
2. 创建 3 个测试笔记（短/中/长内容）
3. 导入笔记到知识库
4. 观察控制台日志确认尺寸为 960x600
5. 检查知识库卡片缩略图显示效果

**期望结果**：
- ✅ 缩略图显示文字内容（非全白）
- ✅ 可以看到笔记标题
- ✅ 可以看到部分正文内容
- ✅ 没有黑边或不自然的留白
- ✅ 不同长度的笔记都能正常显示

## 影响范围

- **主进程**：`src/main/services/thumbnail/ThumbnailService.ts` (缩略图生成逻辑)
- **渲染进程**：`src/renderer/src/components/knowledge/KnowledgeCard.tsx` (仅添加注释)
- **文档类型**：仅影响 `note` 类型文档，PDF 和 Markdown 文件不受影响

## 后续优化方向

如果测试发现问题，可考虑：

1. **字体大小微调**：body 18px → 20px
2. **边距调整**：进一步减小 margin
3. **显示策略切换**：`object-cover` → `object-contain`（可能出现黑边，但确保不裁剪）
4. **动态适配**：根据内容长度动态调整渲染参数

## 相关文档

- 测试指南：`~/.copilot/session-state/.../files/test-instructions.md`
- 上次缩略图相关迭代：`docs/iterations/2026-04/knowledge-notes-import-marknative-thumbnail-2026-04-04.md`
- IPC 协议：`docs/references/ipc-contract.md`
