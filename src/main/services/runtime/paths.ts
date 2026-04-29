import path from 'node:path'
import { app } from 'electron'

/**
 * Resolve a path under the project's `scripts/` directory.
 *
 * - **Dev** (`electron-vite dev`): `scripts/` lives at the project root,
 *   which equals `app.getAppPath()`.
 * - **Production** (packaged app): `scripts/` is copied to `resources/scripts/`
 *   via `extraResources` in the electron-builder config. In an asar-packed app,
 *   `process.resourcesPath` points to the `Resources` directory.
 *
 * The caller may also override the base directory for testing.
 */
export function resolveScriptPath(...segments: string[]): string {
  const isDev = !app.isPackaged
  const base = isDev
    ? app.getAppPath()                                      // project root in dev
    : process.resourcesPath                                 // Resources/ in production
  return path.join(base, 'scripts', ...segments)
}

/**
 * Return the platform-correct Python executable path inside a venv directory.
 *
 * This is the **single source of truth** for mapping `venvPath → python binary`.
 * All code that needs to resolve a venv python must call this function instead of
 * computing the path inline.
 */
export function resolveVenvPython(venvPath: string): string {
  if (process.platform === 'win32') {
    return path.join(venvPath, 'Scripts', 'python.exe')
  }
  return path.join(venvPath, 'bin', 'python3')
}
