# Chat 移除流式光标（2026-04-15）

## 变更说明

按需求移除对话区流式输出光标，不再在消息文本末尾或空文本阶段显示 `▋` 光标。

## 实现

1. `MessageBubble.tsx` 中删除光标占位渲染与流式光标 class 挂载。  
2. `styles.css` 中删除 `chat-streaming-cursor` / `chat-markdown-streaming` 及对应闪烁动画样式。

## 影响

- 流式输出仅展示真实文本，不再出现额外光标符号。
