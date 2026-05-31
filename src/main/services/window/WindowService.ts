import path from 'node:path'
import { BrowserWindow, type App } from 'electron'
import { loadPrefs } from '../preferences/PreferenceService'
import { getMainWindow, setMainWindow } from './WindowState'

type CreateMainWindowOptions = {
  preloadPath: string
  rendererUrl?: string
  rendererHtmlPath: string
  onReadyToShow?: () => void
  onLoadFailure?: (error: Error) => void
}

const STARTUP_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="color-scheme" content="light dark" />
    <style>
      :root {
        color-scheme: light dark;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #f5f3f0;
        color: #24211f;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #f5f3f0;
      }
      main {
        width: 100%;
        padding: 30px 32px 28px;
      }
      .eyebrow {
        margin: 0 0 13px;
        color: rgba(36, 33, 31, 0.54);
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.22em;
        text-transform: uppercase;
      }
      h1 {
        margin: 0;
        font-size: 24px;
        font-weight: 620;
        letter-spacing: -0.04em;
      }
      p {
        margin: 9px 0 22px;
        color: rgba(36, 33, 31, 0.62);
        font-size: 12px;
        line-height: 1.6;
      }
      .track {
        height: 1px;
        overflow: hidden;
        background: rgba(36, 33, 31, 0.14);
      }
      .indicator {
        width: 44%;
        height: 100%;
        background: rgba(36, 33, 31, 0.82);
        animation: travel 1.15s cubic-bezier(0.76, 0, 0.24, 1) infinite;
      }
      @keyframes travel {
        from { transform: translateX(-115%); }
        to { transform: translateX(335%); }
      }
      @media (prefers-color-scheme: dark) {
        :root, body {
          background: #1c1b1a;
          color: #ede9e5;
        }
        .eyebrow { color: rgba(237, 233, 229, 0.5); }
        p { color: rgba(237, 233, 229, 0.62); }
        .track { background: rgba(237, 233, 229, 0.16); }
        .indicator { background: rgba(237, 233, 229, 0.84); }
      }
      @media (prefers-reduced-motion: reduce) {
        .indicator {
          animation-duration: 2.4s;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <p class="eyebrow">Doiy Workspace</p>
      <h1>正在准备工作台</h1>
      <p>检查本地运行环境，首次启动可能需要一点时间。</p>
      <div class="track" aria-label="正在加载">
        <div class="indicator"></div>
      </div>
    </main>
  </body>
</html>`

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!)
}

export function createStartupWindow(): BrowserWindow {
  const startupWindow = new BrowserWindow({
    width: 380,
    height: 190,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    backgroundColor: '#f5f3f0',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  startupWindow.once('ready-to-show', () => startupWindow.show())
  void startupWindow.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(STARTUP_HTML)}`)

  return startupWindow
}

export function showStartupFailure(startupWindow: BrowserWindow, error: unknown): void {
  if (startupWindow.isDestroyed()) return
  const message = error instanceof Error ? error.message : String(error)
  const failureHtml = STARTUP_HTML
    .replace('正在准备工作台', '启动失败')
    .replace('检查本地运行环境，首次启动可能需要一点时间。', escapeHtml(message))
    .replace('<div class="track" aria-label="正在加载">', '<div class="track" aria-label="启动失败" style="display: none">')
  void startupWindow.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(failureHtml)}`)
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
    show: false,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    }
  })

  mainWindow.setAlwaysOnTop(prefs.window_pinned)
  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    options.onReadyToShow?.()
  })

  let loadFailed = false
  const handleLoadFailure = (error: Error) => {
    if (loadFailed) return
    loadFailed = true
    options.onLoadFailure?.(error)
    if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.destroy()
    }
  }
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame === false) return
    handleLoadFailure(new Error(`${errorDescription} (${errorCode}) ${validatedURL}`.trim()))
  })

  const rendererUrl = options.rendererUrl
  const load = rendererUrl
    ? mainWindow.loadURL(rendererUrl)
    : mainWindow.loadFile(options.rendererHtmlPath)
  void load.catch(handleLoadFailure)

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
