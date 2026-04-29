import type { App } from 'electron'
import type { ChatStreamEvent } from '@/shared/ipc'
import { ChatMessageService } from './ChatMessageService'
import { ChatSessionService } from './ChatSessionService'
import { ChatStreamService } from './ChatStreamService'
import { getAgentQueryEngine, getAgentOrchestrator } from '../agent'
import { initPipelines } from './pipelines'

let sessionService: ChatSessionService | null = null
let messageService: ChatMessageService | null = null
let streamService: ChatStreamService | null = null

function ensureSessionService(): ChatSessionService {
  if (!sessionService) {
    sessionService = new ChatSessionService()
  }
  return sessionService
}

function ensureMessageService(): ChatMessageService {
  if (!messageService) {
    messageService = new ChatMessageService()
  }
  return messageService
}

export function getChatSessionService(): ChatSessionService {
  return ensureSessionService()
}

export function getChatMessageService(): ChatMessageService {
  return ensureMessageService()
}

export function initChatServices(app: App, emitEvent: (event: ChatStreamEvent) => void): void {
  if (streamService) return
  ensureSessionService()
  ensureMessageService()
  initPipelines(app, getAgentQueryEngine(), getAgentOrchestrator())
  streamService = new ChatStreamService(app, emitEvent)
}

export function getChatStreamService(): ChatStreamService {
  if (!streamService) {
    throw new Error('Chat services not initialized')
  }
  return streamService
}

export function stopChatServices(): void {
  streamService = null
  sessionService = null
  messageService = null
}

export { ChatSessionService } from './ChatSessionService'
export { ChatMessageService } from './ChatMessageService'
export { ChatStreamService } from './ChatStreamService'
