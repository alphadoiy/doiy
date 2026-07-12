import { create } from 'zustand'
import type {
  SandboxContainerClearInput,
  SandboxContainerMutationInput,
  SandboxContainerSnapshot,
} from '@/shared/ipc'
import { getCaughtErrorMessage, getErrorMessage } from './apiResult'

type State = {
  snapshot: SandboxContainerSnapshot | null
  loading: boolean
  busy: boolean
  error: string | null
  subscribed: boolean
}

type Actions = {
  load: () => Promise<void>
  install: (packages: string[]) => Promise<boolean>
  uninstall: (packages: string[]) => Promise<boolean>
  clear: (category: SandboxContainerClearInput['category']) => Promise<boolean>
  reset: () => Promise<boolean>
  subscribe: () => () => void
}

export const useSandboxContainerStore = create<State & Actions>((set, get) => {
  const api = () => {
    if (!window.workbench) throw new Error('Workbench API is unavailable.')
    return window.workbench
  }
  const mutate = async (input: SandboxContainerMutationInput): Promise<boolean> => {
    set({ busy: true, error: null })
    try {
      const result = await api().applySandboxContainerMutation(input)
      if (!result.ok) {
        set({ busy: false, error: getErrorMessage(result.error, '运行容器操作失败') })
        return false
      }
      set({ busy: false, snapshot: result.data.snapshot })
      return true
    } catch (error) {
      set({ busy: false, error: getCaughtErrorMessage(error, '运行容器操作失败') })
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
        const result = await api().getSandboxContainer()
        if (!result.ok) {
          set({ loading: false, error: getErrorMessage(result.error, '读取运行容器失败') })
          return
        }
        set({ loading: false, snapshot: result.data.snapshot })
      } catch (error) {
        set({ loading: false, error: getCaughtErrorMessage(error, '读取运行容器失败') })
      }
    },
    install: async (packages) => {
      const preview = await api().previewSandboxContainerInstall(packages, true)
      if (!preview.ok) {
        set({ error: getErrorMessage(preview.error, '无法预览容器包安装') })
        return false
      }
      const installs = preview.data.preview.installs.map((item) => `${item.name} ${item.version}`).join('\n')
      if (!window.confirm(`将从${preview.data.preview.source === 'offline' ? '离线资源' : '网络'}安装：\n${installs || packages.join('\n')}`)) {
        return false
      }
      return mutate({ kind: 'install', packages, allowNetwork: true })
    },
    uninstall: async (packages) => mutate({ kind: 'uninstall', packages }),
    clear: async (category) => {
      set({ busy: true, error: null })
      try {
        const result = await api().clearSandboxContainerStorage({ category })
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
        const result = await api().resetSandboxContainer()
        if (!result.ok) {
          set({ busy: false, error: getErrorMessage(result.error, '重建运行容器失败') })
          return false
        }
        set({ busy: false, snapshot: result.data.snapshot })
        return true
      } catch (error) {
        set({ busy: false, error: getCaughtErrorMessage(error, '重建运行容器失败') })
        return false
      }
    },
    subscribe: () => {
      if (get().subscribed) return () => {}
      const unsubscribe = api().onSandboxContainerChanged(({ snapshot }) => set({ snapshot }))
      set({ subscribed: true })
      return () => {
        unsubscribe()
        set({ subscribed: false })
      }
    },
  }
})
