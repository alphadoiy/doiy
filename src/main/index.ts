import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { createMainWindow } from './services/window/WindowService'
import { registerIpc } from './ipc'

function resolvePreloadPath(): string {
  const preloadJs = path.join(__dirname, '../preload/index.js')
  const preloadMjs = path.join(__dirname, '../preload/index.mjs')
  return fs.existsSync(preloadJs) ? preloadJs : preloadMjs
}

function getWindowBootstrapOptions() {
  return {
    preloadPath: resolvePreloadPath(),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    rendererHtmlPath: path.join(__dirname, '../renderer/index.html')
  }
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(path.join(__dirname, '../../resources/icon.png'))
  }

  createMainWindow(app, getWindowBootstrapOptions())
  registerIpc(ipcMain, app)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(app, getWindowBootstrapOptions())
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
