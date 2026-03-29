import fs from 'node:fs'
import path from 'node:path'
import type { App } from 'electron'

const PREFS_FILE = 'preferences.json'

export type AppPreferences = {
  window_pinned: boolean
}

function getPrefsPath(app: App): string {
  return path.join(app.getPath('userData'), PREFS_FILE)
}

export function loadPrefs(app: App): AppPreferences {
  try {
    const raw = fs.readFileSync(getPrefsPath(app), 'utf8')
    const parsed = JSON.parse(raw)
    return { window_pinned: Boolean(parsed.window_pinned) }
  } catch {
    return { window_pinned: false }
  }
}

export function savePrefs(app: App, next: AppPreferences): void {
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(getPrefsPath(app), JSON.stringify(next, null, 2), 'utf8')
}
