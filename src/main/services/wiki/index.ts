export {
  initWikiStorage,
  getWikiDir,
  listWikiPages,
  listWikiContentPages,
  readWikiPage,
  writeWikiPage,
  deleteWikiPage,
  sanitizeWikiSlug,
  rebuildWikiIndex,
  appendWikiLog,
} from './WikiStorageService'

export { scheduleWikiCleanupForSource, scheduleWikiCompileForSource } from './WikiSchedulerService'
export {
  WIKI_SOURCE_CONTEXT_MAX_CHARS,
  clipWikiSourceText,
  createWikiError,
  toWikiSourceSnapshot,
  WikiSourceService,
} from './WikiSourceService'
export { WikiCompilerService } from './WikiCompilerService'
export { getWikiStatusRepository } from './WikiStatusRepository'
export { WikiQueryService } from './WikiQueryService'
export { getWikiRecallService, WikiRecallService } from './WikiRecallService'
export { getWikiWritebackGate, WikiWritebackGate } from './WikiWritebackGate'

export type { WikiPage, WikiLogRecord } from './WikiStorageService'
export type {
  CodedWikiError,
  LoadWikiSourceOptions,
  WikiErrorCode,
  WikiSourceContent,
  WikiSourceSnapshot,
} from './WikiSourceService'
export type { WikiCleanupInput, WikiCompileInput, WikiPersistInsightInput, WikiTaskResult } from './WikiCompilerService'
export type { WikiQueryInput } from './WikiQueryService'
export type { WikiRecallResult } from './WikiRecallService'
export type { WikiWritebackDecision } from './WikiWritebackGate'
