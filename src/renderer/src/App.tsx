import { motion } from "framer-motion";
import { Home, Library, MessageSquare, NotebookPen, Plus, Settings2, X } from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";

import HomePage from "./components/home/HomePage";
import KnowledgePage from "./components/knowledge/KnowledgePage";
import NotesPage from "./components/notes/NotesPage";
import SettingsPage from './components/settings/SettingsPage'
import ChatPage from './components/chat/ChatPage'
import { DocumentViewer, WebViewer } from "./components/document-viewer";
import ErrorBoundary from "./components/ui/ErrorBoundary";
import "./components/document-viewer/document-viewer.css";
import {
  useWindowStore,
  selectIsPinned,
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
  selectTabs,
} from "./store/useTabStore";
import type { SidebarItemId } from "./store/useTabStore";
import { useAgentStore } from "./store/useAgentStore";

// ── Types ─────────────────────────────────────────────────────────────────────

type SidebarItem = {
  id: SidebarItemId;
  label: string;
  icon: typeof Library;
};

// ── Constants ─────────────────────────────────────────────────────────────────

const SIDEBAR_WIDTH = 52;

const TRAFFIC_LIGHT_CLS =
  "w-3 h-3 border-0 rounded-full cursor-pointer transition-[filter,transform] duration-[160ms] group-hover/lights:brightness-[1.18] active:scale-95 no-drag";

const primarySidebarItems: SidebarItem[] = [
  { id: "knowledge", label: "知识库", icon: Library },
  { id: "notes", label: "笔记", icon: NotebookPen },
  { id: "chat", label: "对话", icon: MessageSquare },
];

const secondarySidebarItems: SidebarItem[] = [
  { id: "settings", label: "设置", icon: Settings2 },
];

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  // Window store — precise subscriptions via selectors
  const isPinned = useWindowStore(selectIsPinned);
  const isMac = useWindowStore(selectIsMac);
  const isElectronEnv = useWindowStore(selectIsElectronEnv);
  const isDark = useWindowStore(selectIsDark);
  const initWindow = useWindowStore((s) => s.init);
  const togglePin = useWindowStore((s) => s.togglePin);
  const controlWindow = useWindowStore((s) => s.controlWindow);
  const setIsDark = useWindowStore((s) => s.setIsDark);

  // Tab store — precise subscriptions via selectors
  const tabs = useTabStore(selectTabs);
  const activeTab = useTabStore(selectActiveTab);
  const activeSidebarItem = useTabStore(selectActiveSidebarItem);
  const activeViewerDocId = useTabStore(selectActiveViewerDocId);
  const activeViewerUrl = useTabStore(selectActiveViewerUrl);
  const activateTab = useTabStore((s) => s.activateTab);
  const addTab = useTabStore((s) => s.addTab);
  const closeTab = useTabStore((s) => s.closeTab);
  const handleSidebarClick = useTabStore((s) => s.handleSidebarClick);
  const handleTabContextMenu = useTabStore((s) => s.handleTabContextMenu);
  const subscribeAgentEvents = useAgentStore((s) => s.subscribeEvents);
  const syncAgentJobs = useAgentStore((s) => s.syncJobs);

  const activeTabId = activeTab?.id;
  const activeReloadToken = activeTab?.reloadToken ?? 0;
  const activePageKey = `${activeTabId ?? "tab-unknown"}:${activeReloadToken}`;

  useEffect(() => {
    const dispose = subscribeAgentEvents();
    void syncAgentJobs();
    return () => dispose();
  }, [subscribeAgentEvents, syncAgentJobs]);

  // ── Effects ──────────────────────────────────────────────────────────────────

  // Boot: fetch window state from main process
  useEffect(() => {
    void initWindow();
  }, [initWindow]);

  // Sync system dark-mode changes into the store
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [setIsDark]);

  // ── Derived UI values ─────────────────────────────────────────────────────────

  // sidebarColors is a pure UI concern derived from isDark — lives here, not in store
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

  // ── Render helpers ────────────────────────────────────────────────────────────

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

  // ── Non-Electron fallback ─────────────────────────────────────────────────────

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

  // ── Layout ────────────────────────────────────────────────────────────────────

  return (
    <Tooltip.Provider>
      <div className="w-full h-full flex flex-col">
        {/* ── Top Workspace Bar ── */}
        <header
          className={`h-11 min-h-11 flex items-center gap-2.5 pr-3 drag ${isMac ? "pl-22" : "pl-4"}`}
          role="banner"
          aria-label="Top Workspace Bar"
        >
          {/* Traffic lights (non-Mac only) */}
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

          {/* Tabs */}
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

            {/* New tab button */}
            <motion.button
              className="border-0 rounded-md h-9 px-2 bg-transparent text-(--on-surface-variant) cursor-pointer hover:bg-(--hover-bg) no-drag inline-flex items-center justify-center transition-colors duration-140"
              onClick={() => void addTab()}
              aria-label="New tab"
              whileTap={{ scale: 0.95 }}
            >
              <Plus size={18} strokeWidth={1.8} />
            </motion.button>
          </div>

          {/* Drag spacer */}
          <div className="flex-1 min-w-10 h-full" />


        </header>

        {/* ── Main Area ── */}
        <main className="flex-1 grid min-h-0 grid-cols-[auto_minmax(0,1fr)]">
          {/* Sidebar */}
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

          {/* Content area */}
          <section className="overflow-hidden min-w-0 flex flex-col">
            <ErrorBoundary key={activePageKey}>
              {activeTabId === "tab-home" ? (
                <HomePage />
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
