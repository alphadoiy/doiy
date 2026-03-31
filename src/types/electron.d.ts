type IpcError = {
  code: string
  message: string
  details?: unknown
}

type IpcSuccess<T> = {
  ok: true
  data: T
  error: null
}

type IpcFailure = {
  ok: false
  data: null
  error: IpcError
}

type IpcResponse<T> = IpcSuccess<T> | IpcFailure

type WindowState = {
  isPinned: boolean
  isMaximized: boolean
  isFullscreen: boolean
  isMac: boolean
}

type WindowControlAction = 'minimize' | 'maximize_or_restore' | 'close'

type WindowPinState = { isPinned: boolean }
type WindowControlResult = { action: WindowControlAction }
type TabResult = { tabId: string }

interface WorkbenchApi {
  getWindowState: () => Promise<IpcResponse<WindowState>>
  togglePin: (next?: boolean) => Promise<IpcResponse<WindowPinState>>
  controlWindow: (action: WindowControlAction) => Promise<IpcResponse<WindowControlResult>>
  newTab: () => Promise<IpcResponse<TabResult>>
  activateTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  closeTab: (tabId: string) => Promise<IpcResponse<TabResult>>
  showTabContextMenu: (tabId: string, isHome: boolean) => Promise<IpcResponse<{ action: string | null }>>
}

declare global {
  interface Window {
    workbench?: WorkbenchApi
  }
}

export {}
