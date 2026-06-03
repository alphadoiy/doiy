import { motion } from "framer-motion";
import { Activity, Blocks, FileStack, Home, Library, MessageSquare, NotebookPen, Plus, Settings2, X } from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";

import HomePage from "./components/home/HomePage";
import KnowledgePage from "./components/knowledge/KnowledgePage";
import NotesPage from "./components/notes/NotesPage";
import SettingsPage from './components/settings/SettingsPage'
import ChatPage from './components/chat/ChatPage'
import ArtifactsPage from './components/artifacts/ArtifactsPage'
import SkillsPage from './components/skills/SkillsPage'
import MarkdownPreviewPage from './components/wiki/MarkdownPreviewPage'
import { ArtifactViewer, DocumentViewer, WebViewer } from "./components/document-viewer";
import ErrorBoundary from "./components/ui/ErrorBoundary";
import "./components/document-viewer/document-viewer.css";
import {
  useWindowStore,
  selectIsMac,
  selectIsElectronEnv,
  selectIsDark,
} from "./store/useWindowStore";
import {
  useTabStore,
  selectActiveTab,
  selectActiveSidebarItem,
  selectActiveViewerDocId,
  selectActiveViewerUrl,
  selectActiveMarkdownDoc,
  selectActiveArtifact,
  selectTabs,
} from "./store/useTabStore";
import type { SidebarItemId } from "./store/useTabStore";
import {
  selectPrimaryActiveAgentRuntimeIndicator,
  useAgentStore,
} from "./store/useAgentStore";

type SidebarItem = {
  id: SidebarItemId;
  label: string;
  icon: typeof Library;
};

const SIDEBAR_WIDTH = 52;

const TRAFFIC_LIGHT_CLS =
  "w-3 h-3 border-0 rounded-full cursor-pointer transition-[filter,transform] duration-[160ms] group-hover/lights:brightness-[1.18] active:scale-95 no-drag";

const primarySidebarItems: SidebarItem[] = [
  { id: "knowledge", label: "知识库", icon: Library },
  { id: "notes", label: "笔记", icon: NotebookPen },
  { id: "chat", label: "对话", icon: MessageSquare },
  { id: "artifacts", label: "产物", icon: FileStack },
  { id: "skills", label: "Skills", icon: Blocks },
];

const secondarySidebarItems: SidebarItem[] = [
  { id: "settings", label: "设置", icon: Settings2 },
];

function formatRuntimeStatus(status: string): string {
  switch (status) {
    case "starting":
      return "启动中";
    case "running":
      return "运行中";
    case "waiting_for_approval":
      return "待审批";
    case "waiting_for_clarification":
      return "待澄清";
    case "cancelling":
      return "取消中";
    case "cancelled":
      return "已取消";
    case "succeeded":
      return "已完成";
    case "failed":
      return "失败";
    case "interrupted":
      return "已中断";
    default:
      return "空闲";
  }
}

function AgentRuntimeIndicator() {
  const runtime = useAgentStore(selectPrimaryActiveAgentRuntimeIndicator);
  if (!runtime) return null;

  const statusText = formatRuntimeStatus(runtime.status);
  const detail = runtime.errorMessage
    ? runtime.errorMessage
    : runtime.currentInstructionType
      ? runtime.currentInstructionType
      : runtime.phase;

  return (
    <Tooltip.Root delayDuration={300}>
      <Tooltip.Trigger asChild>
        <div className="no-drag flex max-w-[260px] items-center gap-2 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-card)] px-2.5 py-1.5 text-[11px] text-[var(--on-surface-variant)] shadow-sm">
          <Activity size={14} className="shrink-0 text-[var(--on-surface)]" strokeWidth={1.8} />
          <span className="shrink-0 font-medium text-[var(--on-surface)]">{statusText}</span>
          <span className="min-w-0 truncate">{detail}</span>
          {runtime.activeToolCount > 0 ? (
            <span className="shrink-0 rounded border border-[var(--kb-border)] px-1.5 py-0.5 text-[10px] text-[var(--on-surface-variant)]">
              工具 {runtime.activeToolCount}
            </span>
          ) : null}
        </div>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="z-[100] max-w-xs rounded-lg bg-[rgba(30,30,30,0.92)] px-2.5 py-1.5 text-[11px] text-white shadow-lg dark:bg-[rgba(240,240,240,0.95)] dark:text-[#1a1a1a]"
          side="bottom"
          sideOffset={8}
        >
          {runtime.errorMessage ?? `${runtime.operationId} · step ${runtime.stepCount}`}
          <Tooltip.Arrow className="fill-[rgba(30,30,30,0.92)] dark:fill-[rgba(240,240,240,0.95)]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export default function App() {
  const isMac = useWindowStore(selectIsMac);
  const isElectronEnv = useWindowStore(selectIsElectronEnv);
  const isDark = useWindowStore(selectIsDark);
  const initWindow = useWindowStore((s) => s.init);
  const controlWindow = useWindowStore((s) => s.controlWindow);
  const setIsDark = useWindowStore((s) => s.setIsDark);

  const tabs = useTabStore(selectTabs);
  const activeTab = useTabStore(selectActiveTab);
  const activeSidebarItem = useTabStore(selectActiveSidebarItem);
  const activeViewerDocId = useTabStore(selectActiveViewerDocId);
  const activeViewerUrl = useTabStore(selectActiveViewerUrl);
  const activeMarkdownDoc = useTabStore(selectActiveMarkdownDoc);
  const activeArtifact = useTabStore(selectActiveArtifact);
  const activateTab = useTabStore((s) => s.activateTab);
  const addTab = useTabStore((s) => s.addTab);
  const closeTab = useTabStore((s) => s.closeTab);
  const handleSidebarClick = useTabStore((s) => s.handleSidebarClick);
  const handleTabContextMenu = useTabStore((s) => s.handleTabContextMenu);
  const subscribeAgentEvents = useAgentStore((s) => s.subscribeEvents);
  const syncAgentJobs = useAgentStore((s) => s.syncJobs);
  const syncAgentRuntimeStatus = useAgentStore((s) => s.syncRuntimeStatus);

  const activeTabId = activeTab?.id;
  const activeReloadToken = activeTab?.reloadToken ?? 0;
  const activePageKey = `${activeTabId ?? "tab-unknown"}:${activeReloadToken}`;

  useEffect(() => {
    const dispose = subscribeAgentEvents();
    void syncAgentJobs();
    void syncAgentRuntimeStatus();
    return () => dispose();
  }, [subscribeAgentEvents, syncAgentJobs, syncAgentRuntimeStatus]);

  useEffect(() => {
    void initWindow();
  }, [initWindow]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [setIsDark]);

  const sidebarColors = useMemo(
    () => ({
      hoverBg: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.05)",
      activeBg: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.07)",
      activeHoverBg: isDark
        ? "rgba(255, 255, 255, 0.18)"
        : "rgba(0, 0, 0, 0.08)",
      activeColor: isDark ? "#e8e4e0" : "#1a1a1a",
      inactiveColor: isDark ? "#a8a29e" : "#6b6560",
      transparent: "rgba(0, 0, 0, 0)",
    }),
    [isDark],
  );

  const renderSidebarItem = useCallback(
    (item: SidebarItem) => {
      const Icon = item.icon;
      const isActive = activeSidebarItem === item.id;

      return (
        <Tooltip.Root key={item.id} delayDuration={300}>
          <Tooltip.Trigger asChild>
            <motion.button
              type="button"
              className="w-10 h-10 border-0 rounded-[10px] p-0 bg-transparent inline-flex items-center justify-center cursor-pointer overflow-hidden focus-visible:outline-none"
              aria-current={isActive ? "page" : undefined}
              aria-label={item.label}
              onClick={() => handleSidebarClick(item.id)}
              whileHover={{
                backgroundColor: isActive
                  ? sidebarColors.activeHoverBg
                  : sidebarColors.hoverBg,
                color: sidebarColors.activeColor,
              }}
              whileTap={{ scale: 0.92 }}
              animate={{
                backgroundColor: isActive
                  ? sidebarColors.activeBg
                  : sidebarColors.transparent,
                color: isActive
                  ? sidebarColors.activeColor
                  : sidebarColors.inactiveColor,
              }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
            >
              <Icon size={22} strokeWidth={1.6} />
            </motion.button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              className="bg-[rgba(30,30,30,0.9)] backdrop-blur-sm text-white text-xs leading-none px-2.5 py-1.5 rounded-md shadow-[0_4px_12px_rgba(0,0,0,0.15)] animate-[tooltip-in_120ms_ease-out] select-none dark:bg-[rgba(240,240,240,0.92)] dark:text-[#1a1a1a]"
              side="right"
              sideOffset={8}
            >
              {item.label}
              <Tooltip.Arrow className="fill-[rgba(30,30,30,0.9)] dark:fill-[rgba(240,240,240,0.92)]" />
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      );
    },
    [activeSidebarItem, sidebarColors, handleSidebarClick],
  );

  if (!isElectronEnv) {
    return (
      <div className="w-full h-full grid place-content-center gap-2 text-center">
        <h1>Personal AI Workbench</h1>
        <p>This page should run inside Electron. Start with:</p>
        <code className="justify-self-center bg-black/6 rounded-lg px-2.5 py-1.5">
          pnpm run dev
        </code>
      </div>
    );
  }

  return (
    <Tooltip.Provider>
      <div className="w-full h-full flex flex-col">
        <header
          className={`h-11 min-h-11 flex items-center gap-2.5 pr-3 drag ${isMac ? "pl-22" : "pl-4"}`}
          role="banner"
          aria-label="Top Workspace Bar"
        >
          {!isMac && (
            <div
              className="mr-1 flex items-center gap-2 no-drag group/lights"
              aria-label="Window controls"
            >
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-(--error)`}
                onClick={() => void controlWindow("close")}
                aria-label="Close window"
              />
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-(--yellow)`}
                onClick={() => void controlWindow("minimize")}
                aria-label="Minimize window"
              />
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-(--green)`}
                onClick={() => void controlWindow("maximize_or_restore")}
                aria-label="Maximize or restore window"
              />
            </div>
          )}

          <div className="flex items-center h-full gap-1 no-drag">
            {tabs.map((tab) => (
              <motion.div
                key={tab.id}
                className={`tab h-9 px-3 min-w-25 max-w-50 rounded-md flex items-center gap-2 cursor-pointer select-none relative group transition-colors duration-140 ${
                  tab.active
                    ? "tab-active text-(--on-surface) font-medium"
                    : "tab-inactive text-(--on-surface-variant) hover:bg-(--hover-bg)"
                }`}
                onClick={() => void activateTab(tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void handleTabContextMenu(tab.id);
                }}
                role="button"
                tabIndex={0}
                whileTap={{ scale: 0.98 }}
              >
                {tab.active && (
                  <motion.div
                    layoutId="activeTabBg"
                    className="absolute inset-0 bg-(--hover-bg-strong) rounded-md z-0"
                    initial={false}
                    transition={{ type: "spring", stiffness: 500, damping: 35 }}
                  />
                )}
                {tab.id === "tab-home" && (
                  <Home
                    size={15}
                    strokeWidth={1.8}
                    className="shrink-0 opacity-75 relative z-10"
                  />
                )}
                <span className="whitespace-nowrap overflow-hidden text-ellipsis text-[13px] leading-none relative z-10 flex-1">
                  {tab.title}
                </span>
                {tab.id !== "tab-home" && (
                  <motion.button
                    className="border-0 w-5 h-5 rounded p-0 bg-transparent text-(--on-surface-variant) cursor-pointer inline-flex items-center justify-center opacity-0 transition-[opacity,background] duration-120 group-hover:opacity-100 hover:bg-(--hover-bg-strong) no-drag shrink-0 relative z-10"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void closeTab(tab.id);
                    }}
                    whileHover={{ scale: 1.15 }}
                    whileTap={{ scale: 0.85 }}
                  >
                    <X size={14} strokeWidth={2.5} />
                  </motion.button>
                )}
              </motion.div>
            ))}

            <motion.button
              className="border-0 rounded-md h-9 px-2 bg-transparent text-(--on-surface-variant) cursor-pointer hover:bg-(--hover-bg) no-drag inline-flex items-center justify-center transition-colors duration-140"
              onClick={() => void addTab()}
              aria-label="New tab"
              whileTap={{ scale: 0.95 }}
            >
              <Plus size={18} strokeWidth={1.8} />
            </motion.button>
          </div>

          <div className="flex-1 min-w-10 h-full" />

          <AgentRuntimeIndicator />

        </header>

        <main className="flex-1 grid min-h-0 grid-cols-[auto_minmax(0,1fr)]">
          <aside
            className="flex flex-col overflow-hidden shrink-0 py-2 px-1.5 items-center"
            style={{ width: SIDEBAR_WIDTH }}
          >
            <nav
              className="flex-1 flex flex-col items-center gap-1 min-h-0 w-full"
              aria-label="Sidebar navigation"
            >
              <div className="flex flex-col items-center gap-0.5 w-full">
                {primarySidebarItems.map(renderSidebarItem)}
              </div>
              <div className="flex flex-col items-center gap-0.5 w-full mt-auto pt-2">
                {secondarySidebarItems.map(renderSidebarItem)}
              </div>
            </nav>
          </aside>

          <section className="overflow-hidden min-w-0 flex flex-col">
            <ErrorBoundary key={activePageKey}>
              {activeTabId === "tab-home" ? (
                <HomePage />
              ) : activeMarkdownDoc?.provider === 'wiki' ? (
                <MarkdownPreviewPage
                  slug={activeMarkdownDoc.slug}
                  fallbackTitle={activeMarkdownDoc.title}
                />
              ) : activeArtifact ? (
                <ArtifactViewer artifact={activeArtifact} />
              ) : activeViewerDocId ? (
                <DocumentViewer documentId={activeViewerDocId} />
              ) : activeViewerUrl ? (
                <WebViewer url={activeViewerUrl} />
              ) : activeSidebarItem === "knowledge" ? (
                <KnowledgePage />
              ) : activeSidebarItem === "notes" ? (
                <NotesPage />
              ) : activeSidebarItem === 'chat' ? (
                <ChatPage />
              ) : activeSidebarItem === 'artifacts' ? (
                <ArtifactsPage />
              ) : activeSidebarItem === 'skills' ? (
                <SkillsPage />
              ) : activeSidebarItem === 'settings' ? (
                <SettingsPage />
              ) : (
                <div className="p-4">
                  <div className="text-[13px] font-semibold text-(--on-surface) mb-3">
                    {activeTab?.title}
                  </div>
                  <div className="text-(--on-surface-variant)">
                    Active Tab: {activeTab?.title}
                  </div>
                </div>
              )}
            </ErrorBoundary>
          </section>
        </main>
      </div>
    </Tooltip.Provider>
  );
}
