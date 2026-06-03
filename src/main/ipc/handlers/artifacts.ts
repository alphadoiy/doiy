import type { App, IpcMain } from 'electron'
import type { ArtifactDeleteInput, ArtifactReadInput } from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { deleteArtifact, listArtifacts, readArtifact } from '../../services/artifacts'

export function registerArtifactHandlers(ipcMain: IpcMain, app: App): void {
  ipcMain.handle(IPC_CHANNELS.artifactList, async () => {
    try {
      return ok(listArtifacts(app))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('ARTIFACT_LIST_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.artifactRead, async (_event, input?: ArtifactReadInput) => {
    try {
      if (!input?.path) return fail('INVALID_PAYLOAD', 'path is required.')
      return ok(readArtifact(app, input.path))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('ARTIFACT_READ_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.artifactDelete, async (_event, input?: ArtifactDeleteInput) => {
    try {
      if (!input?.path) return fail('INVALID_PAYLOAD', 'path is required.')
      return ok(deleteArtifact(app, input.path))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('ARTIFACT_DELETE_FAILED', message)
    }
  })
}
