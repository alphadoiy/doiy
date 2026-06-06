import { create } from 'zustand'
import type { RuntimeProvisionProgressSnapshot } from '@/shared/ipc'
import { getCaughtErrorMessage, getErrorMessage } from './apiResult'

type State = {
  progress: RuntimeProvisionProgressSnapshot | null
  loading: boolean
  error: string | null
  subscribed: boolean
}

type Actions = {
  load: () => Promise<void>
  subscribe: () => () => void
}

export const useRuntimeProvisionStore = create<State & Actions>((set) => {
  let subscriptionCount = 0
  let unsubscribeProgress: (() => void) | null = null
  const api = () => {
    if (!window.workbench) throw new Error('Workbench API is unavailable.')
    return window.workbench
  }

  return {
    progress: null,
    loading: false,
    error: null,
    subscribed: false,
    load: async () => {
      set({ loading: true, error: null })
      try {
        const result = await api().getRuntimeProvisionProgress()
        if (!result.ok) {
          set({ loading: false, error: getErrorMessage(result.error, '读取运行时准备进度失败') })
          return
        }
        set({ loading: false, progress: result.data.progress })
      } catch (error) {
        set({ loading: false, error: getCaughtErrorMessage(error, '读取运行时准备进度失败') })
      }
    },
    subscribe: () => {
      subscriptionCount += 1
      if (!unsubscribeProgress) {
        unsubscribeProgress = api().onRuntimeProvisionProgressChanged(({ progress }) => set({ progress }))
        set({ subscribed: true })
      }
      return () => {
        subscriptionCount = Math.max(0, subscriptionCount - 1)
        if (subscriptionCount > 0) return
        unsubscribeProgress?.()
        unsubscribeProgress = null
        set({ subscribed: false })
      }
    },
  }
})
