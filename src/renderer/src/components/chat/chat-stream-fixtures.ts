import type {
  ChatMessage,
  ChatMessagePart,
  ChatMessageToolPart,
  ChatSession,
} from '@/shared/ipc'

const sessionId = 'ladle-chat-stream'
const streamId = 'ladle-stream-1'
const assistantMessageId = 'assistant-1'
const userMessageId = 'user-1'

const session: ChatSession = {
  id: sessionId,
  title: 'Ladle 对话流调试',
  titleSource: 'manual',
  createdAt: 1,
  updatedAt: 1,
  lastMessageAt: 1,
  archivedAt: null,
}

const userMessage: ChatMessage = {
  id: userMessageId,
  sessionId,
  role: 'user',
  status: 'done',
  parts: [{ type: 'text', partId: 'text-1', text: '帮我整理这篇项目复盘，保留重点，最后给出可以执行的行动项。' }],
  createdAt: 1,
  updatedAt: 1,
}

function makeHistoryMessages(count: number): ChatMessage[] {
  const messages: ChatMessage[] = []
  const pairCount = Math.floor(count / 2)

  for (let index = 0; index < pairCount; index += 1) {
    const createdAt = 10 + index * 2
    messages.push({
      id: `history-user-${index}`,
      sessionId,
      role: 'user',
      status: 'done',
      parts: [{ type: 'text', partId: 'text-1', text: `历史问题 ${index + 1}：请总结上一轮项目记录的关键变化。` }],
      createdAt,
      updatedAt: createdAt,
    })
    messages.push({
      id: `history-assistant-${index}`,
      sessionId,
      role: 'assistant',
      status: 'done',
      parts: [{
        type: 'text',
        partId: 'text-1',
        text: `历史回答 ${index + 1}：已记录关键变化、风险和下一步行动。这里保留一段较短文本，用来验证长会话下非目标消息是否保持稳定。`,
      }],
      createdAt: createdAt + 1,
      updatedAt: createdAt + 1,
    })
  }

  return messages
}

const emptyAssistantMessage: ChatMessage = {
  id: assistantMessageId,
  sessionId,
  role: 'assistant',
  status: 'streaming',
  parts: [],
  createdAt: 2,
  updatedAt: 2,
}

type ToolStatus = ChatMessageToolPart['status']

function searchTool(status: ToolStatus): ChatMessageToolPart {
  return {
    type: 'tool',
    toolCallId: 'knowledge-search',
    toolName: 'knowledge_search',
    status,
    input: JSON.stringify({ query: '项目复盘 关键结论 行动项', limit: 4 }, null, 2),
    output: status === 'done'
      ? JSON.stringify({ totalResults: 4, summary: '覆盖目标、风险、行动项和复盘结论。' }, null, 2)
      : undefined,
    display: {
      title: '搜索知识库：项目复盘 关键结论 行动项',
      detail: status === 'running' ? '运行中' : '4 条结果',
      expandable: true,
      variant: 'search',
    },
  }
}

function outlineTool(status: ToolStatus): ChatMessageToolPart {
  return {
    type: 'tool',
    toolCallId: 'doc-outline',
    toolName: 'doc_outline',
    status,
    input: JSON.stringify({ document: '项目复盘.md', depth: 2 }, null, 2),
    output: status === 'done' ? '识别到 3 个章节：背景、复盘结论、下一步行动。' : undefined,
    display: {
      title: '读取文档大纲',
      detail: status === 'running' ? '运行中' : '3 个章节',
      expandable: true,
      variant: 'read',
    },
  }
}

const finalAssistantParts: ChatMessagePart[] = [
  {
    type: 'thinking',
    partId: 'thinking-1',
    text: '我会先确认复盘里真正需要保留的结论，再把行动项压缩成负责人可以直接接手的表达。',
  },
  searchTool('done'),
  {
    type: 'text',
    partId: 'text-1',
    text: '我先把材料里的重复表达收束了一遍。当前最重要的结论是：项目方向没有问题，但协作节奏和验收标准需要更早对齐。',
  },
  outlineTool('done'),
  {
    type: 'text',
    partId: 'text-2',
    text: '\n\n建议下一步这样写：\n\n1. 明确每个里程碑的负责人和验收口径。\n2. 把风险同步提前到计划阶段，而不是等交付前集中处理。\n3. 每周保留一次 20 分钟的结论校准，减少后续返工。',
  },
  {
    type: 'citation',
    title: '项目复盘.md',
    documentId: 'project-review',
    documentName: '项目复盘.md',
    paragraph: 4,
    quote: '验收标准需要更早对齐。',
  },
]

const completedAssistantMessage: ChatMessage = {
  ...emptyAssistantMessage,
  status: 'done',
  parts: finalAssistantParts,
  updatedAt: 99,
}

type ScriptItem =
  | { kind: 'delta'; partType: 'text' | 'thinking'; text: string }
  | { kind: 'tool'; part: ChatMessageToolPart }

const script: ScriptItem[] = [
  {
    kind: 'delta',
    partType: 'thinking',
    text: '我会先确认复盘里真正需要保留的结论，',
  },
  {
    kind: 'delta',
    partType: 'thinking',
    text: '再把行动项压缩成负责人可以直接接手的表达。',
  },
  { kind: 'tool', part: searchTool('running') },
  { kind: 'tool', part: searchTool('done') },
  {
    kind: 'delta',
    partType: 'text',
    text: '我先把材料里的重复表达收束了一遍。',
  },
  {
    kind: 'delta',
    partType: 'text',
    text: '当前最重要的结论是：项目方向没有问题，',
  },
  {
    kind: 'delta',
    partType: 'text',
    text: '但协作节奏和验收标准需要更早对齐。',
  },
  { kind: 'tool', part: outlineTool('running') },
  { kind: 'tool', part: outlineTool('done') },
  {
    kind: 'delta',
    partType: 'text',
    text: '\n\n建议下一步这样写：\n\n1. 明确每个里程碑的负责人和验收口径。\n',
  },
  {
    kind: 'delta',
    partType: 'text',
    text: '2. 把风险同步提前到计划阶段，而不是等交付前集中处理。\n',
  },
  {
    kind: 'delta',
    partType: 'text',
    text: '3. 每周保留一次 20 分钟的结论校准，减少后续返工。',
  },
]

const longSections = [
  '这是一段用于观察长流式渲染的模拟回答。它刻意保留较多 Markdown 结构、中文标点、列表和段落，让渲染过程更接近真实长回复，而不是几个短句的演示。',
  '首先，项目复盘需要把事实、判断和行动项拆开。事实描述应该回答发生了什么，判断部分说明为什么重要，行动项则要明确负责人、时间点和验收标准。',
  '其次，长文本流式输出最容易暴露的问题并不总是浏览器 paint，而是 JavaScript 层面的重复计算。每次 delta 进入 store 后，React 会重新执行相关组件，Markdown 也可能重新解析当前完整文本。',
  '如果内容持续增长，单个 text part 会越来越长。此时即使浏览器只绘制新增文字，Markdown parse、React render、布局测量和滚动容器更新仍然可能成为主要成本。',
  '一个可观察的指标看板应该同时看事件层、store 层、渲染层和内容层。事件层关注发出了多少 delta，store 层关注 selector 更新次数，渲染层关注组件 render 次数，内容层关注字符增长和 backlog。',
  '在真实应用里，用户感知通常来自两个方向：一是输出是否持续、均匀、不卡顿；二是页面是否还能响应输入、滚动和点击。单纯看平均吞吐并不足够，还要看瞬时吞吐和 backlog 是否持续累积。',
  '如果 backlog 持续变大，说明事件输入速度超过了 buffer 和渲染消费速度。短时间 backlog 是正常的，持续增长才需要警惕。此时可以考虑降低 flush 频率、增加每次 flush 的字符量，或切换 streaming 期间的渲染策略。',
  '对于 Markdown，常见优化是 streaming 期间先用 plain text 或较轻的 renderer，完成后再切换为完整 Markdown。另一个方向是把长回复切成多个稳定 part，避免每次都重新解析一个越来越大的字符串。',
  '工具调用卡片的性能模型和文本不同。工具事件通常频率低，主要成本来自展开区域、代码块、图标和动画。它们适合按 toolCallId 做稳定更新，并让卡片本身 memo 化。',
  '这个 Ladle 场景的目标不是给出绝对性能结论，而是提供一个可重复的观察台。你可以打开浏览器 Performance、React Profiler 和 paint flashing，同时对照这里的指标，看问题发生在哪一层。',
]

function repeatLongAnswer(repetitions = 10): string {
  return Array.from({ length: repetitions }, (_, round) => {
    const prefix = `\n\n## 第 ${round + 1} 轮观察\n\n`
    const body = longSections.map((section, index) => `${index + 1}. ${section}`).join('\n\n')
    return `${prefix}${body}`
  }).join('')
}

function chunkText(text: string, chunkSize: number): string[] {
  const chunks: string[] = []
  for (let index = 0; index < text.length; index += chunkSize) {
    chunks.push(text.slice(index, index + chunkSize))
  }
  return chunks
}

function makeLongScript(): ScriptItem[] {
  const longText = repeatLongAnswer(48)
  const chunks = chunkText(longText, 64)
  const items: ScriptItem[] = [
    {
      kind: 'delta',
      partType: 'thinking',
      text: '我会生成一段较长的结构化回复，用来观察 store 更新、Markdown 渲染和浏览器绘制之间的差异。',
    },
    { kind: 'tool', part: searchTool('running') },
    { kind: 'tool', part: searchTool('done') },
  ]

  chunks.forEach((chunk, index) => {
    if (index === Math.floor(chunks.length * 0.36)) {
      items.push({ kind: 'tool', part: outlineTool('running') })
    }
    if (index === Math.floor(chunks.length * 0.42)) {
      items.push({ kind: 'tool', part: outlineTool('done') })
    }
    items.push({ kind: 'delta', partType: 'text', text: chunk })
  })

  return items
}

const longScript = makeLongScript()
const longFinalAssistantParts: ChatMessagePart[] = [
  {
    type: 'thinking',
    partId: 'thinking-1',
    text: '我会生成一段较长的结构化回复，用来观察 store 更新、Markdown 渲染和浏览器绘制之间的差异。',
  },
  searchTool('done'),
  outlineTool('done'),
  {
    type: 'text',
    partId: 'text-1',
    text: longScript
      .filter((item): item is Extract<ScriptItem, { kind: 'delta' }> => item.kind === 'delta' && item.partType === 'text')
      .map((item) => item.text)
      .join(''),
  },
]

type StreamScenario = {
  title: string
  script: ScriptItem[]
  finalParts: ChatMessagePart[]
  tickMs: number
}

const defaultScenario: StreamScenario = {
  title: 'AI 对话流调试',
  script,
  finalParts: finalAssistantParts,
  tickMs: 460,
}

const longScenario: StreamScenario = {
  title: '长内容流式压测',
  script: longScript,
  finalParts: longFinalAssistantParts,
  tickMs: 36,
}

const fadeInText = [
  '这是一段专门用来观察字符 fade-in 的流式回复。',
  '它不会插入标题、列表或代码块，因此会一直走普通段落的逐字符入场路径。',
  '你应该能看到新出现的字符带着非常轻的透明度和位移变化进入，完成后仍然保持普通文本排版。',
  '如果系统开启了 reduced motion，这个动画会自动关闭，只保留稳定的文本输出。',
].join('')

const fadeInScript: ScriptItem[] = chunkText(fadeInText, 8).map((text) => ({
  kind: 'delta',
  partType: 'text',
  text,
}))

const fadeInScenario: StreamScenario = {
  title: '字符 Fade-in 动画验证',
  script: fadeInScript,
  finalParts: [{ type: 'text', partId: 'text-1', text: fadeInText }],
  tickMs: 80,
}

const inlineCodeText = [
  '这段回复用于验证行内代码的流式动画。',
  '普通文本、`inline code`、**加粗文本** 和 `pnpm -s typecheck` 应该以一致的 fade-in 节奏出现。',
  '如果行内代码立即显示，而旁边正文仍在淡入，就说明 markdown 叶子节点没有统一进入动画链路。',
  '\n\n```ts\nconst animated = markdownNode.type === "inlineCode"\n```\n\n代码块保持高亮渲染，不参与行内字符动画。',
].join('')

const inlineCodeScript: ScriptItem[] = chunkText(inlineCodeText, 7).map((text) => ({
  kind: 'delta',
  partType: 'text',
  text,
}))

const inlineCodeScenario: StreamScenario = {
  title: '行内代码 Fade-in 验证',
  script: inlineCodeScript,
  finalParts: [{ type: 'text', partId: 'text-1', text: inlineCodeText }],
  tickMs: 72,
}

const finalOnlyText = [
  '这是一个没有任何 text delta 的终态消息。',
  '它直接通过 completed 事件携带最终 parts，用来验证最终内容不会依赖 streaming runtime 的 append 缓存。',
  '\n\n- 终态文本应该稳定显示。',
  '- citation 应该跟在正文之后。',
].join('')

const finalOnlyScenario: StreamScenario = {
  title: '仅终态消息验证',
  script: [],
  finalParts: [
    {
      type: 'text',
      partId: 'text-1',
      text: finalOnlyText,
    },
    {
      type: 'citation',
      title: '终态来源.md',
      documentId: 'final-only-source',
      documentName: '终态来源.md',
      paragraph: 2,
      quote: 'completed 事件携带最终 parts。',
    },
  ],
  tickMs: 72,
}

export {
  assistantMessageId,
  completedAssistantMessage,
  defaultScenario,
  emptyAssistantMessage,
  fadeInScenario,
  finalOnlyScenario,
  inlineCodeScenario,
  longScenario,
  makeHistoryMessages,
  script,
  session,
  sessionId,
  streamId,
  type ScriptItem,
  type StreamScenario,
  type ToolStatus,
  userMessage,
}
