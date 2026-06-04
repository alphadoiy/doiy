import { useEffect, useMemo, useState, useRef, useCallback } from "react";
import { BookOpen, BrainCircuit, ChevronDown, MessageSquare } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import AgentInputComposer from "../ui/AgentInputComposer";
import HypotrochoidLoader from "../ui/HypotrochoidLoader";
import ModeSelector from "../chat/ModeSelector";
import { createChatMarkdownComponents } from "../chat/chat-markdown";
import { wikiRemarkPlugins } from "../markdown/wiki-links";
import { useKnowledgeActionsStore } from "../../store/useKnowledgeActionsStore";
import { useDocumentViewerStore } from "../../store/useDocumentViewerStore";
import { useTabStore } from "../../store/useTabStore";
import { ToolIcon } from "../chat/tool-icons";
import {
  selectKnowledgeQueryError,
  selectKnowledgeQueryMessages,
  selectKnowledgeQueryPanelExpanded,
  type KnowledgeQueryMessage,
  useKnowledgeQueryStore,
} from "../../store/useKnowledgeQueryStore";
import {
  selectChatPipelineMode,
  selectWikiWritebackEnabled,
  useChatStore,
} from "../../store/useChatStore";

type CommandOption = {
  name: "/new" | "/clear" | "/help";
  description: string;
  mention: string;
};

const COMMAND_OPTIONS: CommandOption[] = [
  { name: "/new", description: "清空当前对话并开始新会话", mention: "/new " },
  { name: "/clear", description: "清空当前消息历史", mention: "/clear " },
  { name: "/help", description: "查看可用命令", mention: "/help " },
];

function renderMentionText(text: string) {
  const parts = text.split(/(\/[a-z]+)/g);
  return parts.map((part, index) => {
    if (/^\/[a-z]+$/.test(part)) {
      return (
        <span
          key={`m-${index}`}
          className="rounded bg-(--kb-hover) px-1.5 py-0.5 text-[11px] font-medium text-(--kb-accent)"
        >
          {part}
        </span>
      );
    }
    return <span key={`t-${index}`}>{part}</span>;
  });
}

function ToolLine({
  tool,
}: {
  tool: { toolCallId: string; toolName: string; status: "running" | "done" | "error"; input?: string; output?: string };
}) {
  const statusText = tool.status === "running" ? "运行中" : tool.status === "done" ? "完成" : "失败";
  const statusClass =
    tool.status === "error" ? "text-(--kb-danger-fg)" : "text-(--outline-variant)";

  return (
    <details className="rounded-md border border-(--kb-border) bg-(--kb-card)">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-[11px] text-(--on-surface-variant)">
        <ToolIcon toolName={tool.toolName} status={tool.status} size={13} className="-my-1" />
        <span className="flex-1 truncate">{tool.toolName}</span>
        <span className={statusClass}>{statusText}</span>
      </summary>
      <div className="space-y-2 border-t border-(--kb-border) px-2.5 py-2">
        {tool.input && (
          <pre className="doiy-scrollbar m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-hover) p-2 text-[11px] text-(--on-surface-variant)">
            {tool.input}
          </pre>
        )}
        {tool.output && (
          <pre className="doiy-scrollbar m-0 overflow-x-auto whitespace-pre-wrap rounded bg-(--kb-hover) p-2 text-[11px] text-(--on-surface-variant)">
            {tool.output}
          </pre>
        )}
      </div>
    </details>
  );
}

function getModeLabel(message: KnowledgeQueryMessage) {
  if (message.pipelineMode === "wiki") return message.wikiWriteback === false ? "Wiki" : "Wiki 写回";
  if (message.pipelineMode === "default") return "默认";
  return "知识库";
}

function ModePill({ message }: { message: KnowledgeQueryMessage }) {
  const Icon = message.pipelineMode === "wiki"
    ? BrainCircuit
    : message.pipelineMode === "default"
      ? MessageSquare
      : BookOpen;

  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-md border border-(--kb-border) bg-(--kb-card) px-1.5 text-[10px] leading-none text-(--on-surface-variant)">
      <Icon size={10} strokeWidth={1.8} />
      <span>{getModeLabel(message)}</span>
    </span>
  );
}

export default function KnowledgeQueryPanel() {
  const submitQuery = useKnowledgeActionsStore((s) => s.submitQuery);
  const initialize = useKnowledgeQueryStore((s) => s.initialize);
  const subscribeEvents = useKnowledgeQueryStore((s) => s.subscribeEvents);
  const setPanelExpanded = useKnowledgeQueryStore((s) => s.setPanelExpanded);
  const openDocumentInTab = useTabStore((s) => s.openDocumentInTab);
  const openWikiFilePreviewTab = useTabStore((s) => s.openWikiFilePreviewTab);
  const jumpToCitation = useDocumentViewerStore((s) => s.jumpToCitation);

  const messages = useKnowledgeQueryStore(selectKnowledgeQueryMessages);
  const panelExpanded = useKnowledgeQueryStore(selectKnowledgeQueryPanelExpanded);
  const error = useKnowledgeQueryStore(selectKnowledgeQueryError);
  const currentMode = useChatStore(selectChatPipelineMode);
  const wikiWritebackEnabled = useChatStore(selectWikiWritebackEnabled);
  const [draft, setDraft] = useState("");
  const [replaceRequest, setReplaceRequest] = useState<{ id: number; text: string } | undefined>(undefined);

  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    initialize();
    const dispose = subscribeEvents();
    return () => dispose();
  }, [initialize, subscribeEvents]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || !panelExpanded || messages.length === 0) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, panelExpanded]);

  const commandQuery = useMemo(() => {
    const raw = draft.trimStart();
    if (!raw.startsWith("/")) return null;
    const token = raw.slice(1).split(/\s+/)[0] ?? "";
    return token.toLowerCase();
  }, [draft]);

  const commandOptions = useMemo(() => {
    if (commandQuery === null) return [];
    return COMMAND_OPTIONS.filter((item) =>
      item.name.slice(1).startsWith(commandQuery),
    );
  }, [commandQuery]);
  const showToggleButton = messages.length > 0;
  const placeholder = currentMode === "wiki"
    ? wikiWritebackEnabled
      ? "询问 Wiki，回答后可写回"
      : "询问 Wiki，仅基于已有页面"
    : currentMode === "knowledge"
      ? "基于知识库提问（输入 / 选择命令）"
      : "直接对话（输入 / 选择命令）";
  const handleOpenWikiLink = useCallback(async (slug: string, title: string) => {
    await openWikiFilePreviewTab(slug, title);
  }, [openWikiFilePreviewTab]);
  const markdownComponents = useMemo(
    () => createChatMarkdownComponents({ onOpenWikiLink: handleOpenWikiLink }),
    [handleOpenWikiLink],
  );

  const handleOpenCitation = async (citation: {
    documentId: string;
    documentName?: string;
    startOffset?: number;
    endOffset?: number;
    offsetScope?: 'document' | 'region';
    page?: number;
    paragraph?: number;
    quote?: string;
  }) => {
    await openDocumentInTab(citation.documentId, citation.documentName ?? citation.documentId);
    jumpToCitation({
      documentId: citation.documentId,
      startOffset: citation.startOffset,
      endOffset: citation.endOffset,
      offsetScope: citation.offsetScope,
      page: citation.page,
      paragraph: citation.paragraph,
      quote: citation.quote,
    });
  };

  return (
    <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 px-5 pb-3">
      {showToggleButton && (
        <button
          type="button"
          className="pointer-events-auto absolute right-7 -top-8 inline-flex h-7 items-center gap-1 rounded-md border border-(--kb-border) bg-[var(--kb-chat-glass)] px-2 text-[11px] text-(--on-surface-variant) backdrop-blur-[16px] transition-colors hover:bg-(--kb-hover) hover:text-(--on-surface)"
          onClick={() => setPanelExpanded(!panelExpanded)}
        >
          <motion.span
            animate={{ rotate: panelExpanded ? 0 : 180 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="inline-flex"
          >
            <ChevronDown size={12} />
          </motion.span>
        </button>
      )}

      <div className="pointer-events-auto rounded-xl border border-[var(--kb-chat-glass-border)] bg-[var(--kb-chat-glass)] shadow-[0_8px_24px_rgba(0,0,0,0.08)] backdrop-blur-[22px]">
        <AnimatePresence initial={false}>
          {panelExpanded && messages.length > 0 && (
            <motion.div
              ref={listRef}
              initial={{ height: 0, opacity: 0, y: 6 }}
              animate={{ height: "auto", opacity: 1, y: 0 }}
              exit={{ height: 0, opacity: 0, y: 6 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="overflow-hidden border-b border-[var(--kb-chat-glass-border)]"
            >
              <div className="kb-agent-history max-h-[280px] space-y-3 overflow-y-auto px-3 py-3">
                {messages.map((message) => (
                  <div key={message.id} className="space-y-1.5">
                    <div className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div className={`flex max-w-[85%] flex-col gap-1 ${message.role === "user" ? "items-end" : "items-start"}`}>
                        {message.role === "assistant" && message.pipelineMode && message.pipelineMode !== "knowledge" && (
                          <ModePill message={message} />
                        )}
                        <div
                          className={`rounded-xl px-3 py-2 text-[12px] leading-6 ${
                            message.role === "user"
                              ? "border border-(--kb-border) bg-(--kb-active) text-(--on-surface)"
                              : message.role === "system"
                                ? "border border-(--kb-border) bg-(--kb-card) text-(--on-surface-variant)"
                                : "border border-(--kb-border) bg-(--kb-menu-bg) text-(--on-surface)"
                          }`}
                        >
                          {message.text
                            ? message.role === "user"
                              ? renderMentionText(message.text)
                              : (
                                  <ReactMarkdown remarkPlugins={wikiRemarkPlugins} components={markdownComponents}>
                                    {message.text}
                                  </ReactMarkdown>
                                )
                            : (message.status === "streaming" ? (
                                <HypotrochoidLoader size={16} className="!gap-0 text-(--on-surface)" />
                              ) : "")}
                        </div>
                      </div>
                    </div>

                    {message.tools.length > 0 && (
                      <div className="space-y-1.5 pl-1">
                        {message.tools.map((tool) => (
                          <ToolLine key={tool.toolCallId} tool={tool} />
                        ))}
                      </div>
                    )}

                    {message.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1 pl-1">
                        {message.citations.slice(0, 5).map((citation, index) => (
                          <button
                            type="button"
                            key={`${citation.documentId}-${citation.page ?? "p"}-${citation.paragraph ?? "g"}-${index}`}
                            className="cursor-pointer rounded bg-(--kb-hover) px-2 py-0.5 text-[11px] text-(--on-surface-variant) transition-colors hover:bg-(--kb-card) hover:text-(--on-surface)"
                            onClick={() => void handleOpenCitation(citation)}
                          >
                            {citation.documentName ?? citation.documentId}
                            {citation.page ? ` · p${citation.page}` : ""}
                            {citation.paragraph ? ` · ¶${citation.paragraph}` : ""}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && <div className="px-3 pt-2 text-[11px] text-(--kb-danger-fg)">{error}</div>}

        <div className="relative">
          {commandOptions.length > 0 && (
            <div className="absolute right-2 bottom-[calc(100%+6px)] left-2 z-30 rounded-lg border border-(--kb-border) bg-(--kb-menu-bg) p-1 shadow-[0_10px_28px_rgba(0,0,0,0.12)] backdrop-blur-[16px]">
              {commandOptions.map((option) => (
                <button
                  key={option.name}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-(--on-surface-variant) transition-colors hover:bg-(--kb-hover) hover:text-(--on-surface)"
                  onClick={() => {
                    setReplaceRequest({ id: Date.now(), text: option.mention });
                  }}
                >
                  <span className="rounded bg-(--kb-hover) px-1.5 py-0.5 text-[11px] font-medium text-(--kb-accent)">
                    {option.name}
                  </span>
                  <span className="truncate">{option.description}</span>
                </button>
              ))}
            </div>
          )}

          <AgentInputComposer
            variant="compact"
            placeholder={placeholder}
            enableSkills={false}
            onSubmit={(payload) => submitQuery(payload.text)}
            onTextChange={setDraft}
            replaceTextRequest={replaceRequest}
            className={messages.length > 0 && panelExpanded ? "rounded-b-xl" : "rounded-xl"}
            toolbarLeft={<ModeSelector />}
          />
        </div>
      </div>
    </div>
  );
}
