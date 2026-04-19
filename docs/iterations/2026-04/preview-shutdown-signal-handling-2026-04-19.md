# Preview 退出流程修复（2026-04-19）

## 问题

在 `pnpm start`（`electron-vite preview`）场景下，首次 `Ctrl+C` 后仅看到 worker 退出日志，进程未完整退出，通常需要再次 `Ctrl+C`。

## 根因

主进程没有显式处理 `SIGINT`/`SIGTERM`，导致终止信号在 preview 场景下未稳定触发统一退出流程；同时 worker 正常关停时也按告警级别输出，干扰判断。

## 变更

1. 在 `src/main/index.ts` 增加 `SIGINT` / `SIGTERM` 监听，统一调用 `app.quit()`，并通过幂等标记防止重复触发。
2. 在 `src/main/workers/WorkerManager.ts` 增加 `isStopping` 标记，应用关停阶段的 worker 退出日志改为 info（`worker exited during shutdown`），仅非预期退出保留 warn。

## 结果

`pnpm start` 下首个 `Ctrl+C` 即可触发完整退出链路，worker 退出日志语义也与预期一致。

## 后续优化（同日）

为避免退出后日志“尾巴”刷到 shell prompt 后方，进一步将关停阶段日志静默处理：

1. 移除主进程 `SIGINT/SIGTERM` 处理中的额外日志输出。
2. worker `exit` 事件在 `isStopping` 阶段不再输出日志。
3. `stopWorkers()` 不再输出“workers stopped”日志。
4. 将 `isStopping` 置位前移到 `SIGINT/SIGTERM` 收到的第一时间（`app.quit()` 之前），避免 `will-quit` 前发生的 worker 退出被误记为异常日志。
