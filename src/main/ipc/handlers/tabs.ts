import { type IpcMain, Menu, BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../channels'
import type { TabContextMenuAction, TabCreateInput } from '@/shared/ipc'
import { fail, ok } from '../response'
import { activateTab, closeTab, createTab } from '../../services/tabs/TabService'

export function registerTabHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(IPC_CHANNELS.tabsNew, (_event, payload?: TabCreateInput) => ok(createTab(payload)))

  ipcMain.handle(IPC_CHANNELS.tabsActivate, (_event, payload?: { tabId?: string }) => {
    if (typeof payload?.tabId !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.tabId must be a string.')
    }
    return ok(activateTab(payload.tabId))
  })

  ipcMain.handle(IPC_CHANNELS.tabsClose, (_event, payload?: { tabId?: string }) => {
    if (typeof payload?.tabId !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.tabId must be a string.')
    }
    if (payload.tabId === 'tab-home') {
      return fail('TAB_PROTECTED', 'tab-home cannot be closed.')
    }
    return ok(closeTab(payload.tabId))
  })

  ipcMain.handle(IPC_CHANNELS.tabsContextMenu, (event, payload?: { tabId?: string; isHome?: boolean }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return ok({ action: null })

    const isHome = payload?.isHome ?? false

    return new Promise((resolve) => {
      let action: TabContextMenuAction = null

      const template: Electron.MenuItemConstructorOptions[] = [
        {
          label: '重新加载',
          click: () => { action = 'reload' }
        },
        { type: 'separator' },
        {
          label: '关闭标签页',
          enabled: !isHome,
          click: () => { action = 'close' }
        },
        {
          label: '关闭其他标签页',
          click: () => { action = 'close-others' }
        },
        {
          label: '关闭右侧标签页',
          click: () => { action = 'close-right' }
        }
      ]

      const menu = Menu.buildFromTemplate(template)
      menu.popup({
        window: win,
        callback: () => {
          resolve(ok({ action }))
        }
      })
    })
  })
}
