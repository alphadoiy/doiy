import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../main/ipc/channels'
import type { IpcResponse } from '../main/ipc/response'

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

const api = {
  getWindowState: (): Promise<IpcResponse<WindowState>> => ipcRenderer.invoke(IPC_CHANNELS.windowGetState),
  togglePin: (next?: boolean): Promise<IpcResponse<WindowPinState>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowPinToggle, { next }),
  controlWindow: (action: WindowControlAction): Promise<IpcResponse<WindowControlResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.windowControl, { action }),
  newTab: (): Promise<IpcResponse<TabResult>> => ipcRenderer.invoke(IPC_CHANNELS.tabsNew),
  activateTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsActivate, { tabId }),
  closeTab: (tabId: string): Promise<IpcResponse<TabResult>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsClose, { tabId }),
  showTabContextMenu: (tabId: string, isHome: boolean): Promise<IpcResponse<{ action: string | null }>> =>
    ipcRenderer.invoke(IPC_CHANNELS.tabsContextMenu, { tabId, isHome })
}

contextBridge.exposeInMainWorld('workbench', api)
