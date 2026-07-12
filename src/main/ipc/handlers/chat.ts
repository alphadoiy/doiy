import type { App, IpcMain, WebContents } from 'electron'
import {
  type ChatToolApprovalDecisionResult,
  type CancelChatStreamInput,
  type CreateChatSessionInput,
  type DeleteChatSessionInput,
  type ChatToolApprovalDecisionInput,
  type ListChatMessagesInput,
  type RenameChatSessionInput,
  type StartChatStreamInput,
  type IpcResponse,
} from '@/shared/ipc'
import { IPC_CHANNELS } from '../channels'
import { fail, ok } from '../response'
import {
  getChatMessageService,
  getChatSessionService,
  getChatStreamService,
  initChatServices,
} from '../../services/chat'

function handleToolApprovalDecision(
  input: ChatToolApprovalDecisionInput | undefined,
  approved: boolean,
): IpcResponse<ChatToolApprovalDecisionResult> {
  if (!input?.streamId || !input.approvalId || !input.toolCallId) {
    return fail('INVALID_PAYLOAD', 'streamId, approvalId and toolCallId are required.')
  }

  try {
    const success = getChatStreamService().respondToolApproval({
      approvalId: input.approvalId,
      approved,
      remember: approved && input.remember === true,
      reason: input.reason,
      streamId: input.streamId,
      toolCallId: input.toolCallId,
    })
    return ok({ success, streamId: input.streamId, approvalId: input.approvalId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    return fail(approved ? 'CHAT_APPROVE_TOOL_FAILED' : 'CHAT_REJECT_TOOL_FAILED', message)
  }
}

export function registerChatHandlers(ipcMain: IpcMain, app: App): void {
  const chatSubscribers = new Set<WebContents>()

  initChatServices(app, (event) => {
    for (const wc of chatSubscribers) {
      if (wc.isDestroyed()) {
        chatSubscribers.delete(wc)
        continue
      }
      wc.send(IPC_CHANNELS.chatStreamEvent, event)
    }
  })

  const trackChatSender = (sender: WebContents): void => {
    if (!chatSubscribers.has(sender)) {
      chatSubscribers.add(sender)
      sender.once('destroyed', () => chatSubscribers.delete(sender))
    }
  }

  ipcMain.handle(IPC_CHANNELS.chatListSessions, async () => {
    try {
      const sessions = getChatSessionService().listSessions()
      return ok({ sessions })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_LIST_SESSIONS_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatCreateSession, async (_event, input?: CreateChatSessionInput) => {
    try {
      const session = getChatSessionService().createSession({ title: input?.title })
      return ok({ session })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_CREATE_SESSION_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatRenameSession, async (_event, input?: RenameChatSessionInput) => {
    if (!input?.sessionId || typeof input.title !== 'string') {
      return fail('INVALID_PAYLOAD', 'sessionId and title are required.')
    }

    try {
      const session = getChatSessionService().renameSession(input.sessionId, input.title)
      if (!session) {
        return fail('CHAT_SESSION_NOT_FOUND', 'Chat session not found.')
      }
      return ok({ session })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_RENAME_SESSION_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatDeleteSession, async (_event, input?: DeleteChatSessionInput) => {
    if (!input?.sessionId) {
      return fail('INVALID_PAYLOAD', 'sessionId is required.')
    }

    try {
      const success = getChatSessionService().deleteSession(input.sessionId)
      if (!success) {
        return fail('CHAT_SESSION_NOT_FOUND', 'Chat session not found.')
      }
      return ok({ success: true, sessionId: input.sessionId })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_DELETE_SESSION_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatListMessages, async (_event, input?: ListChatMessagesInput) => {
    if (!input?.sessionId) {
      return fail('INVALID_PAYLOAD', 'sessionId is required.')
    }

    try {
      const messages = getChatMessageService().listMessages(input.sessionId)
      return ok({ messages })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_LIST_MESSAGES_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatStartStream, async (event, input?: StartChatStreamInput) => {
    trackChatSender(event.sender)
    if (!input?.message || typeof input.message !== 'string') {
      return fail('INVALID_PAYLOAD', 'message is required.')
    }

    try {
      const result = await getChatStreamService().startStream(input)
      return ok(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_START_STREAM_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatCancelStream, async (_event, input?: CancelChatStreamInput) => {
    if (!input?.streamId) {
      return fail('INVALID_PAYLOAD', 'streamId is required.')
    }

    try {
      const success = getChatStreamService().cancelStream(input.streamId)
      return ok({ success, streamId: input.streamId })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return fail('CHAT_CANCEL_STREAM_FAILED', message)
    }
  })

  ipcMain.handle(IPC_CHANNELS.chatApproveToolCall, async (_event, input?: ChatToolApprovalDecisionInput) =>
    handleToolApprovalDecision(input, true),
  )

  ipcMain.handle(IPC_CHANNELS.chatRejectToolCall, async (_event, input?: ChatToolApprovalDecisionInput) =>
    handleToolApprovalDecision(input, false),
  )
}
