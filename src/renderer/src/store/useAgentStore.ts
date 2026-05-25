import { create } from "zustand";
import type {
  AgentJob,
  AgentQueryRequest,
  AgentQueryResult,
  AgentRuntimeStatusChangedPayload,
  AgentRuntimeStatusSnapshot,
  AgentTaskLogAppendedPayload,
  AgentTaskStatusChangedPayload,
  StartAgentJobInput,
} from "@/shared/ipc";

interface AgentState {
  jobs: AgentJob[];
  logsByJobId: Record<string, string[]>;
  runtimeSnapshotsById: Record<string, AgentRuntimeStatusSnapshot>;
  activeRuntimeIds: string[];
  recentRuntimeIds: string[];
  latestQueryResult: AgentQueryResult | null;
  isQuerying: boolean;
  error: string | null;
  isSubscribed: boolean;
}

interface AgentActions {
  subscribeEvents: () => () => void;
  syncJobs: () => Promise<void>;
  syncRuntimeStatus: () => Promise<void>;
  query: (input: AgentQueryRequest) => Promise<void>;
  startJob: (input: StartAgentJobInput) => Promise<AgentJob | null>;
  cancelJob: (jobId: string) => Promise<void>;
}

const MAX_LOG_LINES_PER_JOB = 100;

let cleanupStatus: (() => void) | null = null;
let cleanupLog: (() => void) | null = null;
let cleanupRuntimeStatus: (() => void) | null = null;
const EMPTY_RUNTIME_LIST: AgentRuntimeStatusSnapshot[] = [];
const EMPTY_TOOL_CALLS: AgentRuntimeStatusSnapshot["activeToolCalls"] = {};
const EMPTY_TOOL_CALL_LIST: AgentRuntimeStatusSnapshot["activeToolCalls"][string][] = [];

type RuntimeListCache = {
  ids: string[];
  snapshotsById: Record<string, AgentRuntimeStatusSnapshot>;
  result: AgentRuntimeStatusSnapshot[];
};

export type AgentRuntimeIndicatorState = {
  activeToolCount: number;
  currentInstructionType?: string;
  errorMessage?: string;
  operationId: string;
  phase: string;
  status: AgentRuntimeStatusSnapshot["status"];
  stepCount: number;
};

let activeRuntimeListCache: RuntimeListCache | null = null;
let recentRuntimeListCache: RuntimeListCache | null = null;
let primaryRuntimeIndicatorCache: AgentRuntimeIndicatorState | null = null;
const toolCallListCache = new WeakMap<AgentRuntimeStatusSnapshot["activeToolCalls"], AgentRuntimeStatusSnapshot["activeToolCalls"][string][]>();

function upsertJob(jobs: AgentJob[], next: AgentJob): AgentJob[] {
  const idx = jobs.findIndex((job) => job.id === next.id);
  if (idx < 0) {
    return [next, ...jobs].sort((a, b) => b.createdAt - a.createdAt);
  }

  const copied = [...jobs];
  copied[idx] = next;
  return copied.sort((a, b) => b.createdAt - a.createdAt);
}

function isTerminalRuntimeStatus(status: AgentRuntimeStatusSnapshot["status"]): boolean {
  return status === "cancelled" || status === "failed" || status === "interrupted" || status === "succeeded";
}

function uniqueIds(ids: string[]): string[] {
  return Array.from(new Set(ids));
}

function sortRuntimeIds(ids: string[], snapshotsById: Record<string, AgentRuntimeStatusSnapshot>): string[] {
  return uniqueIds(ids)
    .filter((id) => snapshotsById[id])
    .sort((a, b) => snapshotsById[b].updatedAt - snapshotsById[a].updatedAt);
}

function selectRuntimeList(
  ids: string[],
  snapshotsById: Record<string, AgentRuntimeStatusSnapshot>,
  cache: RuntimeListCache | null,
  setCache: (next: RuntimeListCache) => void,
): AgentRuntimeStatusSnapshot[] {
  if (ids.length === 0) return EMPTY_RUNTIME_LIST;
  if (cache?.ids === ids && cache.snapshotsById === snapshotsById) return cache.result;

  const result = ids.map((id) => snapshotsById[id]).filter((snapshot): snapshot is AgentRuntimeStatusSnapshot => Boolean(snapshot));
  const next = { ids, snapshotsById, result };
  setCache(next);
  return result;
}

function selectToolCallList(toolCalls: AgentRuntimeStatusSnapshot["activeToolCalls"]): AgentRuntimeStatusSnapshot["activeToolCalls"][string][] {
  if (toolCalls === EMPTY_TOOL_CALLS) return EMPTY_TOOL_CALL_LIST;
  const cached = toolCallListCache.get(toolCalls);
  if (cached) return cached;

  const result = Object.values(toolCalls);
  toolCallListCache.set(toolCalls, result);
  return result;
}

function countActiveToolCalls(toolCalls: AgentRuntimeStatusSnapshot["activeToolCalls"]): number {
  return Object.values(toolCalls).filter((tool) =>
    tool.status === "detected" || tool.status === "input_streaming" || tool.status === "running",
  ).length;
}

export const useAgentStore = create<AgentState & AgentActions>((set, get) => ({
  jobs: [],
  logsByJobId: {},
  runtimeSnapshotsById: {},
  activeRuntimeIds: [],
  recentRuntimeIds: [],
  latestQueryResult: null,
  isQuerying: false,
  error: null,
  isSubscribed: false,

  subscribeEvents: () => {
    const api = window.workbench;
    if (!api) return () => {};

    if (get().isSubscribed) {
      return () => {};
    }

    cleanupStatus = api.onAgentTaskStatusChanged((payload: AgentTaskStatusChangedPayload) => {
      set((state) => {
        const existed = state.jobs.find((job) => job.id === payload.jobId);
        const nextJob: AgentJob = existed
          ? {
              ...existed,
              status: payload.status,
              updatedAt: payload.updatedAt,
              error: payload.errorCode
                ? {
                    code: payload.errorCode,
                    message: existed.error?.message ?? payload.errorCode,
                  }
                : undefined,
            }
          : {
              id: payload.jobId,
              taskType: payload.taskType,
              status: payload.status,
              payload: {},
              traceId: "",
              attempt: 0,
              maxAttempts: 1,
              createdAt: payload.updatedAt,
              updatedAt: payload.updatedAt,
            };

        return {
          jobs: upsertJob(state.jobs, nextJob),
        };
      });
    });

    cleanupLog = api.onAgentTaskLogAppended((payload: AgentTaskLogAppendedPayload) => {
      set((state) => {
        const prev = state.logsByJobId[payload.jobId] ?? [];
        const nextLines = [...prev, payload.line].slice(-MAX_LOG_LINES_PER_JOB);
        return {
          logsByJobId: {
            ...state.logsByJobId,
            [payload.jobId]: nextLines,
          },
        };
      });
    });

    cleanupRuntimeStatus = api.onAgentRuntimeStatusChanged((payload: AgentRuntimeStatusChangedPayload) => {
      set((state) => {
        const snapshotsById = {
          ...state.runtimeSnapshotsById,
          [payload.snapshot.operationId]: payload.snapshot,
        };
        const activeRuntimeIds = isTerminalRuntimeStatus(payload.snapshot.status)
          ? state.activeRuntimeIds.filter((id) => id !== payload.snapshot.operationId)
          : sortRuntimeIds([payload.snapshot.operationId, ...state.activeRuntimeIds], snapshotsById);
        const recentRuntimeIds = isTerminalRuntimeStatus(payload.snapshot.status)
          ? sortRuntimeIds([payload.snapshot.operationId, ...state.recentRuntimeIds], snapshotsById).slice(0, 50)
          : state.recentRuntimeIds.filter((id) => id !== payload.snapshot.operationId);

        return {
          activeRuntimeIds,
          recentRuntimeIds,
          runtimeSnapshotsById: snapshotsById,
        };
      });
    });

    set({ isSubscribed: true });

    return () => {
      cleanupStatus?.();
      cleanupLog?.();
      cleanupRuntimeStatus?.();
      cleanupStatus = null;
      cleanupLog = null;
      cleanupRuntimeStatus = null;
      set({ isSubscribed: false });
    };
  },

  syncJobs: async () => {
    const api = window.workbench;
    if (!api) return;

    const res = await api.listAgentJobs({ limit: 100 });
    if (!res.ok) {
      set({ error: res.error.message });
      return;
    }

    set({ jobs: res.data.jobs, error: null });
  },

  syncRuntimeStatus: async () => {
    const api = window.workbench;
    if (!api?.getAgentRuntimeStatus) return;

    const res = await api.getAgentRuntimeStatus();
    if (!res.ok) {
      set({ error: res.error.message });
      return;
    }

    const snapshots = [...res.data.active, ...res.data.recent];
    const runtimeSnapshotsById = snapshots.reduce<Record<string, AgentRuntimeStatusSnapshot>>((acc, snapshot) => {
      acc[snapshot.operationId] = snapshot;
      return acc;
    }, {});

    set({
      activeRuntimeIds: sortRuntimeIds(res.data.active.map((snapshot) => snapshot.operationId), runtimeSnapshotsById),
      error: null,
      recentRuntimeIds: sortRuntimeIds(res.data.recent.map((snapshot) => snapshot.operationId), runtimeSnapshotsById),
      runtimeSnapshotsById,
    });
  },

  query: async (input: AgentQueryRequest) => {
    const api = window.workbench;
    if (!api) return;

    const question = input.question.trim();
    if (!question) return;

    set({ isQuerying: true, error: null });

    const res = await api.queryAgent({
      question,
      contextDocumentIds: input.contextDocumentIds,
      mode: input.mode,
    });

    if (!res.ok) {
      set({ isQuerying: false, error: res.error.message });
      return;
    }

    set({
      latestQueryResult: res.data.result,
      isQuerying: false,
      error: null,
    });

    await get().syncJobs();
  },

  startJob: async (input: StartAgentJobInput) => {
    const api = window.workbench;
    if (!api) return null;

    const res = await api.startAgentJob(input);
    if (!res.ok) {
      set({ error: res.error.message });
      return null;
    }

    set((state) => ({ jobs: upsertJob(state.jobs, res.data.job), error: null }));
    return res.data.job;
  },

  cancelJob: async (jobId: string) => {
    const api = window.workbench;
    if (!api) return;

    const res = await api.cancelAgentJob(jobId);
    if (!res.ok) {
      set({ error: res.error.message });
      return;
    }

    await get().syncJobs();
  },
}));

export const selectAgentRuntimeSnapshots = (s: AgentState & AgentActions) => s.runtimeSnapshotsById;
export const selectPrimaryActiveAgentRuntime = (s: AgentState & AgentActions) => {
  const id = s.activeRuntimeIds[0];
  return id ? s.runtimeSnapshotsById[id] ?? null : null;
};
export const selectPrimaryActiveAgentRuntimeIndicator = (s: AgentState & AgentActions): AgentRuntimeIndicatorState | null => {
  const runtime = selectPrimaryActiveAgentRuntime(s);
  if (!runtime) return null;

  const next: AgentRuntimeIndicatorState = {
    activeToolCount: countActiveToolCalls(runtime.activeToolCalls),
    currentInstructionType: runtime.currentInstruction?.type,
    errorMessage: runtime.error?.message,
    operationId: runtime.operationId,
    phase: runtime.phase,
    status: runtime.status,
    stepCount: runtime.usage.stepCount,
  };

  const cached = primaryRuntimeIndicatorCache;
  if (
    cached
    && cached.activeToolCount === next.activeToolCount
    && cached.currentInstructionType === next.currentInstructionType
    && cached.errorMessage === next.errorMessage
    && cached.operationId === next.operationId
    && cached.phase === next.phase
    && cached.status === next.status
    && cached.stepCount === next.stepCount
  ) {
    return cached;
  }

  primaryRuntimeIndicatorCache = next;
  return next;
};
export const selectActiveAgentRuntimes = (s: AgentState & AgentActions) =>
  selectRuntimeList(s.activeRuntimeIds, s.runtimeSnapshotsById, activeRuntimeListCache, (next) => {
    activeRuntimeListCache = next;
  });
export const selectRecentAgentRuntimes = (s: AgentState & AgentActions) =>
  selectRuntimeList(s.recentRuntimeIds, s.runtimeSnapshotsById, recentRuntimeListCache, (next) => {
    recentRuntimeListCache = next;
  });
export const selectHasRunningAgentRuntime = (s: AgentState & AgentActions) => s.activeRuntimeIds.length > 0;
export const selectAgentRuntimeByJobId = (jobId: string) => (s: AgentState & AgentActions) =>
  Object.values(s.runtimeSnapshotsById).find((snapshot) => snapshot.jobId === jobId) ?? null;
export const selectAgentRuntimeActiveToolCalls = (operationId: string) => (s: AgentState & AgentActions) =>
  selectToolCallList(s.runtimeSnapshotsById[operationId]?.activeToolCalls ?? EMPTY_TOOL_CALLS);
export const selectAgentRuntimeWaitingForApproval = (s: AgentState & AgentActions) =>
  Object.values(s.runtimeSnapshotsById).find((snapshot) => snapshot.status === "waiting_for_approval") ?? null;
