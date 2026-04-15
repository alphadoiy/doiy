# Chat 发送/中断按钮统一与流式光标移除（2026-04-15）

## 变更说明

1. `ChatInputBar` 中断按钮（停止生成）背景样式与发送按钮统一：
   - 使用同一套底色与透明度（`bg-(--on-surface)` + `opacity-80` + hover 提升）
   - 保持现有图标与交互行为不变
2. `MessageBubble` 移除流式文本光标：
   - 流式首包为空文本时不再渲染光标占位
   - 文本渲染不再附加 `chat-streaming-cursor` 类

## 影响文件

- `src/renderer/src/components/chat/ChatInputBar.tsx`
- `src/renderer/src/components/chat/MessageBubble.tsx`
