# IPC Contract（当前实现）

版本：v0.3  
更新时间：2026-03-29

## 通用约定

1. Renderer 仅通过 `window.workbench.*` 调用，不直接访问 `ipcRenderer`。
2. 通道常量统一定义在 `src/main/ipc/channels.ts`。
3. `window.workbench` 类型声明统一定义在 `src/types/electron.d.ts`。
4. 所有 IPC 返回统一结构：`{ ok, data, error }`。
5. 失败时 `ok=false`，`data=null`，`error` 含 `code/message/details`。

## 统一返回结构

```ts
type IpcResponse<T> =
  | { ok: true; data: T; error: null }
  | {
      ok: false
      data: null
      error: { code: string; message: string; details?: unknown }
    }
```

## window:get-state

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getWindowState()
```
- 返回（`IpcResponse<WindowState>`）：
```ts
{
  ok: true
  data: {
    isPinned: boolean
    isMaximized: boolean
    isFullscreen: boolean
    isMac: boolean
  }
  error: null
}
```
- 备注：该接口当前始终返回 `ok=true`，窗口缺失时 `data` 为安全默认值。
- 处理位置：`src/main/ipc/handlers/window.ts`

## window:pin-toggle

- 请求：
```ts
{ next?: boolean }
```
- 示例调用：
```ts
const res = await window.workbench.togglePin()
const res2 = await window.workbench.togglePin(true)
```
- 成功返回（`IpcResponse<{ isPinned: boolean }>`）：
```ts
{ ok: true, data: { isPinned: boolean }, error: null }
```
- 失败错误码：
  - `WINDOW_NOT_READY`
- 处理位置：`src/main/ipc/handlers/window.ts`

## window:control

- 请求：
```ts
{ action: 'minimize' | 'maximize_or_restore' | 'close' }
```
- 示例调用：
```ts
const res = await window.workbench.controlWindow('minimize')
```
- 成功返回（`IpcResponse<{ action: WindowControlAction }>`）
- 失败错误码：
  - `WINDOW_NOT_READY`
  - `INVALID_PAYLOAD`
  - `INVALID_ACTION`
- 处理位置：`src/main/ipc/handlers/window.ts`

## tabs:new

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.newTab()
```
- 成功返回（`IpcResponse<{ tabId: string }>`）：
```ts
{ ok: true, data: { tabId: string }, error: null }
```
- 处理位置：`src/main/ipc/handlers/tabs.ts`

## tabs:activate

- 请求：
```ts
{ tabId: string }
```
- 示例调用：
```ts
const res = await window.workbench.activateTab(tabId)
```
- 成功返回（`IpcResponse<{ tabId: string }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
- 处理位置：`src/main/ipc/handlers/tabs.ts`

## tabs:close

- 请求：
```ts
{ tabId: string }
```
- 示例调用：
```ts
const res = await window.workbench.closeTab(tabId)
```
- 成功返回（`IpcResponse<{ tabId: string }>`）
- 约束：`tab-home` 不可关闭。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `TAB_PROTECTED`
- 处理位置：`src/main/ipc/handlers/tabs.ts`
