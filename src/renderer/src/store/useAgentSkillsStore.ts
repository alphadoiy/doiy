import { create } from "zustand";
import type {
  AgentSkill,
  AgentSkillDetail,
  CreateAgentSkillInput,
  ImportAgentSkillZipInput,
  UpdateAgentSkillInput,
} from "@/shared/ipc";

interface AgentSkillsState {
  skills: AgentSkill[];
  detailById: Record<string, AgentSkillDetail>;
  isLoading: boolean;
  error: string | null;
}

interface AgentSkillsActions {
  refresh: (workspaceId?: string) => Promise<void>;
  fetchDetail: (id: string) => Promise<AgentSkillDetail | null>;
  createSkill: (input: CreateAgentSkillInput) => Promise<AgentSkillDetail | null>;
  updateSkill: (input: UpdateAgentSkillInput) => Promise<AgentSkillDetail | null>;
  deleteSkill: (id: string) => Promise<boolean>;
  importZip: (input?: ImportAgentSkillZipInput) => Promise<AgentSkillDetail | null>;
}

function upsertSkill(skills: AgentSkill[], next: AgentSkill): AgentSkill[] {
  const idx = skills.findIndex((skill) => skill.id === next.id);
  if (idx < 0) return [next, ...skills].sort((a, b) => b.updatedAt - a.updatedAt);
  const copied = [...skills];
  copied[idx] = next;
  return copied.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const useAgentSkillsStore = create<AgentSkillsState & AgentSkillsActions>((set, get) => ({
  skills: [],
  detailById: {},
  isLoading: false,
  error: null,

  refresh: async (workspaceId?: string) => {
    const api = window.workbench;
    if (!api) return;
    set({ isLoading: true, error: null });
    const res = await api.listAgentSkills(workspaceId);
    if (!res.ok) {
      set({ isLoading: false, error: res.error.message });
      return;
    }
    set({ skills: res.data.skills, isLoading: false, error: null });
  },

  fetchDetail: async (id: string) => {
    const cached = get().detailById[id];
    if (cached) return cached;
    const api = window.workbench;
    if (!api) return null;
    const res = await api.getAgentSkill(id);
    if (!res.ok) {
      set({ error: res.error.message });
      return null;
    }
    set((state) => ({
      detailById: { ...state.detailById, [id]: res.data.skill },
      skills: upsertSkill(state.skills, res.data.skill),
      error: null,
    }));
    return res.data.skill;
  },

  createSkill: async (input: CreateAgentSkillInput) => {
    const api = window.workbench;
    if (!api) return null;
    const res = await api.createAgentSkill(input);
    if (!res.ok) {
      set({ error: res.error.message });
      return null;
    }
    set((state) => ({
      detailById: { ...state.detailById, [res.data.skill.id]: res.data.skill },
      skills: upsertSkill(state.skills, res.data.skill),
      error: null,
    }));
    return res.data.skill;
  },

  updateSkill: async (input: UpdateAgentSkillInput) => {
    const api = window.workbench;
    if (!api) return null;
    const res = await api.updateAgentSkill(input);
    if (!res.ok) {
      set({ error: res.error.message });
      return null;
    }
    set((state) => ({
      detailById: { ...state.detailById, [res.data.skill.id]: res.data.skill },
      skills: upsertSkill(state.skills, res.data.skill),
      error: null,
    }));
    return res.data.skill;
  },

  deleteSkill: async (id: string) => {
    const api = window.workbench;
    if (!api) return false;
    const res = await api.deleteAgentSkill(id);
    if (!res.ok) {
      set({ error: res.error.message });
      return false;
    }
    set((state) => {
      const nextDetail = { ...state.detailById };
      delete nextDetail[id];
      return {
        detailById: nextDetail,
        skills: state.skills.filter((skill) => skill.id !== id),
        error: null,
      };
    });
    return res.data.deleted;
  },

  importZip: async (input?: ImportAgentSkillZipInput) => {
    const api = window.workbench;
    if (!api) return null;
    const res = await api.importAgentSkillZip(input);
    if (!res.ok) {
      set({ error: res.error.message });
      return null;
    }
    if (!res.data.skill) return null;
    set((state) => ({
      detailById: { ...state.detailById, [res.data.skill!.id]: res.data.skill! },
      skills: upsertSkill(state.skills, res.data.skill!),
      error: null,
    }));
    return res.data.skill;
  },
}));
