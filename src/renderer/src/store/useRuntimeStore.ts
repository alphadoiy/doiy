import { create } from 'zustand'
import type {
  RuntimeHealthCheckResult,
  RuntimeProvisionOptions,
  RuntimeStatusChangedPayload,
  RuntimeStatusSnapshot,
} from '@/shared/ipc'

interface RuntimeStoreState {
  runtimes: RuntimeStatusSnapshot[]
  isLoading: boolean
  isProvisioning: boolean
  error: string | null
  provisionError: string | null
  updatedAt: number | null
  subscribed: boolean
}

interface RuntimeStoreActions {
  loadRuntimeStatus: () => Promise<void>
  detectRuntime: (runtimeId: string) => Promise<boolean>
  healthCheckRuntime: (runtimeId: string) => Promise<RuntimeHealthCheckResult | null>
  provisionRuntime: (runtimeId: string, options: RuntimeProvisionOptions) => Promise<boolean>
  subscribeRuntimeStatus: () => () => void
  applyRuntimeStatusChanged: (payload: RuntimeStatusChangedPayload) => void
}

function getErrorMessage(error: { message: string } | string | null | undefined, fallback: string): string {
  if (!error) return fallback
  return typeof error === 'string' ? error : error.message
}

function upsertRuntime(list: RuntimeStatusSnapshot[], runtime: RuntimeStatusSnapshot): RuntimeStatusSnapshot[] {
  const idx = list.findIndex((item) => item.id === runtime.id)
  if (idx < 0) {
    return [...list, runtime]
  }
  const next = [...list]
  next[idx] = runtime
  return next
}

export const useRuntimeStore = create<RuntimeStoreState & RuntimeStoreActions>((set, get) => ({
  runtimes: [],
  isLoading: false,
  isProvisioning: false,
  error: null,
  provisionError: null,
  updatedAt: null,
  subscribed: false,

  loadRuntimeStatus: async () => {
    const api = window.workbench
    if (!api) return

    set({ isLoading: true, error: null })
    try {
      const result = await api.getRuntimeStatus()
      if (!result.ok) {
        set({ isLoading: false, error: getErrorMessage(result.error, '加载 Runtime 状态失败') })
        return
      }

      set({
        runtimes: result.data.runtimes,
        isLoading: false,
        error: null,
        updatedAt: Date.now(),
      })
    } catch (error) {
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : '加载 Runtime 状态失败',
      })
    }
  },

  detectRuntime: async (runtimeId) => {
    const api = window.workbench
    if (!api) return false

    try {
      const result = await api.detectRuntime(runtimeId)
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, 'Runtime 探测失败') })
        return false
      }

      set((state) => ({
        runtimes: upsertRuntime(state.runtimes, result.data.runtime),
        error: null,
        updatedAt: Date.now(),
      }))
      return true
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Runtime 探测失败' })
      return false
    }
  },

  healthCheckRuntime: async (runtimeId) => {
    const api = window.workbench
    if (!api) return null

    try {
      const result = await api.healthCheckRuntime(runtimeId)
      if (!result.ok) {
        set({ error: getErrorMessage(result.error, 'Runtime 健康检查失败') })
        return null
      }

      set((state) => ({
        runtimes: state.runtimes.map((runtime) => (
          runtime.id === runtimeId ? { ...runtime, health: result.data.health } : runtime
        )),
        error: null,
        updatedAt: Date.now(),
      }))

      return result.data.health
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Runtime 健康检查失败' })
      return null
    }
  },

  provisionRuntime: async (runtimeId, options) => {
    const api = window.workbench
    if (!api) return false

    set({ isProvisioning: true, provisionError: null })

    try {
      const result = await api.provisionRuntime({ runtimeId, options })
      if (!result.ok) {
        set({
          isProvisioning: false,
          provisionError: getErrorMessage(result.error, 'Runtime Provision 失败'),
        })
        return false
      }

      set({ isProvisioning: false, provisionError: null })
      await get().detectRuntime(runtimeId)
      await get().healthCheckRuntime(runtimeId)
      return result.data.result.success
    } catch (error) {
      set({
        isProvisioning: false,
        provisionError: error instanceof Error ? error.message : 'Runtime Provision 失败',
      })
      return false
    }
  },

  subscribeRuntimeStatus: () => {
    const api = window.workbench
    if (!api?.onRuntimeStatusChanged) return () => {}

    if (get().subscribed) return () => {}

    const unsubscribe = api.onRuntimeStatusChanged((payload) => get().applyRuntimeStatusChanged(payload))
    set({ subscribed: true })

    return () => {
      unsubscribe()
      set({ subscribed: false })
    }
  },

  applyRuntimeStatusChanged: (payload) => {
    set({ runtimes: payload.runtimes, updatedAt: payload.updatedAt, error: null })
  },
}))

export const selectRuntimeList = (s: RuntimeStoreState & RuntimeStoreActions) => s.runtimes
export const selectRuntimeLoading = (s: RuntimeStoreState & RuntimeStoreActions) => s.isLoading
export const selectRuntimeProvisioning = (s: RuntimeStoreState & RuntimeStoreActions) => s.isProvisioning
export const selectRuntimeError = (s: RuntimeStoreState & RuntimeStoreActions) => s.error
export const selectRuntimeProvisionError = (s: RuntimeStoreState & RuntimeStoreActions) => s.provisionError
export const selectRuntimeUpdatedAt = (s: RuntimeStoreState & RuntimeStoreActions) => s.updatedAt
