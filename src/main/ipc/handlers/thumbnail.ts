import type { IpcMain } from 'electron'
import fs from 'node:fs'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import { getThumbnailPath, thumbnailExists } from '../../services/thumbnail'
import { getDocumentById } from '../../services/knowledge'

interface GetThumbnailPathPayload {
  documentId: string
}

export function registerThumbnailHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(
    IPC_CHANNELS.getThumbnailPath,
    (_event, payload?: GetThumbnailPathPayload) => {
      if (!payload?.documentId) {
        return fail('INVALID_PAYLOAD', 'Document ID is required.')
      }

      try {
        const doc = getDocumentById(payload.documentId)
        if (!doc) {
          return fail('DOCUMENT_NOT_FOUND', 'Document not found.')
        }

        if (!doc.thumbnailPath || doc.thumbnailStatus !== 'ready') {
          return fail('THUMBNAIL_NOT_READY', 'Thumbnail not available.')
        }

        const fullPath = getThumbnailPath(doc.thumbnailPath)
        if (!thumbnailExists(doc.thumbnailPath)) {
          return fail('THUMBNAIL_NOT_FOUND', 'Thumbnail file not found.')
        }

        const base64 = fs.readFileSync(fullPath, { encoding: 'base64' })
        return ok({ path: fullPath, dataUrl: `data:image/png;base64,${base64}` })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error'
        return fail('GET_THUMBNAIL_PATH_FAILED', msg)
      }
    }
  )
}
