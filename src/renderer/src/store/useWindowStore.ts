import { create } from 'zustand'
import type { WindowControlAction } from '@/shared/ipc'
import { getLogger } from '../lib/logger'

const logger = getLogger('window.store')

// ── Types ────────────────────────────────────────────────────────────────────

interface WindowState {
  isPinned: boolean
  isMac: boolean
  isElectronEnv: boolean
  isDark: boolean
}

interface WindowActions {
  /** 初始化：从主进程拉取窗口状态，并监听系统暗色模式变化 */
  init: () => Promise<void>
  togglePin: () => Promise<void>
  controlWindow: (action: WindowControlAction) => Promise<void>
  /** 由 App 层 matchMedia 监听器调用，同步暗色模式 */
  setIsDark: (val: boolean) => void
}

// ── Selectors ────────────────────────────────────────────────────────────────

export const selectIsPinned = (s: WindowState) => s.isPinned
export const selectIsMac = (s: WindowState) => s.isMac
export const selectIsElectronEnv = (s: WindowState) => s.isElectronEnv
export const selectIsDark = (s: WindowState) => s.isDark

// ── Store ────────────────────────────────────────────────────────────────────

export const useWindowStore = create<WindowState & WindowActions>((set) => ({
  // ── initial state ──
  isPinned: false,
  isMac: false,
  isElectronEnv: true,
  isDark: window.matchMedia('(prefers-color-scheme: dark)').matches,

  // ── actions ──
  init: async () => {
    if (!window.workbench) {
      set({ isElectronEnv: false })
      return
    }

    const result = await window.workbench.getWindowState()
    if (!result.ok) {
      logger.error({ error: result.error }, 'getWindowState failed')
      return
    }
    set({
      isPinned: result.data.isPinned,
      isMac: result.data.isMac,
    })
  },

  togglePin: async () => {
    if (!window.workbench) return
    const result = await window.workbench.togglePin()
    if (!result.ok) {
      logger.error({ error: result.error }, 'togglePin failed')
      return
    }
    set({ isPinned: result.data.isPinned })
  },

  controlWindow: async (action) => {
    if (!window.workbench) return
    const result = await window.workbench.controlWindow(action)
    if (!result.ok) {
      logger.error({ action, error: result.error }, 'controlWindow failed')
    }
  },

  setIsDark: (val) => set({ isDark: val }),
}))
