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

export type AgentRuntimeIndicatorState = {
  activeToolCount: number;
  currentInstructionType?: string;
  errorMessage?: string;
  operationId: string;
  phase: string;
  status: AgentRuntimeStatusSnapshot["status"];
  stepCount: number;
};

let primaryRuntimeIndicatorCache: AgentRuntimeIndicatorState | null = null;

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
