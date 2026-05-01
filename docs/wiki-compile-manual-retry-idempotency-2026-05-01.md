# Wiki 编译手动重试与幂等调度优化（2026-05-01）

## 问题

`scheduleWikiCompileForSource` 会基于 `sourceId + contentHash` 生成固定 `idempotencyKey`。  
当用户在内容未变化时手动重试，任务会命中旧映射并返回历史 job，导致“看起来已调度，实际未重新执行”。

## 调整

1. 手动触发（`trigger === 'manual'`）不再使用幂等键，始终创建新的 `wiki_compile` 任务。
2. 调度日志新增 `jobId`，并将状态从固定 `queued` 改为：
   - `queued`：真正新入队
   - `deduped`：命中幂等复用历史 job
3. `AgentOrchestrator` 新增 `startJobWithMeta`，返回 `{ job, deduped }`；保留 `startJob` 兼容原调用方。

## 结果

- 手动“重新生成 Wiki”在相同 content hash 下也会重新执行。
- 非手动触发（如 upload）仍保留幂等去重。
- 日志可直接区分“真入队”与“幂等复用”。
