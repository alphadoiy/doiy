# Agent 工作区与工具流式实现记录（2026-04-15）

本次实现完成了 Agent query 运行链路的关键落地：

1. 主进程 `AgentQueryEngine` 接入 Vercel AI SDK `streamText`，并消费 `fullStream` 事件。
2. 新增只读工具：`read`、`glob`、`rg`、`web_fetch`，统一通过工作区根目录约束访问范围。
3. 扩展 Agent 流式协议，新增工具生命周期事件：
   - `agent.query.tool.start`
   - `agent.query.tool.delta`
   - `agent.query.tool.complete`
   - `agent.query.tool.error`
4. 保持 `agent.query.delta` 为纯文本增量事件。
5. 工具事件中引入 `state` 语义，约定仅在 `state = 'result'` 时消费完整工具结果。
6. 在 PreferenceService 中补充 `additionalWorkingDirectories` 持久化读写能力，为工作区扩展目录提供配置基础。
