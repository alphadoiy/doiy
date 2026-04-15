# Chat 首条响应加载态优化（2026-04-15）

## 背景

聊天输入区底部原有“AI 正在思考…”文本提示，视觉上与消息流区域割裂，且在助手首条内容未到达前缺少统一的项目加载动效。

## 变更

1. 移除 `ChatInputBar` 底部的“AI 正在思考…”提示行。
2. 在 `MessageBubble` 中为流式中的助手消息增加首包加载态：
   - 条件：当前消息为 assistant、处于 streaming、且尚无可见内容（`text/thinking` 仍为空）。
   - 展示：使用项目统一 `HypotrochoidLoader` 作为占位加载图标。
3. 一旦收到首条可见内容，立即切换回原有消息 part 渲染逻辑。

## 影响范围

- `src/renderer/src/components/chat/ChatInputBar.tsx`
- `src/renderer/src/components/chat/MessageBubble.tsx`
