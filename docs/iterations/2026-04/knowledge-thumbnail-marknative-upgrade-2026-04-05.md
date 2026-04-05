# 知识库缩略图生成链路优化（2026-04-05）

## 背景问题

知识库导入笔记生成缩略图存在问题：
1. **渲染空白**：marknative 0.2.0 不遵守 `page.height` 配置，输出极扁图片
2. **格式问题**：复杂笔记排版效果不理想
3. **依赖管理**：skia-canvas 原生模块安装有坑

## 方案评估

经过分析，评估了三种方案：

| 方案 | 性能 | 视觉效果 | 功能完整度 |
|------|------|----------|------------|
| Canvas 直接绘制 | ⭐⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐ |
| marknative 优化 | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |
| 混合方案 | ⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |

**结论**：由于笔记内容可以很复杂（代码块、嵌套列表、引用等），选择优化 marknative 方案。

## 实施内容

### 1. 升级 marknative 到 0.3.1

```bash
pnpm remove skia-canvas  # 移除直接依赖，让 marknative 管理
pnpm update marknative@0.3.1
```

marknative 0.3.1 改进：
- 更稳定的 `singlePage` 模式
- 内置主题支持
- 代码高亮 (Shiki) 和数学公式 (MathJax) 支持
- `scale` 参数精确控制输出像素密度

### 2. 优化 ThumbnailService

**文件**：`src/main/services/thumbnail/ThumbnailService.ts`

**策略变更**：
- 使用 `scale: 1` 替代 `scale: 2`（因为最终会缩放到 960x600）
- 简化主题配置，使用类 GitHub 的颜色方案
- 移除不必要的 `page.height` 配置（singlePage 模式下无效）

**关键配置**：
```typescript
const pages = await renderMarkdown(normalizedContent, {
  format: 'png',
  singlePage: true,
  scale: 1,  // 1920px output, faster rendering
  theme: {
    page: {
      width: 1920,
      margin: { top: 60, right: 48, bottom: 60, left: 48 }
    },
    colors: {
      background: '#ffffff',
      text: '#24292f',
      // ...GitHub-style colors
    }
  }
})
```

**缩放/裁剪逻辑（修复空白问题）**：
```typescript
// 源图：1920 × (auto height)
// 目标：960 × 600
const scale = 960 / 1920  // = 0.5
const scaledHeight = sourceImg.height * scale

if (scaledHeight <= 600) {
  // 短内容：按比例缩放，置于顶部，下方留白
  ctx.drawImage(src, 0, 0, srcW, srcH, 0, 0, 960, scaledHeight)
} else {
  // 长内容：裁剪底部，只显示顶部 1200px 对应的内容
  const srcHeight = 600 / scale  // = 1200
  ctx.drawImage(src, 0, 0, srcW, srcHeight, 0, 0, 960, 600)
}
```

### 3. 清理依赖

**package.json 变更**：
- 移除 `skia-canvas` 直接依赖（marknative 内部依赖 ^2.0.0）
- 从 `pnpm.onlyBuiltDependencies` 移除 `skia-canvas`

## 验证结果

测试不同长度内容的缩略图生成：

| 内容类型 | 源图尺寸 | 缩放后高度 | 处理方式 |
|---------|---------|-----------|---------|
| 短内容（标题+一段） | 1920×248 | 124px | 置于顶部，下方留白 |
| 中等内容 | 1920×582 | 291px | 置于顶部，下方留白 |
| 长内容（100段） | 1920×7020 | 3510px | 裁剪，只显示顶部 |

✅ 输出尺寸正确：960 × 600（16:10 比例）
✅ 与知识库卡片容器 `aspect-[16/10]` 完美匹配
✅ 短内容不再拉伸变形
✅ 长内容正确裁剪底部

## 相关文件

- `src/main/services/thumbnail/ThumbnailService.ts` - 缩略图生成服务
- `src/shared/editor/config.ts` - Lexical 编辑器配置
- `package.json` - 依赖管理
