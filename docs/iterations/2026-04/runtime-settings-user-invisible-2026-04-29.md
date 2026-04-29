# Runtime 管理与设置页用户无感化迭代记录（2026-04-29）

## 背景

项目已进入多运行时阶段（Node + Python），但面向终端用户时，用户并不关心底层环境细节，只关心“当前功能能不能用”。

因此本次迭代目标是两条线并行：

1. 后端打通 Runtime Core 能力（detect / health / provision / status push）
2. 前端设置页调整为“用户无感优先”：默认展示可用性，运行时细节下沉到诊断语义

## 本次改动

### 1) Runtime Core（Main）

新增/完善：

- `RuntimeRegistry`：provider 注册、能力路由、状态汇总
- `NodeRuntimeProvider` / `PythonRuntimeProvider`
- `BundledPythonManager`：bundled Python 路径 + venv 管理
- `HealthCheckScheduler`：周期巡检
- `runtime/index.ts`：生命周期装配、状态推送、订阅管理

关键行为：

- `runtime:get-status` 返回快照并注册 sender 订阅
- 周期健康检查完成后推送 `runtime:status-changed`
- 有订阅者时定向推送；无订阅者时广播

### 2) IPC / Shared / Preload 合同

新增 Runtime 通道：

- `runtime:get-status`
- `runtime:detect`
- `runtime:health-check`
- `runtime:provision`
- `runtime:status-changed`（事件）

Shared 合同新增：

- `RuntimeStatusSnapshot`
- `RuntimeHealthCheckResult`
- `RuntimeProvisionOptions/Result`
- `RuntimeStatusChangedPayload`
- `WorkbenchApi.onRuntimeStatusChanged(...)`

Preload 新增桥接：

- `getRuntimeStatus`
- `detectRuntime`
- `healthCheckRuntime`
- `provisionRuntime`
- `onRuntimeStatusChanged`

### 3) Renderer（zustand + 设置页）

新增：

- `useRuntimeStore`：
  - `loadRuntimeStatus`
  - `detectRuntime`
  - `healthCheckRuntime`
  - `provisionRuntime`
  - `subscribeRuntimeStatus`

设置页接入 runtime 状态展示后，再按产品方向收敛到“用户无感”路径：

- 默认强调可用性反馈，不把环境细节作为主路径
- 运行时细节与诊断操作放在次级语义中（诊断区）

## 验证

- `pnpm typecheck` 通过
- `pnpm build` 通过
- 已知非阻断 warning：Wiki 相关 chunk 的循环依赖提示（历史遗留，非本次引入）

## 设计结论

1. Runtime 系统必须存在，但不应成为普通用户主心智。
2. UI 上应当“可用性优先、细节按需展开”。
3. 技术上保留完整 runtime 调试能力，产品上默认隐藏复杂度。

## 后续建议

1. 将 runtime 面板明确拆分为“可用性摘要 + 诊断折叠区”双层结构。
2. 在失败场景引导“一键修复”，避免用户直接接触 strategy/packages/venv 术语。
3. 对 provision 结果补齐结构化反馈（成功路径、失败原因、下一步建议）。
