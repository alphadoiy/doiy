# Chat 首包 Loader 位置与对比度调整（2026-04-15）

## 变更

1. 首包 loading 状态下，助手消息行间距从 `gap-3` 调整为 `gap-1.5`，让 loader 更贴近 AI 头像。
2. 首包 loading 状态下，助手内容区横向内边距由 `px-1` 调整为 `px-0`，减少视觉偏移。
3. loader 视觉增强：
   - 尺寸从 `20` 提升为 `24`
   - 颜色从 `--outline-variant` 调整为 `--on-surface`
   - 对齐从居中改为起始对齐（`!items-start !justify-start`）

## 影响文件

- `src/renderer/src/components/chat/MessageBubble.tsx`
