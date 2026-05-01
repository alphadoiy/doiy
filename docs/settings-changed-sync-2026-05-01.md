# settingsChanged 同步机制（2026-05-01）

## 背景

此前聊天发送依赖 `useChatStore` 内存中的 `model`。当设置页更新 model 并保存后，聊天侧未立即同步，可能继续使用旧模型。

## 本次改动

1. 新增 IPC 事件 `settings:changed`（Main -> Renderer）。
2. 设置保存成功后由主进程广播 `SettingsChangedPayload`：
   - `provider?: ProviderSettings`
   - `chatModel?: ChatModelSettings`
   - `embedding?: EmbeddingSettings`
3. preload 暴露 `window.workbench.onSettingsChanged(listener)`。
4. `useChatStore` 在 `bootstrapChat` 建立订阅，收到 `chatModel` 变更后立即更新本地 `model`。
5. `useSettingsStore` 在 `load` 建立订阅，收到变更后同步 UI 展示值。
6. 聊天发送逻辑移除“发送前再次拉取 model 配置”的兜底读取，改为依赖状态同步。

## 效果

- 设置页保存 model 后，聊天发送立即使用新模型。
- 其他窗口/外部触发的设置保存，也会通过事件同步到当前 renderer 状态。
