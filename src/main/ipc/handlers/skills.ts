import type { IpcMain } from 'electron'
import { dialog } from 'electron'
import type {
  CreateSkillInput,
  ImportSkillZipInput,
  SkillSlugInput,
  ToggleSkillInput,
  UpdateSkillInput,
} from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  createSkill,
  deleteSkill,
  getSkill,
  importSkillZip,
  listSkills,
  toggleSkill,
  updateSkill,
} from '../../services/skills'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

export function registerSkillHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(IPC_CHANNELS.skillsList, () => {
    try {
      return ok({ skills: listSkills() })
    } catch (error) {
      return fail('SKILLS_LIST_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsGet, (_event, input?: SkillSlugInput) => {
    if (!input?.slug) return fail('INVALID_PAYLOAD', 'slug is required.')
    try {
      const skill = getSkill(input.slug)
      if (!skill) return fail('SKILL_NOT_FOUND', 'Skill not found.')
      return ok({ skill })
    } catch (error) {
      return fail('SKILLS_GET_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsCreate, (_event, input?: CreateSkillInput) => {
    if (!input?.name?.trim()) return fail('INVALID_PAYLOAD', 'name is required.')
    try {
      return ok({ skill: createSkill(input) })
    } catch (error) {
      return fail('SKILLS_CREATE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsUpdate, (_event, input?: UpdateSkillInput) => {
    if (!input?.slug) return fail('INVALID_PAYLOAD', 'slug is required.')
    try {
      return ok({ skill: updateSkill(input) })
    } catch (error) {
      return fail('SKILLS_UPDATE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsToggle, (_event, input?: ToggleSkillInput) => {
    if (!input?.slug || typeof input.enabled !== 'boolean') {
      return fail('INVALID_PAYLOAD', 'slug and enabled are required.')
    }
    try {
      return ok({ skill: toggleSkill(input.slug, input.enabled) })
    } catch (error) {
      return fail('SKILLS_TOGGLE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsDelete, (_event, input?: SkillSlugInput) => {
    if (!input?.slug) return fail('INVALID_PAYLOAD', 'slug is required.')
    try {
      deleteSkill(input.slug)
      return ok({ success: true, slug: input.slug })
    } catch (error) {
      return fail('SKILLS_DELETE_FAILED', errorMessage(error))
    }
  })

  ipcMain.handle(IPC_CHANNELS.skillsImportZip, async (_event, input?: ImportSkillZipInput) => {
    try {
      let filePaths = input?.filePaths?.filter((filePath) => filePath.endsWith('.zip')) ?? []
      if (filePaths.length === 0) {
        const result = await dialog.showOpenDialog({
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Skill Zip', extensions: ['zip'] }],
        })
        if (result.canceled) return ok({ skills: [] })
        filePaths = result.filePaths
      }
      const skills = await importSkillZip(filePaths)
      return ok({ skills })
    } catch (error) {
      return fail('SKILLS_IMPORT_ZIP_FAILED', errorMessage(error))
    }
  })
}
