import { create } from "zustand";
import type {
  AgentCitation,
  AgentStreamEvent,
  AgentStreamEventPayloadMap,
  ChatPipelineMode,
} from "@/shared/ipc";

type KnowledgeQueryTool = {
  toolCallId: string;
  toolName: string;
  status: "running" | "done" | "error";
  input?: string;
  output?: string;
};

export type KnowledgeQueryMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  pipelineMode?: ChatPipelineMode;
  wikiWriteback?: boolean;
  status: "streaming" | "done" | "error" | "cancelled";
  tools: KnowledgeQueryTool[];
  citations: AgentCitation[];
  createdAt: number;
  updatedAt: number;
};

interface KnowledgeQueryState {
  messages: KnowledgeQueryMessage[];
  panelExpanded: boolean;
  isStreaming: boolean;
  error: string | null;
  isSubscribed: boolean;
}

interface KnowledgeQueryActions {
  initialize: () => void;
  subscribeEvents: () => () => void;
  setPanelExpanded: (expanded: boolean) => void;
  submitPrompt: (
    text: string,
    options?: {
      contextDocumentIds?: string[];
      mode?: "global" | "focused";
      pipelineMode?: ChatPipelineMode;
      wikiWriteback?: boolean;
    },
  ) => Promise<void>;
}

let cleanupStreamListener: (() => void) | null = null;
const streamBindings = new Map<string, string>();
const pendingBindings = new Map<string, string>();

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function makeMessage(
  role: KnowledgeQueryMessage["role"],
  text: string,
  status: KnowledgeQueryMessage["status"] = "done",
  pipelineMode?: ChatPipelineMode,
  wikiWriteback?: boolean,
): KnowledgeQueryMessage {
  const now = Date.now();
  return {
    id: `kb-msg-${makeId()}`,
    role,
    text,
    pipelineMode,
    wikiWriteback,
    status,
    tools: [],
    citations: [],
    createdAt: now,
    updatedAt: now,
  };
}

function upsertTool(tools: KnowledgeQueryTool[], tool: KnowledgeQueryTool): KnowledgeQueryTool[] {
  const index = tools.findIndex((item) => item.toolCallId === tool.toolCallId);
  if (index < 0) return [...tools, tool];
  const next = [...tools];
  const current = next[index];
  next[index] = {
    ...current,
    ...tool,
    input: tool.input ?? current.input,
    output: tool.output ?? current.output,
  };
  return next;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function formatPiValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function readPiTextDelta(value: unknown): string {
  const event = asRecord(value);
  return typeof event?.delta === "string" ? event.delta : "";
}

function readPiToolOutput(value: unknown): string {
  const record = asRecord(value);
  const content = Array.isArray(record?.content) ? record.content : [];
  const text = content
    .map((part) => {
      const item = asRecord(part);
      return item?.type === "text" && typeof item.text === "string" ? item.text : "";
    })
    .filter(Boolean)
    .join("\n");
  return text || formatPiValue(value);
}

function updateAssistantMessage(
  messages: KnowledgeQueryMessage[],
  messageId: string,
  mutator: (message: KnowledgeQueryMessage) => KnowledgeQueryMessage,
): KnowledgeQueryMessage[] {
  return messages.map((message) => (message.id === messageId ? mutator(message) : message));
}

function resolveAssistantMessageId(event: AgentStreamEvent): string | null {
  const fromStream = streamBindings.get(event.streamId);
  if (fromStream) return fromStream;
  if (!event.clientViewId) return null;
  const fromPending = pendingBindings.get(event.clientViewId);
  if (!fromPending) return null;
  streamBindings.set(event.streamId, fromPending);
  return fromPending;
}

function applyStreamEvent(
  event: AgentStreamEvent,
  set: (
    partial:
      | Partial<KnowledgeQueryState & KnowledgeQueryActions>
      | ((
          state: KnowledgeQueryState & KnowledgeQueryActions,
        ) => Partial<KnowledgeQueryState & KnowledgeQueryActions>),
  ) => void,
) {
  const assistantMessageId = resolveAssistantMessageId(event);
  if (!assistantMessageId) return;

  if (event.kind === "agent.query.pi.event") {
    const payload = event.payload as AgentStreamEventPayloadMap["agent.query.pi.event"];
    const piEvent = payload.event;
    if (piEvent.type === "message_update") {
      const update = asRecord(piEvent.assistantMessageEvent);
      if (update?.type !== "text_delta") return;
      const delta = readPiTextDelta(update);
      if (!delta) return;
      set((state) => ({
        messages: updateAssistantMessage(state.messages, assistantMessageId, (message) => ({
          ...message,
          status: "streaming",
          text: `${message.text}${delta}`,
          updatedAt: event.timestamp,
        })),
      }));
      return;
    }

    if (piEvent.type === "tool_execution_start" || piEvent.type === "tool_execution_update") {
      set((state) => ({
        messages: updateAssistantMessage(state.messages, assistantMessageId, (message) => ({
          ...message,
          status: "streaming",
          tools: upsertTool(message.tools, {
            toolCallId: piEvent.toolCallId,
            toolName: piEvent.toolName,
            status: "running",
            input: formatPiValue(piEvent.args),
          }),
          updatedAt: event.timestamp,
        })),
      }));
      return;
    }

    if (piEvent.type === "tool_execution_end") {
      set((state) => ({
        messages: updateAssistantMessage(state.messages, assistantMessageId, (message) => ({
          ...message,
          status: "streaming",
          tools: upsertTool(message.tools, {
            toolCallId: piEvent.toolCallId,
            toolName: piEvent.toolName,
            status: piEvent.isError ? "error" : "done",
            output: readPiToolOutput(piEvent.result),
          }),
          updatedAt: event.timestamp,
        })),
      }));
      return;
    }
  }

  if (event.kind === "agent.query.meta") {
    const payload = event.payload as AgentStreamEventPayloadMap["agent.query.meta"];
    set((state) => ({
      messages: updateAssistantMessage(state.messages, assistantMessageId, (message) => ({
        ...message,
        citations: payload.citations,
        updatedAt: event.timestamp,
      })),
    }));
    return;
  }

  if (event.kind === "agent.query.complete") {
    const payload = event.payload as AgentStreamEventPayloadMap["agent.query.complete"];
    set((state) => ({
      messages: updateAssistantMessage(state.messages, assistantMessageId, (message) => {
        const hasVisibleText = message.text.trim().length > 0;
        const status = payload.finishReason === "error"
          ? "error"
          : payload.finishReason === "cancelled"
            ? "cancelled"
            : "done";
        return {
          ...message,
          status,
          text: hasVisibleText ? message.text : (payload.final?.answer ?? ""),
          citations: payload.final?.citations ?? message.citations,
          updatedAt: event.timestamp,
        };
      }),
      isStreaming: false,
      error: payload.error?.message ?? null,
    }));
    streamBindings.delete(event.streamId);
    if (event.clientViewId) pendingBindings.delete(event.clientViewId);
  }
}

function executeCommand(
  text: string,
  set: (
    partial:
      | Partial<KnowledgeQueryState & KnowledgeQueryActions>
      | ((
          state: KnowledgeQueryState & KnowledgeQueryActions,
        ) => Partial<KnowledgeQueryState & KnowledgeQueryActions>),
  ) => void,
): boolean {
  const raw = text.trim();
  if (!raw.startsWith("/")) return false;
  const [command] = raw.slice(1).split(/\s+/);

  if (command === "new" || command === "clear") {
    set({ messages: [], error: null });
    return true;
  }

  if (command === "help") {
    set((state) => ({
      messages: [...state.messages, makeMessage("system", "命令: /new, /clear, /help")],
      error: null,
    }));
    return true;
  }

  set((state) => ({
    messages: [...state.messages, makeMessage("system", `未知命令: /${command}`)],
  }));
  return true;
}

export const useKnowledgeQueryStore = create<KnowledgeQueryState & KnowledgeQueryActions>(
  (set) => ({
    messages: [],
    panelExpanded: true,
    isStreaming: false,
    error: null,
    isSubscribed: false,

    initialize: () => {},

    subscribeEvents: () => {
      const api = window.workbench;
      if (!api) return () => {};

      set((state) => {
        if (state.isSubscribed) return {};
        cleanupStreamListener = api.onAgentQueryStreamEvent((event) => {
          applyStreamEvent(event, set);
        });
        return { isSubscribed: true };
      });

      return () => {
        cleanupStreamListener?.();
        cleanupStreamListener = null;
        streamBindings.clear();
        pendingBindings.clear();
        set({ isSubscribed: false, isStreaming: false });
      };
    },

    setPanelExpanded: (expanded) => set({ panelExpanded: expanded }),

    submitPrompt: async (text, options) => {
      const api = window.workbench;
      if (!api) return;

      const trimmed = text.trim();
      if (!trimmed) return;
      if (executeCommand(trimmed, set)) return;

      const pipelineMode = options?.pipelineMode ?? "knowledge";
      const wikiWriteback = pipelineMode === "wiki" ? options?.wikiWriteback !== false : undefined;
      const userMessage = makeMessage("user", trimmed, "done", pipelineMode, wikiWriteback);
      const assistantMessage = makeMessage("assistant", "", "streaming", pipelineMode, wikiWriteback);
      const clientViewId = `kb-${makeId()}`;

      pendingBindings.set(clientViewId, assistantMessage.id);
      set((state) => ({
        messages: [...state.messages, userMessage, assistantMessage],
        isStreaming: true,
        error: null,
      }));

      const response = await api.queryAgentStream({
        question: trimmed,
        contextDocumentIds: options?.contextDocumentIds,
        mode: options?.mode,
        pipelineMode,
        wikiWriteback,
        clientViewId,
      });

      if (!response.ok) {
        pendingBindings.delete(clientViewId);
        set((state) => ({
          messages: updateAssistantMessage(state.messages, assistantMessage.id, (message) => ({
            ...message,
            status: "error",
            text: response.error.message,
            updatedAt: Date.now(),
          })),
          isStreaming: false,
          error: response.error.message,
        }));
        return;
      }

      pendingBindings.delete(clientViewId);
      streamBindings.set(response.data.streamId, assistantMessage.id);
    },
  }),
);

export const selectKnowledgeQueryMessages = (s: KnowledgeQueryState & KnowledgeQueryActions) => s.messages;
export const selectKnowledgeQueryPanelExpanded = (s: KnowledgeQueryState & KnowledgeQueryActions) => s.panelExpanded;
export const selectKnowledgeQueryError = (s: KnowledgeQueryState & KnowledgeQueryActions) => s.error;
