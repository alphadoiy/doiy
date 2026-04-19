# Agent Worker API Key 对齐主链路

日期：2026-04-19

## 背景

`agent-worker` 之前读取 `preferences.json` 时将 `token` 固定为 `undefined`，导致 worker 链路无法携带 provider API key。

## 变更

1. 扩展 `AgentWorkerRequest.init` 协议（`src/shared/worker-protocol.ts`）：
   - 新增 `providerToken?: string | null`
2. `WorkerManager` 初始化 worker 时注入主进程解密后的 token：
   - 文件：`src/main/workers/WorkerManager.ts`
   - 通过 `loadProviderToken(app)` 获取（失败时回退为 `null`，避免启动中断）
3. `agent-worker` 在内存配置中保存并使用该 token：
   - 文件：`src/main/workers/agent-worker.ts`
   - `getApiKey` 现在可与主链路一致返回 token

## 结果

- worker 端不再固定 `undefined` API key。
- 与主链路在“携带 provider token 调用模型”这一点上保持一致。
