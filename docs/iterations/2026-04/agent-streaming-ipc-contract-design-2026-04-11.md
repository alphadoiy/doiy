# Agent 流式 IPC 合同设计（2026-04-11）

## 背景

当前 Agent IPC 已具备以下能力：

- 请求/响应式任务调用：`agent:start-job`、`agent:query`、`agent:rebuild-index`、`agent:run-lint`
- 主进程推送事件：`agent:task-status-changed`、`agent:task-log-appended`、`agent:scheduled-task-fired`
- Main 层统一 Agent runtime：`AgentOrchestrator`、`AgentJobQueue`、`AgentRunLogger`、`AgentScheduler`

对于后续真实模型接入与流式回答场景，现有合同还缺少一套专门的 **流式消息生命周期协议**。本设计用于明确：

1. 流式事件如何表达完整生命周期
2. 如何确保事件归属明确，不发生串流或误归档
3. 如何支持后续新增事件类型而不破坏现有协议
4. 如何与现有 `AgentJob` / `AgentTaskStatus` 体系协同

---

## 设计目标

### 1. 完整生命周期

每一个流式会话都必须可被事件序列完整重建，满足：

- 有明确起点
- 有若干中间更新事件
- 有唯一终点（完成 / 失败 / 取消）
- 终点后不再继续派发事件

### 2. 归属清晰

每一个事件必须能被明确归属于：

- 哪个 trace
- 哪个 job
- 哪个 stream
- （可选）哪个 renderer 视图实例

### 3. 易扩展

未来新增事件类型（如工具调用、检索阶段、推理阶段、结构化块、富引用块）时：

- 不需要增加新的 IPC 推送通道
- 不需要破坏旧事件合同
- Renderer 可通过注册机制按 `kind` 扩展处理逻辑

### 4. 与现有架构兼容

- 保持 `IpcResponse<T>` 作为请求/响应边界
- 保持 Main -> Renderer 事件推送模式
- 不把 provider / SSE / SDK 的细节泄漏到 Renderer

---

## 推荐建模：Trace -> Job -> Stream -> View

为确保事件归属明确，推荐引入分层标识，而不是仅依赖单一事件名。

### Trace

一组相关 Agent 操作的上层关联标识。

用途：

- 调试与审计
- 串联一次完整用户交互链路
- 后续跨任务聚合分析

当前可直接复用已有 `AgentJob.traceId`。

### Job

一次后台任务或一次 query 的任务级实体。

用途：

- 与任务队列、状态管理、重试、取消对齐
- 与现有 `AgentTaskStatus` 体系兼容

当前可直接复用已有 `AgentJob.id`。

### Stream

一次实际流式输出会话，是流式事件的最小归属单位。

用途：

- Renderer 侧归并 chunk / meta / completion
- 取消控制
- 顺序恢复与重放

建议新增：`streamId`。

### View（可选）

如果未来同一 stream 会被多个视图消费，或存在标签页并行打开同一任务结果的情况，可加入 `clientViewId`。

用途：

- 限定事件消费范围
- 避免多个视图重复处理同一个 stream

当前阶段可选，不作为第一批协议必需字段。

---

## 为什么需要“层级状态”

这里建议区分 **层级身份** 与 **层级状态**。

### 必须有：层级身份

事件至少应携带：

- `streamId`：最小归属单位
- `jobId`：对应任务
- `traceId`：跨任务关联
- `runId`：执行期定位（如已有）

其中：

- Renderer 的流式 UI 状态应以 `streamId` 为主键维护
- 列表页、审计页、任务面板可使用 `jobId` / `traceId` 聚合展示

### 建议保留：两层状态机

不建议把每个层级都建成复杂状态机。当前足够的状态层次是：

1. **Job 层状态**：复用现有 `AgentTaskStatus`
2. **Stream 层状态**：为流式生命周期新增 `AgentStreamStatus`

```ts
type AgentStreamStatus =
  | 'initializing'
  | 'streaming'
  | 'completed'
  | 'failed'
  | 'cancelled'
```

这样即可满足：

- Job 关注任务调度与执行状态
- Stream 关注用户当前可见的流式会话状态

不建议在当前阶段引入 Trace 层状态机，收益较低、维护成本较高。

---

## 推荐协议：统一事件封套

推荐所有流式事件共享同一个基础封套。

```ts
type AgentStreamLifecycleStage = 'start' | 'update' | 'complete' | 'error'

interface AgentStreamEventBase {
  eventId: string
  streamId: string
  jobId: string
  traceId: string
  runId?: string
  clientViewId?: string
  kind: string
  stage: AgentStreamLifecycleStage
  seq: number
  version: 1
  timestamp: number
}
```

### 字段说明

- `eventId`：单个事件唯一 id，用于去重、日志排查
- `streamId`：流的主键，事件归属核心字段
- `jobId`：对应 `AgentJob.id`
- `traceId`：对应 `AgentJob.traceId`
- `runId`：执行轮次 / provider 调用实例标识
- `clientViewId`：可选，限制事件由哪个 renderer 视图消费
- `kind`：事件类型字符串，支持未来扩展
- `stage`：该事件在生命周期中的阶段
- `seq`：单个 stream 内严格递增的序号
- `version`：协议版本，便于前向兼容
- `timestamp`：事件生成时间戳

---

## 推荐协议：事件类型采用 kind + payload 映射

推荐通过 `kind` 区分语义，`payload` 承载具体数据。

```ts
type AgentStreamEventPayloadMap = {
  'agent.query.start': {
    question: string
    mode: 'global' | 'focused'
    contextDocumentIds?: string[]
  }

  'agent.query.delta': {
    delta: string
    fullText?: string
  }

  'agent.query.meta': {
    citations: AgentCitation[]
  }

  'agent.query.complete': {
    final: AgentQueryResult
    finishReason: 'stop' | 'length' | 'cancelled'
  }

  'agent.query.error': {
    error: {
      code: string
      message: string
      details?: unknown
    }
  }
}

type AgentStreamEvent<
  K extends keyof AgentStreamEventPayloadMap = keyof AgentStreamEventPayloadMap,
> = AgentStreamEventBase & {
  kind: K
  payload: AgentStreamEventPayloadMap[K]
}
```

### 为什么不建议直接传原始文本 chunk

如果直接发送纯字符串：

- 无法表达生命周期
- 无法表达引用、工具调用、阶段切换等扩展信息
- 无法在后续引入结构化块而不破坏旧逻辑

因此推荐统一发送 JSON 事件，而不是裸文本。

---

## 流式生命周期约束

对于同一个 `streamId`，协议应保证以下不变式：

1. 第一条事件必须是 `stage='start'`
2. 中间允许 0..N 条 `stage='update'`
3. 终点必须是且仅是以下之一：
   - `stage='complete'`
   - `stage='error'`
4. 终点之后不得继续派发任何事件
5. `seq` 在单个 stream 内必须严格递增

### 推荐的最小序列

正常完成：

```ts
start -> delta* -> meta* -> complete
```

失败：

```ts
start -> delta* -> error
```

取消：

```ts
start -> delta* -> complete(finishReason='cancelled')
```

### 为什么取消建议走 complete 而不是 error

取消通常是用户主动操作，不属于异常失败。把取消建模为：

- `stage='complete'`
- `finishReason='cancelled'`

更利于：

- UI 统一收尾逻辑
- 状态统计区分“失败”和“用户停止”
- 避免把正常交互误记为错误

---

## Job 状态与 Stream 状态的协同

当前已有：

```ts
type AgentTaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'retrying'
```

推荐新增：

```ts
type AgentStreamStatus =
  | 'initializing'
  | 'streaming'
  | 'completed'
  | 'failed'
  | 'cancelled'
```

### 职责边界

#### Job 状态

关注任务执行层：

- 是否入队
- 是否开始执行
- 是否成功 / 失败 / 取消
- 是否需要重试

#### Stream 状态

关注用户可见的流式会话层：

- 是否开始流式输出
- 是否仍在持续输出
- 是否完成 / 失败 / 取消

### 推荐关系

- `AgentJob.status = running` 时，stream 可能是 `initializing` 或 `streaming`
- `AgentJob.status = succeeded` 时，stream 应已进入 `completed`
- `AgentJob.status = failed` 时，stream 应已进入 `failed`
- `AgentJob.status = cancelled` 时，stream 应进入 `cancelled` 或 `completed(finishReason='cancelled')`

说明：

- Job 是调度与持久化语义
- Stream 是交互与展示语义
- 两者关联，但不强行完全等价

---

## IPC 通道建议

### 请求/响应型通道

建议新增：

#### `agent:query-stream`

请求：

```ts
{
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
  clientViewId?: string
}
```

成功返回：

```ts
IpcResponse<{
  streamId: string
  job: AgentJob
}>
```

作用：

- 校验输入
- 创建 Job / Stream
- 立即返回 `streamId`
- 真正的输出通过事件推送完成

#### `agent:cancel-query-stream`

请求：

```ts
{ streamId: string }
```

成功返回：

```ts
IpcResponse<{ success: boolean; streamId: string }>
```

作用：

- 通过 `streamId` 找到对应流
- 中止上游 provider / network / AbortController
- 触发终止事件并清理资源

### 事件推送型通道

建议新增统一流事件通道：

#### `agent:query-stream-event`

方向：Main -> Renderer

payload：

```ts
AgentStreamEvent
```

建议：

- 所有流式 query 事件只走这一条推送通道
- 不为 delta / meta / complete 分裂出多个 IPC channel

理由：

- 通道稳定
- 协议扩展只需新增 `kind`
- preload API 更简单

---

## Renderer 侧推荐：注册式事件机制

为支持未来扩展，Renderer 不应只写一个 `switch(kind)` 的巨大函数，而应提供注册机制。

示例：

```ts
type AgentStreamEventHandler<
  K extends keyof AgentStreamEventPayloadMap = keyof AgentStreamEventPayloadMap,
> = (event: AgentStreamEvent<K>) => void

class AgentStreamEventRegistry {
  private handlers = new Map<string, AgentStreamEventHandler<any>[]>()

  register<K extends keyof AgentStreamEventPayloadMap>(
    kind: K,
    handler: AgentStreamEventHandler<K>,
  ) {
    const list = this.handlers.get(kind) ?? []
    list.push(handler)
    this.handlers.set(kind, list)

    return () => {
      const next = (this.handlers.get(kind) ?? []).filter((item) => item !== handler)
      this.handlers.set(kind, next)
    }
  }

  dispatch(event: AgentStreamEvent) {
    const list = this.handlers.get(event.kind) ?? []
    for (const handler of list) handler(event as never)
  }
}
```

### 好处

1. 新事件类型只需新增 `kind` 与 handler，不影响旧逻辑
2. 领域功能可按模块注册，而不是集中堆在一个 reducer 里
3. 未识别事件可直接忽略，具备前向兼容能力

### 适合的扩展示例

后续如果新增：

- `agent.query.tool-call`
- `agent.query.retrieval-start`
- `agent.query.retrieval-complete`
- `agent.query.reasoning-summary`
- `agent.query.structured-block`

只需要：

1. 扩展 `AgentStreamEventPayloadMap`
2. 在 Renderer 注册对应 handler

无需改动通道设计。

---

## Main 侧资源清理约束

为了确保生命周期闭环，Main 在 stream 终止时必须执行清理。

### 推荐维护的运行时映射

```ts
Map<streamId, {
  jobId: string
  traceId: string
  runId?: string
  abortController: AbortController
  seq: number
  status: AgentStreamStatus
}>
```

### 必须清理的时机

- `complete`
- `error`
- `cancelled`

### 必须清理的资源

- `AbortController`
- stream 对应的定时器 / 节流器
- 缓存的 fullText buffer（如有）
- stream registry / map 记录
- 可能存在的 listener 引用

### 约束

终止事件发出后，Main 不得继续为该 `streamId` 派发任何事件。

---

## Backpressure / 节流建议

在 Electron IPC 中，不建议每个 token 都单独发送一次事件。推荐：

- 按时间窗口合并（如 30~60ms）
- 或按字符 / token 阈值合并
- 统一以 `delta` 事件发送追加内容

Renderer 收到后：

- 用 `streamId` 定位流
- 把 `delta` 追加到本地缓冲
- UI 层可根据需要再做一次渲染节流

这样可减少：

- IPC 频率过高
- React 高频重渲染
- 长回答时的 UI 抖动

---

## 错误处理建议

区分三类错误：

### 1. 启动错误

在 `agent:query-stream` 的同步返回阶段报错：

- 参数无效
- 模型不可用
- 权限 / 配额不满足

走现有：

```ts
IpcResponse<T>
```

### 2. 流中技术错误

在流式过程中发生：

- 上游网络断开
- provider stream 中断
- 主进程内部处理失败

推荐使用：

```ts
kind: 'agent.query.error'
stage: 'error'
```

### 3. 用户取消

不视为异常错误，推荐：

```ts
kind: 'agent.query.complete'
stage: 'complete'
payload.finishReason = 'cancelled'
```

---

## 对 `src/shared/ipc.ts` 的推荐增量

建议后续将以下类型沉入 `src/shared/ipc.ts`：

- `AgentStreamStatus`
- `AgentStreamLifecycleStage`
- `AgentStreamEventBase`
- `AgentStreamEventPayloadMap`
- `AgentStreamEvent`
- `StartAgentQueryStreamInput`
- `CancelAgentQueryStreamResult`

这样可让：

- Main handler
- preload bridge
- renderer store
- 组件层

共享同一套合同定义。

---

## 对 `preload` 的推荐 API 形态

建议后续暴露：

```ts
queryAgentStream: (input: StartAgentQueryStreamInput) => Promise<IpcResponse<{ streamId: string; job: AgentJob }>>
cancelAgentQueryStream: (streamId: string) => Promise<IpcResponse<{ success: boolean; streamId: string }>>
onAgentQueryStreamEvent: (listener: (payload: AgentStreamEvent) => void) => (() => void)
```

保持与当前：

- `onThumbnailStatusChanged`
- `onAgentTaskStatusChanged`
- `onAgentTaskLogAppended`

相同的 listener/dispose 风格，避免内存泄漏。

---

## 对文档合同的推荐写法

在 `docs/references/ipc-contract.md` 中，建议将流式 IPC 分为两类：

1. **命令型 IPC**：使用 `IpcResponse<T>`
2. **事件型 IPC**：使用带 `kind` 的结构化事件 union

并明确以下约束：

- `streamId` 是流事件的最小归属单位
- 单个 `streamId` 内，`seq` 严格递增
- 生命周期只能是：`start -> update* -> complete|error`
- 完成 / 错误 / 取消后不再派发事件
- 未识别 `kind` 必须允许忽略，保证前向兼容

---

## 最终建议

### 必须落地

1. 为流式 query 引入 `streamId`
2. 流事件统一采用 `AgentStreamEventBase + kind + payload`
3. 保留两层状态：`AgentTaskStatus` + `AgentStreamStatus`
4. 使用单一事件推送通道 `agent:query-stream-event`
5. 通过 Renderer 注册机制支持事件扩展

### 当前不建议过度设计

1. 不建议为每个层级都建复杂状态机
2. 不建议为每种流事件拆独立 IPC 通道
3. 不建议把 provider/SSE 原始协议直接暴露给 Renderer
4. 不建议仅使用纯文本 chunk，后续扩展成本过高

---

## 一句话结论

要保证事件归属与可扩展性，推荐采用：

- **层级身份**：`traceId -> jobId -> streamId -> clientViewId?`
- **双层状态**：`Job` 状态 + `Stream` 状态
- **统一事件封套**：`kind + stage + seq + payload`
- **注册式扩展**：新增事件只加 `kind` 与 handler，不改 IPC 通道结构

这套模型足以支持当前流式回答，也能为后续工具调用、检索阶段、结构化输出等 Agent 能力扩展预留稳定边界。
