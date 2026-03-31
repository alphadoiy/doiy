import {
  MessageSquare,
  Paperclip,
  Scissors,
  Send,
  ChevronDown,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import "./knowledge.css";
import KnowledgeGrid from "./KnowledgeGrid";
import KnowledgeToolbar, { type ViewMode } from "./KnowledgeToolbar";
import KnowledgeTree from "./KnowledgeTree";
import {
  buildNodeMap,
  findPathToNode,
  knowledgeTree,
  type KnowledgeNode,
} from "./knowledgeData";

interface HistoryEntry {
  nodeId: string;
}

export default function KnowledgePage() {
  // Node lookup map (stable reference)
  const nodeMap = useMemo(() => buildNodeMap(knowledgeTree), []);

  // Navigation state
  const [currentNodeId, setCurrentNodeId] = useState<string>("folder-ai");
  const [history, setHistory] = useState<HistoryEntry[]>([
    { nodeId: "folder-ai" },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [chatInput, setChatInput] = useState("");
  const chatInputRef = useRef<HTMLInputElement>(null);

  // Current node and its children
  const currentNode = nodeMap.get(currentNodeId);
  const currentItems: KnowledgeNode[] = currentNode?.children ?? [];

  // Build breadcrumb from path
  const breadcrumb = useMemo(() => {
    const result = findPathToNode(knowledgeTree, currentNodeId);
    if (!result) return [{ id: currentNodeId, label: "知识库" }];
    const crumbs = [
      { id: "__section__", label: result.sectionLabel },
      ...result.path.map((n) => ({ id: n.id, label: n.name })),
    ];
    return crumbs;
  }, [currentNodeId]);

  // Navigation
  const navigateTo = useCallback(
    (nodeId: string, pushHistory = true) => {
      setCurrentNodeId(nodeId);
      setSearchQuery("");
      if (pushHistory) {
        setHistoryIndex((prevIndex) => {
          setHistory((prevHistory) => {
            const newHistory = prevHistory.slice(0, prevIndex + 1);
            newHistory.push({ nodeId });
            return newHistory;
          });
          return prevIndex + 1;
        });
      }
    },
    [],
  );

  const goBack = useCallback(() => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setCurrentNodeId(history[newIndex].nodeId);
      setSearchQuery("");
    }
  }, [history, historyIndex]);

  const goForward = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setCurrentNodeId(history[newIndex].nodeId);
      setSearchQuery("");
    }
  }, [history, historyIndex]);

  const handleBreadcrumbClick = useCallback(
    (nodeId: string) => {
      if (nodeId === "__section__") return;
      navigateTo(nodeId);
    },
    [navigateTo],
  );

  const handleNavigateInto = useCallback(
    (node: KnowledgeNode) => {
      if (node.type === "folder") {
        navigateTo(node.id);
      }
    },
    [navigateTo],
  );

  const handleTreeNavigate = useCallback(
    (nodeId: string) => {
      navigateTo(nodeId);
    },
    [navigateTo],
  );

  const handleCreateFolder = useCallback(() => {
    // TODO: implement real folder creation
    console.log("Create folder in:", currentNodeId);
  }, [currentNodeId]);

  const handleUpload = useCallback(() => {
    // TODO: implement real file upload
    console.log("Upload file to:", currentNodeId);
  }, [currentNodeId]);

  const handleChatSubmit = useCallback(() => {
    if (!chatInput.trim()) return;
    console.log("Chat query:", chatInput, "in folder:", currentNodeId);
    setChatInput("");
  }, [chatInput, currentNodeId]);

  return (
    <div className="flex h-full min-h-0">
      {/* Left: Tree sidebar */}
      <KnowledgeTree
        sections={knowledgeTree}
        activeNodeId={currentNodeId}
        onNavigate={handleTreeNavigate}
        onCreateFolder={handleCreateFolder}
      />

      {/* Right: Toolbar + Grid + Chat */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <KnowledgeToolbar
          breadcrumb={breadcrumb}
          canGoBack={historyIndex > 0}
          canGoForward={historyIndex < history.length - 1}
          viewMode={viewMode}
          searchQuery={searchQuery}
          onGoBack={goBack}
          onGoForward={goForward}
          onBreadcrumbClick={handleBreadcrumbClick}
          onViewModeChange={setViewMode}
          onSearchChange={setSearchQuery}
          onUpload={handleUpload}
        />

        <KnowledgeGrid
          items={currentItems}
          searchQuery={searchQuery}
          onNavigateInto={handleNavigateInto}
          onCreateFolder={handleCreateFolder}
          onUpload={handleUpload}
        />

        {/* Chat bar */}
        <div className="kb-chat-bar">
          <div className="kb-chat-inner">
            <input
              ref={chatInputRef}
              type="text"
              className="kb-chat-input"
              placeholder="基于当前文件夹提问"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleChatSubmit();
                }
              }}
            />
            <div className="kb-chat-actions">
              <button className="kb-chat-btn" aria-label="附件">
                <Paperclip size={16} />
              </button>
              <button className="kb-chat-btn" aria-label="工具">
                <Scissors size={16} />
              </button>
              <button
                className="kb-chat-send"
                onClick={handleChatSubmit}
                aria-label="发送"
              >
                <Send size={15} />
              </button>
            </div>
          </div>
          <div className="kb-chat-mode">
            <button className="kb-chat-mode-btn">
              <MessageSquare size={13} />
              对话模式
              <ChevronDown size={12} />
            </button>
            <button className="kb-chat-mode-btn">
              DS 快速
              <ChevronDown size={12} />
            </button>
            <span className="kb-chat-hint">内容由AI生成仅供参考</span>
          </div>
        </div>
      </div>
    </div>
  );
}
