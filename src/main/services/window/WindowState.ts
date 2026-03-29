import type { BrowserWindow } from 'electron'

let mainWindow: BrowserWindow | null = null

export function setMainWindow(windowInstance: BrowserWindow | null): void {
  mainWindow = windowInstance
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}
