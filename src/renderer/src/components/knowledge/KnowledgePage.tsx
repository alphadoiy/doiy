import {
  MessageSquare,
  Paperclip,
  Scissors,
  Send,
  ChevronDown,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import "./knowledge.css";
import RichInput from "../ui/RichInput";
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

  // Refs mirroring state for stable-callback access
  const historyRef = useRef(history);
  historyRef.current = history;
  const indexRef = useRef(historyIndex);
  indexRef.current = historyIndex;

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");

  // Current node and its children
  const currentNode = nodeMap.get(currentNodeId);
  const currentItems: KnowledgeNode[] = currentNode?.children ?? [];

  // Build breadcrumb from path
  const breadcrumb = useMemo(() => {
    const result = findPathToNode(knowledgeTree, currentNodeId);
    if (!result) return [{ id: currentNodeId, label: "知识库" }];
    return [
      { id: "__section__", label: result.sectionLabel },
      ...result.path.map((n) => ({ id: n.id, label: n.name })),
    ];
  }, [currentNodeId]);

  // Navigation
  const navigateTo = useCallback(
    (nodeId: string, pushHistory = true) => {
      setCurrentNodeId(nodeId);
      setSearchQuery("");
      if (pushHistory) {
        const idx = indexRef.current;
        const newHistory = historyRef.current.slice(0, idx + 1);
        newHistory.push({ nodeId });
        setHistory(newHistory);
        setHistoryIndex(idx + 1);
      }
    },
    [],
  );

  const goBack = useCallback(() => {
    const idx = indexRef.current;
    if (idx <= 0) return;
    const newIndex = idx - 1;
    setHistoryIndex(newIndex);
    setCurrentNodeId(historyRef.current[newIndex].nodeId);
    setSearchQuery("");
  }, []);

  const goForward = useCallback(() => {
    const idx = indexRef.current;
    const hist = historyRef.current;
    if (idx >= hist.length - 1) return;
    const newIndex = idx + 1;
    setHistoryIndex(newIndex);
    setCurrentNodeId(hist[newIndex].nodeId);
    setSearchQuery("");
  }, []);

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

  const handleChatSubmit = useCallback((text: string) => {
    if (!text.trim()) return;
    console.log("Chat query:", text, "in folder:", currentNodeId);
  }, [currentNodeId]);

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
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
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
          <RichInput
            placeholder="基于当前文件夹提问"
            minHeight={32}
            maxHeight={120}
            fontSize="13px"
            paddingX="14px"
            paddingTop="8px"
            paddingBottom="6px"
            onSubmit={handleChatSubmit}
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
                <button
                  className="kb-chat-send"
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
