import { motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  AlertTriangle,
  Blocks,
  Bot,
  FileStack,
  HardDrive,
  Home,
  Library,
  MessageSquare,
  NotebookPen,
  Plus,
  RefreshCw,
  Settings2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";

import HomePage from "./components/home/HomePage";
import KnowledgePage from "./components/knowledge/KnowledgePage";
import NotesPage from "./components/notes/NotesPage";
import SettingsPage from './components/settings/SettingsPage'
import ChatPage from './components/chat/ChatPage'
import { useChatStreamBuffer } from './components/chat/useChatStreamBuffer'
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
import { useRuntimeProvisionStore } from "./store/useRuntimeProvisionStore";

type SidebarItem = {
  id: SidebarItemId;
  label: string;
  icon: typeof Library;
};

const SIDEBAR_WIDTH = 52;
const SETTINGS_SIDEBAR_WIDTH = 276;
const SETTINGS_SIDEBAR_QUERY = "(min-width: 900px)";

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

type SettingsSidebarItem = {
  label: string;
  icon: typeof Settings2;
  href: string;
  section: SettingsSection;
};

type SettingsSection = "byok" | "sandbox";

const settingsSidebarItems: SettingsSidebarItem[] = [
  { label: "BYOK", icon: Bot, href: "#model-settings", section: "byok" },
  { label: "运行容器", icon: HardDrive, href: "#sandbox-container-settings", section: "sandbox" },
];

function useSettingsSidebarExpanded(): boolean {
  const [expanded, setExpanded] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(SETTINGS_SIDEBAR_QUERY).matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia(SETTINGS_SIDEBAR_QUERY);
    const handler = () => setExpanded(mq.matches);
    handler();
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return expanded;
}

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

function formatElapsedMs(ms?: number): string {
  if (!ms || ms < 0) return "刚刚"
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
}

function PythonRuntimeProvisionIndicator() {
  const progress = useRuntimeProvisionStore((s) => s.progress)
  const loadProgress = useRuntimeProvisionStore((s) => s.load)
  const subscribeProgress = useRuntimeProvisionStore((s) => s.subscribe)

  useEffect(() => {
    const dispose = subscribeProgress()
    void loadProgress()
    return () => dispose()
  }, [loadProgress, subscribeProgress])

  if (!progress) return null
  const isActive = !["idle", "complete"].includes(progress.phase)
  const isFailed = progress.phase === "failed"
  if (!isActive && !isFailed) return null
  return (
    <Tooltip.Root delayDuration={180}>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          className="grid size-10 place-items-center rounded-[10px] border-0 bg-transparent text-[var(--on-surface-variant)] transition-colors duration-140 hover:bg-[var(--hover-bg)] hover:text-[var(--on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ui-focus)]"
          aria-label={isFailed ? "运行容器准备失败" : "运行容器准备中"}
        >
          {isFailed ? (
            <AlertTriangle size={16} strokeWidth={1.9} />
          ) : (
            <RefreshCw size={16} strokeWidth={1.9} className="animate-spin" />
          )}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="z-[100] w-[min(360px,calc(100vw-5rem))] rounded-xl border border-[color-mix(in_srgb,var(--on-surface)_14%,var(--surface-container))] bg-[var(--surface-container)] p-3 text-[var(--on-surface)] shadow-[0_18px_48px_rgba(0,0,0,0.28)] animate-[tooltip-in_120ms_ease-out]"
          side="right"
          sideOffset={10}
          align="end"
        >
          <div className="flex items-start gap-3">
            <div className="grid size-7 shrink-0 place-items-center rounded-md border border-[color-mix(in_srgb,var(--on-surface)_12%,var(--surface-container))] bg-[var(--surface)]">
              {isFailed ? (
                <AlertTriangle size={15} strokeWidth={1.9} />
              ) : (
                <RefreshCw size={15} strokeWidth={1.9} className="animate-spin" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-[12px] font-semibold">{progress.label}</span>
                <span className="shrink-0 text-[11px] text-[var(--on-surface-variant)]">
                  {Math.round(progress.progress)}%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--on-surface)_13%,var(--surface-container))]">
                <div
                  className="h-full rounded-full bg-[var(--on-surface)] transition-[width] duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, progress.progress))}%` }}
                />
              </div>
              <div className="mt-2 flex items-start justify-between gap-3 text-[11px] text-[var(--on-surface-variant)]">
                <span className={`${isFailed ? "line-clamp-3 whitespace-normal break-words leading-4" : "truncate"} min-w-0`}>
                  {progress.detail ?? "准备运行时资源"}
                </span>
                <span className="shrink-0">{formatElapsedMs(progress.elapsedMs)}</span>
              </div>
            </div>
          </div>
          <Tooltip.Arrow className="fill-[var(--surface-container)]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export default function App() {
  useChatStreamBuffer()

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
  const previousSettingsTabIdRef = useRef<string>("tab-home");
  const isSettingsPage = activeSidebarItem === "settings";
  const settingsSidebarExpanded = useSettingsSidebarExpanded();
  const [settingsActiveSection, setSettingsActiveSection] = useState<SettingsSection>("byok");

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

  useEffect(() => {
    if (!isSettingsPage) return;

    const syncFromHash = () => {
      const next = settingsSidebarItems.find((item) => item.href === window.location.hash)?.section ?? "byok";
      setSettingsActiveSection(next);
    };

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, [isSettingsPage]);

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
              onClick={() => {
                if (item.id === "settings" && activeTabId && activeSidebarItem !== "settings") {
                  previousSettingsTabIdRef.current = activeTabId;
                }
                void handleSidebarClick(item.id);
              }}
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
    [activeSidebarItem, activeTabId, sidebarColors, handleSidebarClick],
  );

  const handleReturnFromSettings = useCallback(() => {
    const previousTabId = previousSettingsTabIdRef.current;
    const targetTab = tabs.find((tab) => tab.id === previousTabId && tab.sidebarId !== "settings");
    void activateTab(targetTab?.id ?? "tab-home");
  }, [activateTab, tabs]);

  const renderSettingsSidebar = useCallback(
    () => (
      <div className="flex h-full w-full flex-col overflow-hidden border-r border-[var(--kb-border)] bg-[var(--kb-card)]/45 px-0 py-3 text-[var(--on-surface)] backdrop-blur-xl">
        <button
          type="button"
          onClick={handleReturnFromSettings}
          className="mx-2 mb-3 inline-flex h-10 items-center gap-2 rounded-lg px-2 text-[13px] font-medium text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]"
        >
          <ArrowLeft size={18} strokeWidth={1.8} />
          返回应用
        </button>

        <div className="doiy-scrollbar-stable min-h-0 flex-1 overflow-y-auto px-1.5">
          <div className="space-y-1">
            {settingsSidebarItems.map((item) => {
              const Icon = item.icon;
              const isActive = settingsActiveSection === item.section;
              const className = `flex h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[14px] font-medium transition-colors ${
                isActive
                  ? "bg-[var(--kb-active)] text-[var(--on-surface)]"
                  : "text-[var(--on-surface)] hover:bg-[var(--kb-hover)]"
              }`;

              return (
                <a
                  key={item.label}
                  href={item.href}
                  className={className}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setSettingsActiveSection(item.section)}
                >
                  <Icon size={18} strokeWidth={1.7} />
                  <span className="truncate">{item.label}</span>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    ),
    [handleReturnFromSettings, settingsActiveSection],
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
            className={`flex shrink-0 flex-col overflow-hidden transition-[width] duration-200 ${
              isSettingsPage && settingsSidebarExpanded ? "" : "items-center px-1.5 py-2"
            }`}
            style={{ width: isSettingsPage && settingsSidebarExpanded ? SETTINGS_SIDEBAR_WIDTH : SIDEBAR_WIDTH }}
          >
            {isSettingsPage && settingsSidebarExpanded ? (
              renderSettingsSidebar()
            ) : (
              <nav
                className="flex-1 flex flex-col items-center gap-1 min-h-0 w-full"
                aria-label="Sidebar navigation"
              >
                <div className="flex flex-col items-center gap-0.5 w-full">
                  {primarySidebarItems.map(renderSidebarItem)}
                </div>
                <div className="flex flex-col items-center gap-0.5 w-full mt-auto pt-2">
                  {secondarySidebarItems.map(renderSidebarItem)}
                  <PythonRuntimeProvisionIndicator />
                </div>
              </nav>
            )}
          </aside>

          <section
            className={`min-w-0 flex flex-col ${
              isSettingsPage ? "overflow-x-hidden overflow-y-auto" : "overflow-hidden"
            }`}
          >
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
                <SettingsPage section={settingsActiveSection} />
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
