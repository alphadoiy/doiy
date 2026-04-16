# Agent 链路精简清理（2026-04-16）

## 目标

在不引入过度设计和过度防御的前提下，清理当前 agent/chat 链路中的冗余逻辑，提升可读性与排障一致性。

## 变更

1. `AgentQueryEngine.ts`
   - 新增 `extractAssistantErrorMessage`，统一 `message_end` / `turn_end` 的错误提取逻辑，删除重复判断代码。
   - `agent.model.request` 日志改为记录实际生效模型 `model.id`，并额外保留 `requestedModel` 以便排障对照。
   - 删除 `skipKnowledgeRetrieval` 分支中的不可达兜底文案路径，仅保留必要分支，避免死逻辑。

2. `ChatStreamService.ts`
   - 移除 `normalizedAnswer !== '未生成回答。'` 的 magic string 判定，改为仅依据 `normalizedAnswer` 是否为空判定是否回填文本。

3. `useChatStore.ts`
   - 简化 `mergeMessagePreservingProgress` 条件，移除 `streaming && streaming` 的额外启发式分支，保留时间戳与可见内容两条必要规则。

## 结果

- 代码路径更短，重复逻辑减少。
- 日志“请求模型 vs 实际模型”更清晰。
- 减少字符串耦合与启发式分支，行为更直观。
