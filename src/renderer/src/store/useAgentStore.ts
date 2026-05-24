import { create } from "zustand";
import type {
  AgentJob,
  AgentQueryRequest,
  AgentQueryResult,
  AgentTaskLogAppendedPayload,
  AgentTaskStatusChangedPayload,
  StartAgentJobInput,
} from "@/shared/ipc";

interface AgentState {
  jobs: AgentJob[];
  logsByJobId: Record<string, string[]>;
  latestQueryResult: AgentQueryResult | null;
  isQuerying: boolean;
  error: string | null;
  isSubscribed: boolean;
}

interface AgentActions {
  subscribeEvents: () => () => void;
  syncJobs: () => Promise<void>;
  query: (input: AgentQueryRequest) => Promise<void>;
  startJob: (input: StartAgentJobInput) => Promise<AgentJob | null>;
  cancelJob: (jobId: string) => Promise<void>;
}

const MAX_LOG_LINES_PER_JOB = 100;

let cleanupStatus: (() => void) | null = null;
let cleanupLog: (() => void) | null = null;

function upsertJob(jobs: AgentJob[], next: AgentJob): AgentJob[] {
  const idx = jobs.findIndex((job) => job.id === next.id);
  if (idx < 0) {
    return [next, ...jobs].sort((a, b) => b.createdAt - a.createdAt);
  }

  const copied = [...jobs];
  copied[idx] = next;
  return copied.sort((a, b) => b.createdAt - a.createdAt);
}

export const useAgentStore = create<AgentState & AgentActions>((set, get) => ({
  jobs: [],
  logsByJobId: {},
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

    set({ isSubscribed: true });

    return () => {
      cleanupStatus?.();
      cleanupLog?.();
      cleanupStatus = null;
      cleanupLog = null;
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
      selectedSkillIds: input.selectedSkillIds,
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
