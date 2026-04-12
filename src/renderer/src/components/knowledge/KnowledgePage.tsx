import {
  MessageSquare,
  Paperclip,
  Scissors,
  Send,
  ChevronDown,
} from "lucide-react";
import "./knowledge-minimal.css";
import RichInput from "../ui/RichInput";
import KnowledgeGrid from "./KnowledgeGrid";
import KnowledgeToolbar from "./KnowledgeToolbar";
import KnowledgeTree from "./KnowledgeTree";
import { useKnowledgeActionsStore } from "../../store/useKnowledgeActionsStore";
import { useAgentStore } from "../../store/useAgentStore";

export default function KnowledgePage() {
  const submitQuery = useKnowledgeActionsStore((s) => s.submitQuery);
  const jobs = useAgentStore((s) => s.jobs);
  const latestQueryResult = useAgentStore((s) => s.latestQueryResult);
  const isQuerying = useAgentStore((s) => s.isQuerying);
  const agentError = useAgentStore((s) => s.error);

  const latestJob = jobs[0];

  return (
    <div className="flex h-full min-h-0">
      <KnowledgeTree />

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <KnowledgeToolbar />

        <KnowledgeGrid />

        <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-10 px-5 pt-3 pb-3.5">
          <div className="pointer-events-auto mb-2 rounded-xl border border-[var(--kb-chat-glass-border)] bg-[var(--kb-chat-glass)] px-3 py-2 text-xs text-[var(--on-surface-variant)] backdrop-blur-[20px]">
            <div className="mb-1 flex items-center gap-2">
              <span>Agent</span>
              <span className="rounded bg-[var(--kb-hover)] px-2 py-0.5 text-[11px]">
                {isQuerying ? "querying" : latestJob?.status ?? "idle"}
              </span>
            </div>
            {agentError && <div className="mb-1 text-[var(--error)]">{agentError}</div>}
            {latestQueryResult && (
              <div className="space-y-1">
                <div className="line-clamp-2 text-[var(--on-surface)]">{latestQueryResult.answer}</div>
                {latestQueryResult.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {latestQueryResult.citations.slice(0, 3).map((citation, index) => (
                      <span
                        key={`${citation.documentId}-${citation.page ?? "p"}-${citation.paragraph ?? "g"}-${index}`}
                        className="rounded bg-[var(--kb-hover)] px-2 py-0.5 text-[11px]"
                      >
                        {citation.documentName ?? citation.documentId}
                        {citation.page ? ` · p${citation.page}` : ""}
                        {citation.paragraph ? ` · ¶${citation.paragraph}` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <RichInput
            placeholder="基于当前文件夹提问"
            minHeight={32}
            maxHeight={120}
            fontSize="13px"
            paddingX="14px"
            paddingTop="8px"
            paddingBottom="6px"
            onSubmit={submitQuery}
            className="pointer-events-auto rounded-[14px] border border-[var(--kb-chat-glass-border)] bg-[var(--kb-chat-glass)] shadow-[0_2px_16px_rgba(0,0,0,0.08)] backdrop-blur-[24px] backdrop-saturate-[1.4] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--kb-chat-glass-border-focus)] focus-within:shadow-[0_2px_16px_rgba(0,0,0,0.08),0_0_0_2px_var(--kb-chat-glass-ring)]"
            toolbarLeft={
              <div className="flex shrink-0 items-center gap-1">
                <button className="inline-flex cursor-pointer items-center gap-[3px] rounded-[5px] bg-[var(--kb-hover)] px-2 py-[3px] text-[11px] whitespace-nowrap text-[var(--on-surface-variant)] transition-[background,color] duration-[120ms] hover:bg-[var(--kb-active)] hover:text-[var(--on-surface)]">
                  <MessageSquare size={12} />
                  对话模式
                  <ChevronDown size={10} />
                </button>
                <button className="inline-flex cursor-pointer items-center gap-[3px] rounded-[5px] bg-[var(--kb-hover)] px-2 py-[3px] text-[11px] whitespace-nowrap text-[var(--on-surface-variant)] transition-[background,color] duration-[120ms] hover:bg-[var(--kb-active)] hover:text-[var(--on-surface)]">
                  DS 快速
                  <ChevronDown size={10} />
                </button>
              </div>
            }
            toolbarRight={
              <div className="flex items-center gap-0.5">
                <button
                  className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                  aria-label="附件"
                >
                  <Paperclip size={16} />
                </button>
                <button
                  className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--on-surface-variant)] transition-[background,color] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
                  aria-label="工具"
                >
                  <Scissors size={16} />
                </button>
                <button
                  className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full bg-[var(--kb-accent)] text-white transition-[transform,opacity] duration-100 hover:opacity-[0.85] active:scale-[0.92]"
                  aria-label="发送"
                >
                  <Send size={15} />
                </button>
              </div>
            }
          />
        </div>
      </div>
    </div>
  );
}
