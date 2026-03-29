import type { App, IpcMain } from 'electron'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { savePrefs } from '../../services/preferences/PreferenceService'
import { getMainWindow } from '../../services/window/WindowState'
import { getMainWindowState } from '../../services/window/WindowService'

export function registerWindowHandlers(ipcMain: IpcMain, app: App): void {
  ipcMain.handle(IPC_CHANNELS.windowGetState, () => {
    return ok(getMainWindowState())
  })

  ipcMain.handle(IPC_CHANNELS.windowPinToggle, (_event, payload?: { next?: boolean }) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) {
      return fail('WINDOW_NOT_READY', 'Main window is not available.')
    }

    const current = mainWindow.isAlwaysOnTop()
    const next = typeof payload?.next === 'boolean' ? payload.next : !current
    mainWindow.setAlwaysOnTop(next)
    savePrefs(app, { window_pinned: next })
    return ok({ isPinned: next })
  })

  ipcMain.handle(IPC_CHANNELS.windowControl, (_event, payload?: { action?: string }) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) {
      return fail('WINDOW_NOT_READY', 'Main window is not available.')
    }

    if (typeof payload?.action !== 'string') {
      return fail('INVALID_PAYLOAD', 'Payload.action must be a valid string.')
    }

    switch (payload?.action) {
      case 'minimize':
        mainWindow.minimize()
        return ok({ action: payload.action })
      case 'maximize_or_restore':
        if (mainWindow.isMaximized()) {
          mainWindow.restore()
        } else {
          mainWindow.maximize()
        }
        return ok({ action: payload.action })
      case 'close':
        mainWindow.close()
        return ok({ action: payload.action })
      default:
        return fail('INVALID_ACTION', `Unsupported window action: ${payload.action}`)
    }
  })
}
