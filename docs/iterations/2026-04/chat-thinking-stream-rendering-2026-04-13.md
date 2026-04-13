# Chat Thinking 流式展示接入（2026-04-13）

## 背景

当前 Chat 消息模型和 UI 已支持 `thinking` part，但流式合并层仅按 `text` 处理，导致思考内容无法按独立块展示。

## 目标

在不改变 IPC 字段结构的前提下，打通 `thinking` 流式渲染：

- Main 侧可产出 `chat.stream.delta(partType='thinking')`
- Renderer store 按 `partType` 合并增量
- UI 复用现有 `ThinkingPartView` 进行展示

## 变更文件

1. `src/main/services/chat/ChatStreamService.ts`
   - 流消费从 `result.textStream` 调整为 `result.fullStream`
   - 映射：
     - `text-delta` -> `partType: 'text'`
     - `reasoning` -> `partType: 'thinking'`
   - 保持原有 stream lifecycle（started/meta/completed/error/cancelled）与 `seq` 递增机制。
   - 会话上下文改为从当前 `sessionId` 历史消息构建 `messages`（替代单轮 `prompt`），并保留系统消息后仅截取最近对话窗口，保证多轮连续对话能力。

2. `src/main/services/chat/ChatMessageService.ts`
   - `appendTextDelta(...)` 增加 `thinking` 首包替换空 text 占位逻辑。
   - 保持同类型连续增量拼接。

3. `src/renderer/src/store/useChatStore.ts`
   - `replaceLastTextPart(...)` 替换为 `replaceLastTypedPart(...)`
   - `chat.stream.delta` 分支改为使用 `e.payload.partType` 合并。
   - 新增首包占位替换逻辑，避免先出现空 text part。
   - 修复 `chat.stream.started` 对既有消息列表的覆盖行为，改为按 message id merge/upsert，避免发送新消息时“清空会话历史”。

## IPC Contract 影响

- `src/shared/ipc.ts` 无字段变更。
- 仍使用既有合同：`chat.stream.delta = { partType: 'text' | 'thinking', delta, fullText? }`。
- 本次仅实现层对既有字段完成接线。

## 验证

- 执行：
  - `pnpm typecheck`
  - `pnpm build`
- 手工验证建议：
  1. text-only 回复正常流式
  2. 出现 thinking 时展示“思考过程”折叠块
  3. thinking 首包先到不出现空文本残留
  4. 取消/报错路径状态与 UI 正常
