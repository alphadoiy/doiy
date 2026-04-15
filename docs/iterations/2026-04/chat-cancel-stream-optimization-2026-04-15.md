# Chat 中断逻辑优化（2026-04-15）

## 问题

中断（停止生成）依赖模型流异常退出后再回传 `chat.stream.cancelled`，在部分情况下会出现中断反馈不及时，导致前端持续停留在发送中状态。

## 变更

1. `ChatStreamService.cancelStream` 改为**立即取消**：
   - 标记 active stream 为 cancelled
   - 立即将当前 assistant 消息置为 `cancelled`
   - 立即发出 `chat.stream.cancelled` 事件
   - 立即从 `activeStreams` 移除并触发 `AbortController.abort`
2. 增加 cancelled 保护：
   - `emit` 在 cancelled 后仅允许 `chat.stream.cancelled`，阻断后续 delta/meta/completed 事件
   - 流式循环中若发现 cancelled，立刻停止后续处理
3. 渲染层 store 兜底：
   - `cancelChatStream` 返回 `success=false` 时，主动清理当前 `activeStream/isSending`，避免 UI 卡在“生成中”。

## 影响文件

- `src/main/services/chat/ChatStreamService.ts`
- `src/renderer/src/store/useChatStore.ts`
