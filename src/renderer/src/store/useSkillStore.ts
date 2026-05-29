import { create } from 'zustand'
import type { CreateSkillInput, SkillDetail, SkillSummary, UpdateSkillInput } from '@/shared/ipc'
import { getCaughtErrorMessage, getErrorMessage } from './apiResult'

let releaseSkillsChangedSubscription: (() => void) | null = null

interface SkillState {
  skills: SkillSummary[]
  selectedSlug: string | null
  activeSkill: SkillDetail | null
  isLoading: boolean
  error: string | null
}

interface SkillActions {
  loadSkills: () => Promise<void>
  selectSkill: (slug: string) => Promise<void>
  createSkill: (input: CreateSkillInput) => Promise<SkillDetail | null>
  updateSkill: (input: UpdateSkillInput) => Promise<SkillDetail | null>
  toggleSkill: (slug: string, enabled: boolean) => Promise<void>
  deleteSkill: (slug: string) => Promise<void>
  importZip: () => Promise<SkillDetail[]>
  importFromGithub: (url: string) => Promise<SkillDetail[]>
}

function upsertSkill(list: SkillSummary[], skill: SkillSummary): SkillSummary[] {
  const next = list.some((item) => item.slug === skill.slug)
    ? list.map((item) => (item.slug === skill.slug ? skill : item))
    : [skill, ...list]
  return next.sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.updatedAt - a.updatedAt)
}

function toSummary(skill: SkillDetail): SkillSummary {
  const { skillMd: _skillMd, files: _files, ...summary } = skill
  return summary
}

export const useSkillStore = create<SkillState & SkillActions>((set, get) => ({
  skills: [],
  selectedSlug: null,
  activeSkill: null,
  isLoading: false,
  error: null,

  loadSkills: async () => {
    const api = window.workbench
    if (!api) return
    if (!releaseSkillsChangedSubscription && api.onSkillsChanged) {
      releaseSkillsChangedSubscription = api.onSkillsChanged(() => {
        void get().loadSkills()
      })
    }
    set({ isLoading: true, error: null })
    try {
      const result = await api.listSkills()
      if (!result.ok) {
        set({ isLoading: false, error: getErrorMessage(result.error, '加载 Skill 失败') })
        return
      }
      const currentSelectedSlug = get().selectedSlug
      const selectedSlug = currentSelectedSlug && result.data.skills.some((skill) => skill.slug === currentSelectedSlug)
        ? currentSelectedSlug
        : result.data.skills[0]?.slug ?? null
      set({ skills: result.data.skills, selectedSlug, isLoading: false, error: null })
      const activeSkill = get().activeSkill
      if (selectedSlug && activeSkill?.slug !== selectedSlug) {
        await get().selectSkill(selectedSlug)
      } else if (!selectedSlug && activeSkill) {
        set({ activeSkill: null })
      }
    } catch (error) {
      set({ isLoading: false, error: getCaughtErrorMessage(error, '加载 Skill 失败') })
    }
  },

  selectSkill: async (slug) => {
    const api = window.workbench
    if (!api) return
    set({ selectedSlug: slug, error: null })
    const result = await api.getSkill({ slug })
    if (!result.ok) {
      set({ activeSkill: null, error: getErrorMessage(result.error, '读取 Skill 失败') })
      return
    }
    set({ activeSkill: result.data.skill, skills: upsertSkill(get().skills, toSummary(result.data.skill)) })
  },

  createSkill: async (input) => {
    const api = window.workbench
    if (!api) return null
    const result = await api.createSkill(input)
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '创建 Skill 失败') })
      return null
    }
    const skill = result.data.skill
    set({ skills: upsertSkill(get().skills, toSummary(skill)), activeSkill: skill, selectedSlug: skill.slug, error: null })
    return skill
  },

  updateSkill: async (input) => {
    const api = window.workbench
    if (!api) return null
    const result = await api.updateSkill(input)
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '保存 Skill 失败') })
      return null
    }
    const skill = result.data.skill
    set({ skills: upsertSkill(get().skills, toSummary(skill)), activeSkill: skill, selectedSlug: skill.slug, error: null })
    return skill
  },

  toggleSkill: async (slug, enabled) => {
    const api = window.workbench
    if (!api) return
    const result = await api.toggleSkill({ slug, enabled })
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '切换 Skill 失败') })
      return
    }
    const skill = result.data.skill
    set({
      skills: upsertSkill(get().skills, toSummary(skill)),
      activeSkill: get().activeSkill?.slug === skill.slug ? skill : get().activeSkill,
      error: null,
    })
  },

  deleteSkill: async (slug) => {
    const api = window.workbench
    if (!api) return
    const result = await api.deleteSkill({ slug })
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '删除 Skill 失败') })
      return
    }
    const skills = get().skills.filter((item) => item.slug !== slug)
    const selectedSlug = get().selectedSlug === slug ? skills[0]?.slug ?? null : get().selectedSlug
    set({ skills, selectedSlug, activeSkill: get().activeSkill?.slug === slug ? null : get().activeSkill, error: null })
    if (selectedSlug) await get().selectSkill(selectedSlug)
  },

  importZip: async () => {
    const api = window.workbench
    if (!api) return []
    const result = await api.importSkillZip()
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '导入 Skill 失败') })
      return []
    }
    const imported = result.data.skills
    if (imported.length === 0) return []
    const summaries = imported.map(toSummary)
    const next = summaries.reduce((list, skill) => upsertSkill(list, skill), get().skills)
    set({ skills: next, selectedSlug: imported[0].slug, activeSkill: imported[0], error: null })
    return imported
  },

  importFromGithub: async (url) => {
    const api = window.workbench
    if (!api) return []
    const result = await api.importSkillFromGithub({ url })
    if (!result.ok) {
      set({ error: getErrorMessage(result.error, '从 GitHub 导入 Skill 失败') })
      return []
    }
    const imported = result.data.skills
    if (imported.length === 0) return []
    const summaries = imported.map(toSummary)
    const next = summaries.reduce((list, skill) => upsertSkill(list, skill), get().skills)
    set({ skills: next, selectedSlug: imported[0].slug, activeSkill: imported[0], error: null })
    return imported
  },
}))
