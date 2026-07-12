import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { createMainWindow, createStartupWindow, showStartupFailure } from './services/window/WindowService'
import { registerIpc } from './ipc'
import { initDatabase, closeDatabase } from './services/database'
import { initFileStorage } from './services/files'
import { ensureDefaultFolders } from './services/knowledge'
import { enqueuePendingThumbnails, initThumbnailService } from './services/thumbnail'
import { initWikiStorage } from './services/wiki'
import { initAgentServices, stopAgentServices } from './services/agent'
import { stopChatServices } from './services/chat'
import { scheduleRuntimeServicesStartup, stopRuntimeServices } from './services/runtime'
import { initWorkers, markWorkersStopping, stopWorkers } from './workers/WorkerManager'
import { getLogger, initLogging } from './services/logging/LoggerService'

let logger = getLogger('main')
let isQuitting = false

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

app.whenReady().then(async () => {
  initLogging(app)
  logger = getLogger('main')
  const startupWindow = createStartupWindow()

  try {
    if (process.platform === 'darwin' && app.dock) {
      app.dock.setIcon(path.join(__dirname, '../../resources/icon.png'))
    }

    // Initialize database and file storage
    initDatabase(app)
    initFileStorage(app)
    initWikiStorage(app)
    initThumbnailService(app)
    initAgentServices(app)
    initWorkers(app)
    ensureDefaultFolders()
    enqueuePendingThumbnails()

    createMainWindow(app, {
      ...getWindowBootstrapOptions(),
      onReadyToShow: () => {
        startupWindow.close()
        scheduleRuntimeServicesStartup(app, 2500)
      },
      onLoadFailure: (error) => showStartupFailure(startupWindow, error),
    })
    registerIpc(ipcMain, app)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow(app, getWindowBootstrapOptions())
      }
    })
  } catch (error) {
    logger.error({ error }, 'application startup failed')
    showStartupFailure(startupWindow, error)
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

function requestAppQuit(_reason: 'SIGINT' | 'SIGTERM'): void {
  if (isQuitting) return
  isQuitting = true
  markWorkersStopping()
  app.quit()
}

process.once('SIGINT', () => requestAppQuit('SIGINT'))
process.once('SIGTERM', () => requestAppQuit('SIGTERM'))

app.on('will-quit', () => {
  isQuitting = true
  stopWorkers()
  stopAgentServices()
  stopChatServices()
  void stopRuntimeServices()
  closeDatabase()
})
