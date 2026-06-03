import type { App, IpcMain } from 'electron'
import type { ArtifactReadInput } from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { readArtifact } from '../../services/artifacts'

export function registerArtifactHandlers(ipcMain: IpcMain, app: App): void {
  ipcMain.handle(IPC_CHANNELS.artifactRead, async (_event, input?: ArtifactReadInput) => {
    try {
      if (!input?.path) return fail('INVALID_PAYLOAD', 'path is required.')
      return ok(readArtifact(app, input.path))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('ARTIFACT_READ_FAILED', message)
    }
  })
}
