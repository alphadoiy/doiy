# Doiy 与 LobeHub 对话流式渲染调研

日期：2026-05-19

## 调研范围

本次只分析“对话流从模型输出到前端渲染”的链路，不评估模型能力、提示词、RAG 质量或 UI 视觉风格。

- Doiy：`src/main/services/chat/ChatStreamService.ts`、`src/renderer/src/store/useChatStore.ts`、`src/renderer/src/components/chat/*`、`src/renderer/src/components/markdown-runtime/*`、`src/renderer/src/components/streaming-render/engine/streamingRenderEngine.ts`
- LobeHub：`/Users/alphadoiy/Coding/lobehub/src/store/chat/agents/StreamingHandler.ts`、`src/store/chat/agents/createAgentExecutors.ts`、`src/features/Conversation/*`、`src/store/chat/slices/aiChat/actions/streamingExecutor.ts`

## 源码定位速查

| 主题 | Doiy 位置 | LobeHub 位置 | 说明 |
| --- | --- | --- | --- |
| 后端流事件转 chat event | `src/main/services/chat/ChatStreamService.ts` | `src/store/chat/agents/createAgentExecutors.ts` | Doiy 在 main 进程内完成转换；LobeHub 在 agent executor 中创建 handler 并接 runtime chunk |
| renderer 流事件缓冲 | `src/renderer/src/components/chat/useChatStreamBuffer.ts` | `src/store/chat/agents/StreamingHandler.ts` | Doiy 重点是字符级缓冲；LobeHub 重点是 chunk 类型分流和状态汇聚 |
| chat store 写入 | `src/renderer/src/store/useChatStore.ts` | `src/features/Conversation/store/*`、`src/store/chat/*` | Doiy 是 session messages 数组；LobeHub 有 ChatStore 与 ConversationStore 分层 |
| Markdown 流式渲染 | `src/renderer/src/components/chat/ChatMarkdownRenderer.tsx`、`src/renderer/src/components/markdown-runtime/parser.ts` | `src/features/Conversation/Messages/useChatMarkdown.tsx`、`src/features/Conversation/Markdown/index.tsx` | Doiy 自研增量 runtime；LobeHub 依赖 UI Markdown 生态和 streaming props |
| 增量渲染 runtime | `src/renderer/src/components/streaming-render/engine/streamingRenderEngine.ts` | 无直接同构文件 | Doiy 的本地优势点，建议保留 |
| 消息列表 | `src/renderer/src/components/chat/MessageList.tsx` | `src/features/Conversation/ChatList/components/VirtualizedList.tsx` | Doiy 普通 map；LobeHub virtua 虚拟列表 |
| 滚动治理 | `src/renderer/src/components/chat/ChatConversation.tsx` | `src/features/Conversation/ChatList/hooks/useConversationScroll.ts`、`AutoScroll/index.tsx` | LobeHub 对用户滚动意图、spacer、keepMounted 更完整 |
| 引用稳定 | 暂无集中实现 | `src/features/Conversation/store/slices/data/stabilizeReferences.ts` | LobeHub 用 `replaceEqualDeep` 让未变子树继续复用旧引用 |

## 结论摘要

Doiy 当前的流式渲染在“文本输出平滑度”和“Markdown 增量解析”上已经比常规全量重渲染方案更克制：renderer 侧用 `useChatStreamBuffer` 将后端 delta 拆成 grapheme，再通过自适应 scheduler 分批 flush；同时用 `streamingRenderEngine + markdown-runtime` 把 Markdown 拆为 sealed blocks 与 open block，避免每次 token 都重算整段 Markdown。

LobeHub 的优势不在单点 Markdown 增量算法，而在完整对话工程体系：它有更丰富的 chunk 类型、operation 状态树、虚拟列表、滚动保持、引用稳定、工具/多模态/推理状态分层，以及按消息块局部订阅的渲染结构。Doiy 可以借鉴这些“系统级治理”能力，但不建议直接照搬 LobeHub 的复杂 Store/Agent 体系。

优先建议：

1. 先补齐消息列表虚拟化与 streaming item keep-mounted。
2. 将 `isSending && last assistant` 的判断升级为按 messageId 的 streaming 状态。
3. 引入引用稳定或更细粒度 selector，降低非目标消息在流式期间的重渲染概率。
4. 扩展 chunk/part 类型治理，尤其是 reasoning、tool、citation、image/attachment 的独立生命周期。
5. 保留 Doiy 现有 Markdown 增量 runtime，不要退回全量 Markdown 渲染。

## Doiy 当前实现

### 事件链路

Doiy 的流式链路较短：

1. main 侧 `ChatStreamService.runModelStream` 调用 pipeline。
2. pipeline 的 `agent.query.delta` 被写入 `ChatMessageService.appendTextDelta`，同时通过 IPC 发出 `chat.stream.delta`。
3. 工具事件被转换为 `chat.stream.tool`，终态转换为 `chat.stream.completed/error/cancelled`。
4. renderer 侧 `useChatStreamBuffer` 订阅 `window.workbench.onChatStreamEvent`，先缓冲 delta，再调用 `applyChatStreamEvent` 写 Zustand store。
5. `MessageBubble -> ChatMarkdownRenderer -> StreamingMarkdown` 渲染文本 part。

关键合同定义在 `src/shared/ipc.ts`：

- 消息为 `ChatMessage.parts`，part 包括 `text / thinking / tool / citation / error`。
- 流事件包括 `started / delta / tool / meta / completed / error / cancelled`。
- `delta` 只支持 `partType: text | thinking`，并允许 `fullText` 做兜底替换。

### 优点

1. **链路简单，可控性强**

   Doiy 的主进程、IPC、renderer store、渲染组件之间边界清晰。相比 LobeHub 的多 store、多 operation、多 agent executor，Doiy 更容易定位 token 丢失、终态竞态、取消流等问题。

2. **前端有字符级平滑缓冲**

   `useChatStreamBuffer` 使用 `Intl.Segmenter` 按 grapheme 拆分 delta，避免 CJK、emoji、组合字符被拆坏。flush 时根据 backlog 和 long task 压力动态调整 batch size 与间隔，避免后端 burst 直接冲击 React。

3. **Markdown 流式策略更有针对性**

   `markdown-runtime/parser.ts` 将流式 Markdown 拆为 sealed blocks 和 open block。已封口的段落、代码块、列表等可以稳定复用，只重新渲染当前 open block。这个设计比“每个 token 到来都把完整 message 交给 Markdown 组件”更适合长文本。

4. **终态 drain 做得比较稳**

   `useChatStreamBuffer` 会在 terminal event 到达时等待 pending chars 清空，再应用 completed/error/cancelled。这样能避免“最后几个字符还没 flush，消息已切 final”的可见截断。

5. **已有性能观测入口**

   `chat-markdown-telemetry`、`chat-stream-runtime`、`chat-stream-analyzer` 已经能观测 parser/runtime/message commit/backlog/long task，后续优化可以基于数据，而不是凭感觉调 interval。

### 不足

1. **消息列表没有虚拟化**

   `MessageList` 直接 `messages.map`。历史消息变多后，即使当前只流式更新最后一条，整个列表仍会参与 React reconciliation。Doiy 目前靠 `memo(MessageBubble)` 和部分引用不变降低影响，但没有 LobeHub 的 virtual list 边界。

2. **streaming 判断依赖“最后一条 assistant”**

   `MessageList` 用 `isSending && isLast && message.role === 'assistant'` 判定 streaming message。这个假设在单流、线性会话里成立，但未来如果支持并发流、分支、后台任务消息、工具子消息或中途插入 citation/tool-only 更新，会变脆。

3. **store 更新粒度仍是 session messages 数组**

   每次 delta 都会生成新的 `messagesBySession[sessionId]` 数组，并替换目标 message。非目标 message 对象大多保持引用，但 selector `selectCurrentChatMessages` 返回数组时，列表组件仍会重渲染一次。

4. **工具、引用、多模态生命周期偏薄**

   现在工具 part 有 running/done/error，citation 在最终结果时写入。相比 LobeHub，Doiy 对 reasoning timing、tool argument streaming、grounding、image/base64 upload、usage/speed/trace 等事件的建模还比较轻。

5. **滚动治理偏基础**

   `ChatConversation` 通过 `scrollIntoView` 和 `userScrolledUp` 控制自动滚动。这对短会话够用，但长会话、输入框浮层、会话切换、虚拟列表高度变化、用户选中文本时的体验不如 LobeHub 完整。

## LobeHub 实现观察

### 事件与状态模型

LobeHub 的流式入口更复杂。`createAgentExecutors.ts` 创建 `StreamingHandler`，并把模型 runtime 的 chunk 分发到 handler：

- `text`
- `reasoning`
- `reasoning_part`
- `content_part`
- `tool_calls`
- `grounding`
- `base64_image`
- `stop`

`StreamingHandler` 内部维护 output、thinkingContent、reasoningParts、contentParts、tools、image upload tasks、trace/finishType 等状态。每类 chunk 通过 callback 更新消息不同字段，例如 content、reasoning、tools、search、imageList、metadata。

这套设计的优势是：模型输出不是都挤进一个文本 delta，而是被分流到不同 UI 子系统。工具调用、联网引用、图片、多模态内容和推理过程都有独立生命周期。

### 渲染与订阅

LobeHub 的 Conversation UI 使用独立的 `ConversationStore` 和 selectors：

- Assistant message 通过 `dataSelectors.getDisplayMessageById(id)` 获取显示数据。
- `messageStateSelectors.isMessageGenerating(id)` 按 messageId 判断生成状态。
- AssistantGroup 的 `MessageContent` 直接订阅 block content 与 hasTools，避免 streaming chunk 必须从上层 props 链传下来。
- `stabilizeReferences` 使用 `replaceEqualDeep` 保持未变子树引用，避免 conversation-flow 每次 parse 都制造新对象导致 memo 失效。

这说明 LobeHub 很重视“流式期间只有目标块动，其他块尽量不动”。

### 列表与滚动

LobeHub 的 `VirtualizedList` 基于 `virtua`：

- 用 `keepMounted` 保持正在生成的 item 不被回收，避免 Markdown 动画或流式状态因 unmount/remount 重播。
- 同时 keep mounted 当前文本 selection 所在 message，避免用户选中文本时节点被虚拟列表卸载。
- `AutoScroll` 按 `atBottom && isGenerating && !isScrolling` 才滚到底，并监听最后消息 content length。
- `useConversationScroll` 处理 spacer、用户滚动意图、流式期间高度增长等细节。

这块是 Doiy 当前最值得借鉴的方向。

### Markdown 策略

LobeHub 的 Markdown 主要通过 `@lobehub/ui` 的 `Markdown` 组件，并传入：

- `animated`
- `enableStream`
- custom remark/rehype plugins
- citations
- HTML preview drawer
- custom footnotes

它的重点是组件生态和插件扩展，而不是像 Doiy 一样在本项目内实现 block-level incremental parser。AssistantGroup 还会只让最后一个 block 开启 Markdown streaming，其他 block 禁用 streaming，减少旧 block 的解析波动。

## 对比

| 维度 | Doiy | LobeHub | 判断 |
| --- | --- | --- | --- |
| 流式链路复杂度 | main IPC 到 renderer，链路短 | executor、handler、operation、conversation store 多层 | Doiy 更易维护，LobeHub 更适合复杂 agent |
| 文本平滑度 | grapheme buffer + adaptive scheduler | chunk 到 handler 后直接按内容字段更新，工具更新 throttle | Doiy 文本观感控制更细 |
| Markdown 性能 | 自研 sealed/open block runtime | UI Markdown + enableStream + block 级开关 | Doiy 对长文本更有潜力 |
| 消息状态建模 | `parts` 简洁，状态少 | content/reasoning/tools/search/image/metadata/operation 丰富 | LobeHub 更完整 |
| 重渲染控制 | memo + 外部 markdown runtime，列表仍重渲染 | selector、引用稳定、局部 block 订阅 | LobeHub 更成熟 |
| 长会话列表 | 普通 map | virtua 虚拟列表 + keepMounted | LobeHub 明显领先 |
| 滚动体验 | 基础 at-bottom 与 userScrolledUp | topic scroll persist、spacer、selection、overlay padding | LobeHub 明显领先 |
| 工具调用展示 | tool part 卡片，running/done/error | tool_calls streaming、custom streaming renderer、intervention | LobeHub 更完整 |
| 可观测性 | markdown perf/analyzer 已有 | operation/trace/usage/speed 更全 | 两者侧重点不同 |

## Doiy 可借鉴方案

### P0：按 messageId 管理 streaming 状态

现状：

```ts
const isStreamingMessage = isSending && isLast && message.role === 'assistant'
```

建议：

- 在 store 中维护 `streamingMessageIds: Set<string>` 或 `activeStreamsByMessageId`。
- `chat.stream.started` 添加 messageId，terminal event 删除 messageId。
- `MessageBubble` 通过 messageId 判断 `isStreaming`。

收益：

- 解除“最后一条消息一定是流式 assistant”的隐含假设。
- 支撑未来并发 agent、后台任务、分支消息、tool-only 消息。
- 改动小，风险低。

### P0：引入消息列表虚拟化

建议优先评估 `virtua`，因为 LobeHub 已经证明它适合聊天列表场景。

关键要求：

- streaming message 必须 `keepMounted`。
- 用户选中文本所在 message 应 keep mounted。
- 虚拟列表要兼容 Doiy 现有 `scrollToBottom`、会话切换、空状态、输入栏浮层。
- 初期可只在消息数量超过阈值时启用虚拟化，降低短会话复杂度。

收益：

- 长会话性能上限显著提高。
- 降低历史消息对当前 streaming 的干扰。

### P1：拆分消息订阅粒度

现在 `ChatConversation` 订阅当前 session 的整个 messages 数组，`MessageList` 接收完整数组。可以借鉴 LobeHub 的模式：

- 顶层列表只订阅 message ids。
- 单个 `MessageBubble` 自己按 id 订阅 message。
- 文本 part 或工具 part 再按 part key 订阅。

收益：

- delta 更新时，列表容器和非目标消息更容易跳过渲染。
- 未来工具卡片、citation、reasoning 可以独立更新。

风险：

- Zustand selector 数量增加，需要注意 shallow/equality。
- 当前 `streamingRenderEngine.resolveDeltaPartKey` 依赖 message parts 结构，需要同步调整 part key 策略。

### P1：引入引用稳定策略

LobeHub 的 `stabilizeReferences` 用 `replaceEqualDeep(prev, next)` 保持未变对象引用。Doiy 可以在两个位置评估：

- `mergeMessage` / `mergeMessagePreservingProgress` 中避免无意义替换。
- 如果未来增加 display model parser，可以在 parser 输出后做引用稳定。

当前 Doiy 的 message model 简单，不必全局引入 deep replace；更适合先做局部不可变更新审计。

### P1：丰富流式 chunk 类型

Doiy 当前 `chat.stream.delta` 只覆盖 `text/thinking`。建议逐步扩展：

- `chat.stream.reasoning.start/update/complete`：记录 reasoning 时长，UI 可显示“思考中/已思考 x 秒”。
- `chat.stream.tool.delta`：区分 tool input arguments streaming 与 tool output final，避免 running 工具卡片标题和参数抖动。
- `chat.stream.grounding`：让 citation/search 结果可早于最终 answer 出现。
- `chat.stream.media`：为图片、文件、富内容预留独立事件，而不是塞进文本或最终 meta。

注意：不要一次性照搬 LobeHub 的所有字段。Doiy 应保持 `ChatMessagePart` 的简洁，只在 UI 真的需要独立生命周期时加事件。

### P1：完善滚动治理

可借鉴 LobeHub 的做法：

- 用明确的 `atBottom / isScrolling / userScrollIntentAt` 状态替代单一 `userScrolledUp`。
- 自动滚动只在用户仍在底部且正在生成时触发。
- 会话切换时保存并恢复 scroll offset。
- 输入栏高度变化时给消息列表增加动态 padding-bottom。
- streaming 期间避免因 spacer 收缩导致视口跳动。

### P2：把性能分析接入真实开发入口

Doiy 已有 `chat-stream-runtime` 和 analyzer，但更像 story/debug runtime。建议：

- 增加开发模式开关，在真实 ChatConversation 中记录 stream perf。
- 给每次流输出记录：delta count、flush count、backlog max、long task count、message commit avg/p95、open block chars max。
- 长回复和工具密集回复各保留一组 fixtures，作为回归基准。

## 不建议照搬的点

1. **不建议照搬 LobeHub 的完整 operation tree**

   Doiy 当前目标更偏本地知识工作台，聊天链路仍可保持简单。完整 operation tree 会显著增加状态复杂度，除非 Doiy 要支持多 agent 并发、可暂停/恢复任务、人工介入等能力。

2. **不建议放弃 Doiy 的 Markdown runtime**

   Doiy 已经有 sealed/open block 的增量策略，这是当前项目的优势。LobeHub 的 Markdown 能力强在生态，不一定能替代 Doiy 的长文本性能策略。

3. **不建议把所有模型输出都拆成独立 Store 字段**

   LobeHub 的 `content/reasoning/tools/search/imageList/metadata` 适合大型聊天产品。Doiy 的 `parts` 模型更统一，建议继续保留，只对高频变化 part 做局部订阅和生命周期增强。

## 推荐实施顺序

1. **Streaming 状态改为按 messageId**
   - 预计改动：store + MessageList/MessageBubble。
   - 风险：低。

2. **消息列表虚拟化 PoC**
   - 预计改动：新增 VirtualizedMessageList，保留原 MessageList 可回退。
   - 风险：中，重点验证滚动、会话切换、复制/选中、流式 Markdown 不重播。

3. **列表 ids 与消息实体订阅拆分**
   - 预计改动：store selectors、MessageBubble 数据获取方式。
   - 风险：中。

4. **工具与 reasoning 流事件增强**
   - 预计改动：IPC contract、ChatStreamService、useChatStore、ToolCallCard/ThinkingPartView。
   - 风险：中。

5. **真实场景性能仪表**
   - 预计改动：dev-only telemetry panel 或 console reporter。
   - 风险：低。

## P0 任务拆分草案

### 任务 1：按 messageId 判断 streaming

目标：移除 `MessageList` 对“最后一条 assistant 即 streaming”的依赖。

建议改动：

- `useChatStore.ts`
  - 将 `activeStream: ActiveStreamState | null` 扩展为可查询结构，例如保留 `activeStream` 的同时新增 `streamingMessageIds: Record<string, true>`。
  - `chat.stream.started` 写入 `streamingMessageIds[event.messageId] = true`。
  - `completed/error/cancelled` 删除对应 messageId。
  - 新增 selector：`selectIsMessageStreaming(messageId)`。
- `MessageList.tsx`
  - 不再计算 `isSending && isLast && role === assistant`。
  - 传入 `message.id` 对应的 streaming 状态。
- `MessageBubble.tsx`
  - 继续只消费 `isStreaming`，避免扩散状态实现细节。

验收：

- 普通单轮流式表现不变。
- 如果 terminal event 到达后列表最后一条不是该 assistant，也不会误把其他消息切到 final/streaming。
- cancel/error/completed 都会清理 streaming 状态。

### 任务 2：消息列表虚拟化 PoC

目标：验证长会话下 React reconciliation 和 DOM 数量下降，同时不破坏流式 Markdown。

建议策略：

- 新增 `VirtualizedMessageList.tsx`，暂不删除原 `MessageList.tsx`。
- 优先用阈值开关：`messages.length > 80` 时启用虚拟化，短会话继续走原实现。
- 虚拟列表至少支持：
  - streaming message keep mounted；
  - 当前文本 selection 所在 message keep mounted；
  - 会话切换后滚到底；
  - 用户滚动离底部后不自动拉回；
  - terminal drain 后 `streamingRenderEngine.completeMessage` 正常释放 runtime。

验收：

- 构造 200 条历史消息 + 10k 字符流式回复，滚动和输出不卡顿。
- 流式过程中上下滚动，正在生成的消息不闪烁、不重播动画、不丢字符。
- 用户选中文本后滚动，selection 不因虚拟列表回收立刻丢失。

### 任务 3：真实流式性能基线

目标：在动虚拟化前后都有可比较的数据，避免“感觉变快”的幻觉。

建议记录：

- `deltaCount`
- `flushCount`
- `maxBacklogChars`
- `longTaskCount`
- `messageCommitAvgMs`
- `messageCommitP95Ms`
- `openBlockMaxChars`
- `sealedBlockCount`

输出位置可以先用 dev-only `console.info('[chat-stream-perf:summary]', ...)`，不急着做 UI 面板。

## 决策建议

如果只做一件事，先做“按 messageId 判断 streaming”。它改动小，但会把后续虚拟列表、并发 stream、工具子消息、后台任务消息的地基铺稳。

如果做一轮完整优化，推荐顺序是：

1. messageId streaming 状态。
2. 性能基线记录。
3. 虚拟列表 PoC。
4. selector 粒度拆分。
5. richer chunk lifecycle。

这样每一步都有独立收益，也都能回滚，不会一下把聊天链路变成难以调试的大工程。

## 验证指标

建议后续优化都用这些指标验收：

- 10k 字符回复时，流式期间主线程 long task 数量不持续增长。
- 20 条、200 条、1000 条历史消息下，当前 streaming message 的 commit cost 基本稳定。
- backlog 不持续扩大，terminal event 不丢尾字。
- 用户滚动离底部后，不再被新 token 强制拉回底部。
- 正在 streaming 的 Markdown 不因虚拟列表回收而动画重播或内容闪烁。
- cancel/error/completed 三种终态都能 drain pending chars 并正确释放 runtime。

## 总体判断

Doiy 当前的核心渲染策略方向是正确的，尤其是字符缓冲、自适应 flush、增量 Markdown runtime 这三点值得保留。LobeHub 更值得借鉴的是外围工程能力：长列表虚拟化、按 messageId 的生成状态、局部订阅、引用稳定、滚动治理、复杂 chunk 生命周期。

换句话说，Doiy 不需要变成 LobeHub 那样的大型聊天状态机；更合理的路线是保留现有简洁 IPC 与 parts 模型，把 LobeHub 在“长会话、高频更新、复杂消息结构”上的成熟治理能力分阶段吸收进来。
