import {
  MessageSquare,
  Paperclip,
  Scissors,
  Send,
  ChevronDown,
} from "lucide-react";
import "./knowledge.css";
import RichInput from "../ui/RichInput";
import KnowledgeGrid from "./KnowledgeGrid";
import KnowledgeToolbar from "./KnowledgeToolbar";
import KnowledgeTree from "./KnowledgeTree";
import { useKnowledgeStore } from "../../store";

export default function KnowledgePage() {
  const submitQuery = useKnowledgeStore((s) => s.submitQuery);

  return (
    <div className="flex h-full min-h-0">
      {/* Left: Tree sidebar */}
      <KnowledgeTree />

      {/* Right: Toolbar + Grid + Chat */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        <KnowledgeToolbar />

        <KnowledgeGrid />

        {/* Chat bar */}
        <div className="kb-chat-bar">
          <RichInput
            placeholder="基于当前文件夹提问"
            minHeight={32}
            maxHeight={120}
            fontSize="13px"
            paddingX="14px"
            paddingTop="8px"
            paddingBottom="6px"
            onSubmit={submitQuery}
            className="kb-chat-inner"
            toolbarLeft={
              <div className="kb-chat-mode">
                <button className="kb-chat-mode-btn">
                  <MessageSquare size={12} />
                  对话模式
                  <ChevronDown size={10} />
                </button>
                <button className="kb-chat-mode-btn">
                  DS 快速
                  <ChevronDown size={10} />
                </button>
              </div>
            }
            toolbarRight={
              <div className="kb-chat-actions">
                <button className="kb-chat-btn" aria-label="附件">
                  <Paperclip size={16} />
                </button>
                <button className="kb-chat-btn" aria-label="工具">
                  <Scissors size={16} />
                </button>
                <button className="kb-chat-send" aria-label="发送">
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
