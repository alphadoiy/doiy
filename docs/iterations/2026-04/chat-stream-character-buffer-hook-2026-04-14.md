# Chat 流式字符缓冲 Hook（2026-04-14）

## 背景

当前 Chat renderer 会对每个 `chat.stream.delta` 立即落状态，输出速度直接受后端 chunk 到达频率影响，导致前端流式观感忽快忽慢。

本次目标：

- 将缓冲逻辑封装为 hook；
- 前端按字符稳定输出，而不是按原始 delta 直接输出；
- 保持现有 IPC 合同和 `text/thinking` part 语义不变。

## 变更文件

1. `src/renderer/src/components/chat/useChatStreamBuffer.ts`
   - 新增 Chat 领域 hook。
   - 订阅 `window.workbench.onChatStreamEvent`。
   - 对 `chat.stream.delta` 使用 `Intl.Segmenter(..., { granularity: 'grapheme' })` 拆分为用户可感知字符；无该能力时 fallback 到 `Array.from(text)`。
   - 将字符入池后，按固定 cadence（40ms）与固定预算（每 tick 3 个字符）flush 到 store。
   - 对 `completed / error / cancelled` 先冲刷尾部字符，再透传终态事件。
   - 在 unmount 时清理 interval、pool、IPC disposer。

2. `src/renderer/src/store/useChatStore.ts`
   - 移除原有 `subscribeStreamEvents()` 入口。
   - 新增 `applyChatStreamEvent(event)` action，作为 hook 的状态落地入口。
   - 保留 `replaceLastTypedPart(...)`，继续处理 text/thinking part 合并语义。

3. `src/renderer/src/components/chat/ChatConversation.tsx`
   - 挂载 `useChatStreamBuffer()`，使 Chat 视图生命周期接管流式缓冲运行时。

## 说明

- 当前 flush 到 store 时仍沿用 `chat.stream.delta` 合同，只是把一个原始 delta 拆成多个更小的字符 delta。
- 这样可以保持 renderer 其余消费逻辑不变，同时获得更均匀的输出速度。

## 验证建议

1. 流式回复时输出速度更均匀，不会因后端 burst 瞬间跳大段文本。
2. emoji / CJK / 组合字符在逐字输出时不出现乱码或拆裂。
3. thinking 与 text 混合时顺序与展示正常。
4. cancel / error / completed 时尾字不丢失。
5. `pnpm typecheck`
6. `pnpm build`
