# Chat 流事件竞态修复（2026-04-16）

## 问题

在 `chat.stream.delta` / `chat.stream.tool` 事件先于本地 assistant 占位消息入库时，渲染层会因 `messageId` 未命中而丢弃事件，导致：

- 工具事件不显示
- 首屏 loading/流式状态异常

## 改动

- 文件：`src/renderer/src/store/useChatStore.ts`
- 新增 `makeStreamingAssistantMessage(...)`。
- 在处理 `chat.stream.delta` 与 `chat.stream.tool` 时：
  - 若目标消息不存在，不再直接丢弃事件；
  - 自动创建 `streaming` 的 assistant 占位消息并应用当前事件。

## 结果

- 工具事件不会再因时序问题丢失。
- 流式消息在竞态场景下仍能稳定进入 `streaming` 并正确渲染。

