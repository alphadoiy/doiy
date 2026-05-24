import type { IpcMain } from 'electron'
import type {
  CreateAgentSkillInput,
  ImportAgentSkillZipInput,
  UpdateAgentSkillInput,
} from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  createSkill,
  deleteSkill,
  getSkill,
  importSkillFromZipPath,
  listSkills,
  openSkillZipDialogAndImport,
  readResource,
  updateSkill,
} from '../../services/agent/skills'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function registerAgentSkillHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(IPC_CHANNELS.agentSkillsList, async (_event, payload?: { workspaceId?: string }) => {
    try {
      return ok({ skills: listSkills(payload?.workspaceId) })
    } catch (error) {
      return fail('AGENT_SKILLS_LIST_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSkillsGet, async (_event, payload?: { id?: string }) => {
    if (!payload?.id) return fail('INVALID_PAYLOAD', 'Skill ID is required.')
    try {
      const skill = getSkill(payload.id)
      if (!skill) return fail('AGENT_SKILL_NOT_FOUND', 'Skill not found.')
      return ok({ skill })
    } catch (error) {
      return fail('AGENT_SKILL_GET_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSkillsCreate, async (_event, payload?: CreateAgentSkillInput) => {
    if (!payload?.name?.trim()) return fail('INVALID_PAYLOAD', 'Skill name is required.')
    if (!payload?.description?.trim()) return fail('INVALID_PAYLOAD', 'Skill description is required.')
    if (!payload?.content?.trim()) return fail('INVALID_PAYLOAD', 'Skill content is required.')
    try {
      return ok({ skill: createSkill(payload) })
    } catch (error) {
      return fail('AGENT_SKILL_CREATE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSkillsUpdate, async (_event, payload?: UpdateAgentSkillInput) => {
    if (!payload?.id) return fail('INVALID_PAYLOAD', 'Skill ID is required.')
    try {
      return ok({ skill: updateSkill(payload) })
    } catch (error) {
      return fail('AGENT_SKILL_UPDATE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSkillsDelete, async (_event, payload?: { id?: string }) => {
    if (!payload?.id) return fail('INVALID_PAYLOAD', 'Skill ID is required.')
    try {
      const skill = deleteSkill(payload.id)
      return ok({ deleted: Boolean(skill), ...(skill ? { skill } : {}) })
    } catch (error) {
      return fail('AGENT_SKILL_DELETE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.agentSkillsImportZip, async (_event, payload?: ImportAgentSkillZipInput) => {
    try {
      if (payload?.zipPath?.trim()) {
        const result = importSkillFromZipPath({ workspaceId: payload.workspaceId, zipPath: payload.zipPath })
        return ok(result)
      }
      const result = await openSkillZipDialogAndImport(payload?.workspaceId)
      if (!result) return ok({ skill: null, status: 'cancelled' })
      return ok(result)
    } catch (error) {
      return fail('AGENT_SKILL_IMPORT_ZIP_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.agentSkillsReadResource,
    async (_event, payload?: { idOrIdentifier?: string; path?: string; workspaceId?: string }) => {
      if (!payload?.idOrIdentifier) return fail('INVALID_PAYLOAD', 'Skill ID or identifier is required.')
      if (!payload?.path) return fail('INVALID_PAYLOAD', 'Resource path is required.')
      try {
        return ok({ content: readResource(payload as { idOrIdentifier: string; path: string; workspaceId?: string }) })
      } catch (error) {
        return fail('AGENT_SKILL_READ_RESOURCE_FAILED', errorMessage(error))
      }
    },
  )
}
