import { BrowserWindow } from 'electron'

/**
 * Broadcast a payload to all renderer windows on a given IPC channel.
 * Skips destroyed webContents gracefully.
 */
export function broadcastToRenderers(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}
