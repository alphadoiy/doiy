import { create } from 'zustand'
import type {
  PythonCapabilityPackId,
  PythonSandboxClearInput,
  PythonSandboxMutationInput,
  PythonSandboxSnapshot,
} from '@/shared/ipc'
import { getCaughtErrorMessage, getErrorMessage } from './apiResult'

type State = {
  snapshot: PythonSandboxSnapshot | null
  loading: boolean
  busy: boolean
  error: string | null
  subscribed: boolean
}

type Actions = {
  load: () => Promise<void>
  install: (packages: string[]) => Promise<boolean>
  uninstall: (packages: string[]) => Promise<boolean>
  installPack: (packId: PythonCapabilityPackId) => Promise<boolean>
  uninstallPack: (packId: PythonCapabilityPackId) => Promise<boolean>
  clear: (category: PythonSandboxClearInput['category']) => Promise<boolean>
  reset: () => Promise<boolean>
  subscribe: () => () => void
}

export const usePythonSandboxStore = create<State & Actions>((set, get) => {
  const api = () => {
    if (!window.workbench) throw new Error('Workbench API is unavailable.')
    return window.workbench
  }
  const mutate = async (input: PythonSandboxMutationInput): Promise<boolean> => {
    set({ busy: true, error: null })
    try {
      const result = await api().applyPythonSandboxMutation(input)
      if (!result.ok) {
        set({ busy: false, error: getErrorMessage(result.error, 'Python 沙箱操作失败') })
        return false
      }
      set({ busy: false, snapshot: result.data.snapshot })
      return true
    } catch (error) {
      set({ busy: false, error: getCaughtErrorMessage(error, 'Python 沙箱操作失败') })
      return false
    }
  }
  return {
    snapshot: null,
    loading: false,
    busy: false,
    error: null,
    subscribed: false,
    load: async () => {
      set({ loading: true, error: null })
      try {
        const result = await api().getPythonSandbox()
        if (!result.ok) {
          set({ loading: false, error: getErrorMessage(result.error, '读取 Python 沙箱失败') })
          return
        }
        set({ loading: false, snapshot: result.data.snapshot })
      } catch (error) {
        set({ loading: false, error: getCaughtErrorMessage(error, '读取 Python 沙箱失败') })
      }
    },
    install: async (packages) => {
      const preview = await api().previewPythonSandboxInstall(packages, true)
      if (!preview.ok) {
        set({ error: getErrorMessage(preview.error, '无法预览 Python 包安装') })
        return false
      }
      const installs = preview.data.preview.installs.map((item) => `${item.name} ${item.version}`).join('\n')
      if (!window.confirm(`将从${preview.data.preview.source === 'offline' ? '离线资源' : '网络'}安装：\n${installs || packages.join('\n')}`)) {
        return false
      }
      return mutate({ kind: 'install', packages, allowNetwork: true })
    },
    uninstall: async (packages) => mutate({ kind: 'uninstall', packages }),
    installPack: async (packId) => mutate({ kind: 'install-pack', packId, allowNetwork: true }),
    uninstallPack: async (packId) => mutate({ kind: 'uninstall-pack', packId }),
    clear: async (category) => {
      set({ busy: true, error: null })
      try {
        const result = await api().clearPythonSandboxStorage({ category })
        if (!result.ok) {
          set({ busy: false, error: getErrorMessage(result.error, '清理失败') })
          return false
        }
        set({ busy: false, snapshot: result.data.snapshot })
        return true
      } catch (error) {
        set({ busy: false, error: getCaughtErrorMessage(error, '清理失败') })
        return false
      }
    },
    reset: async () => {
      set({ busy: true, error: null })
      try {
        const result = await api().resetPythonSandbox()
        if (!result.ok) {
          set({ busy: false, error: getErrorMessage(result.error, '重建沙箱失败') })
          return false
        }
        set({ busy: false, snapshot: result.data.snapshot })
        return true
      } catch (error) {
        set({ busy: false, error: getCaughtErrorMessage(error, '重建沙箱失败') })
        return false
      }
    },
    subscribe: () => {
      if (get().subscribed) return () => {}
      const unsubscribe = api().onPythonSandboxChanged(({ snapshot }) => set({ snapshot }))
      set({ subscribed: true })
      return () => {
        unsubscribe()
        set({ subscribed: false })
      }
    },
  }
})
