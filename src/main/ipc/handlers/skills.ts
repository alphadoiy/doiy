import type { IpcMain } from 'electron'
import { BrowserWindow, dialog } from 'electron'
import type {
  CreateSkillInput,
  ImportSkillFromGithubInput,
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
  onSkillsChanged,
  toggleSkill,
  updateSkill,
} from '../../services/skills'
import { downloadResource, resolveGithubSkillDownloadSource } from '../../services/resources/ResourceService'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

function githubZipUrls(input: ImportSkillFromGithubInput): Array<{ url: string; filename: string }> {
  const raw = input.url.trim()
  const parsed = new URL(raw)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.')
  }

  const parts = parsed.pathname.split('/').filter(Boolean)
  if (parsed.hostname !== 'github.com' || parts.length < 2) {
    return [{ url: parsed.toString(), filename: 'skill.zip' }]
  }

  const owner = parts[0]
  const repo = parts[1].replace(/\.git$/, '')
  if (!owner || !repo) throw new Error('Invalid GitHub repository URL.')

  if (parts[2] === 'archive') {
    return [{ url: parsed.toString(), filename: `${repo}.zip` }]
  }

  const ref = input.ref?.trim() || (parts[2] === 'tree' && parts[3] ? parts[3] : undefined)
  const refs = ref ? [ref] : ['main', 'master']
  return refs.map((item) => {
    const zipUrl = new URL(`https://codeload.github.com/${owner}/${repo}/zip/refs/heads/${encodeURIComponent(item)}`)
    return { url: zipUrl.toString(), filename: `${repo}-${item.replace(/[^a-zA-Z0-9._-]+/g, '-')}.zip` }
  })
}

export function registerSkillHandlers(ipcMain: IpcMain): void {
  onSkillsChanged((payload) => {
    for (const window of BrowserWindow.getAllWindows()) {
      const webContents = window.webContents
      if (webContents.isDestroyed()) continue
      webContents.send(IPC_CHANNELS.skillsChanged, payload)
    }
  })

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

  ipcMain.handle(IPC_CHANNELS.skillsImportGithub, async (_event, input?: ImportSkillFromGithubInput) => {
    if (!input?.url?.trim()) return fail('INVALID_PAYLOAD', 'url is required.')
    try {
      const readmeSource = await resolveGithubSkillDownloadSource(input.url)
      const sources = readmeSource ? [readmeSource] : githubZipUrls(input)
      let download: Awaited<ReturnType<typeof downloadResource>> | null = null
      let lastError: unknown = null
      for (const source of sources) {
        try {
          download = await downloadResource({ ...source, maxBytes: readmeSource ? 100_000_000 : undefined })
          break
        } catch (error) {
          lastError = error
        }
      }
      if (!download) throw lastError instanceof Error ? lastError : new Error('Download failed.')
      const skills = await importSkillZip([download.path])
      return ok({ skills })
    } catch (error) {
      return fail('SKILLS_IMPORT_GITHUB_FAILED', errorMessage(error))
    }
  })
}
