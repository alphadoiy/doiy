import path from 'node:path'
import { BrowserWindow, type App } from 'electron'
import { loadPrefs } from '../preferences/PreferenceService'
import { getMainWindow, setMainWindow } from './WindowState'

type CreateMainWindowOptions = {
  preloadPath: string
  rendererUrl?: string
  rendererHtmlPath: string
}

export function createMainWindow(app: App, options: CreateMainWindowOptions): BrowserWindow {
  const prefs = loadPrefs(app)
  const isMac = process.platform === 'darwin'

  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    icon: path.join(__dirname, '../../resources/icon.png'),
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    transparent: isMac,
    vibrancy: isMac ? 'under-window' as const : undefined,
    visualEffectState: 'active' as const,
    backgroundColor: isMac ? '#00000000' : '#f5f3f0',
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    }
  })

  mainWindow.setAlwaysOnTop(prefs.window_pinned)

  const rendererUrl = options.rendererUrl
  if (rendererUrl) {
    mainWindow.loadURL(rendererUrl)
  } else {
    mainWindow.loadFile(options.rendererHtmlPath)
  }

  mainWindow.on('closed', () => {
    setMainWindow(null)
  })

  setMainWindow(mainWindow)
  return mainWindow
}

export function getMainWindowState() {
  const windowInstance = getMainWindow()
  if (!windowInstance) {
    return {
      isPinned: false,
      isMaximized: false,
      isFullscreen: false,
      isMac: process.platform === 'darwin'
    }
  }

  return {
    isPinned: windowInstance.isAlwaysOnTop(),
    isMaximized: windowInstance.isMaximized(),
    isFullscreen: windowInstance.isFullScreen(),
    isMac: process.platform === 'darwin'
  }
}
