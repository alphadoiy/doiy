# Chat 流式缓冲终态平滑排空（2026-04-15）

## 问题

`chat.stream.completed` 到达时，前端会立即把缓冲池里的剩余字符一次性刷出，造成单帧大量渲染，观感突兀。

## 调整方案

将终态事件（`completed/error/cancelled`）改为延迟提交：

1. 终态事件到达时，如该消息仍有字符缓冲，先缓存终态事件，不立即下发。  
2. 定时器继续按 `CHARS_PER_TICK` 平滑排空字符。  
3. 当对应消息缓冲清空后，再提交终态事件。  
4. 组件卸载时执行强制排空，并补发未提交终态事件，避免状态丢失。

## 变更文件

- `src/renderer/src/components/chat/useChatStreamBuffer.ts`
