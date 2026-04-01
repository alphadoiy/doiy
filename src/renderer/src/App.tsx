import { motion } from "framer-motion";
import { Home, Library, NotebookPen, Plus, Settings2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import HomePage from "./components/home/HomePage";
import KnowledgePage from "./components/knowledge/KnowledgePage";

type Tab = {
  id: string;
  title: string;
  active?: boolean;
  /** Which sidebar item this tab belongs to (undefined = home/generic) */
  sidebarId?: SidebarItemId;
};

type SidebarItemId = "knowledge" | "notes" | "settings";

type SidebarItem = {
  id: SidebarItemId;
  label: string;
  icon: typeof Library;
};

type WindowControlAction = "minimize" | "maximize_or_restore" | "close";

const initialTabs: Tab[] = [
  { id: "tab-home", title: "首页", active: true },
  { id: "tab-doc", title: "Iframe 通信方案" },
];

const primarySidebarItems: SidebarItem[] = [
  { id: "knowledge", label: "知识库", icon: Library },
  { id: "notes", label: "笔记", icon: NotebookPen },
];

const secondarySidebarItems: SidebarItem[] = [
  { id: "settings", label: "设置", icon: Settings2 },
];

// Pre-computed flat list used for label lookup
const allSidebarItems = [...primarySidebarItems, ...secondarySidebarItems];

const SIDEBAR_WIDTH = 52;

// Shared base className for the three traffic-light buttons
const TRAFFIC_LIGHT_CLS =
  "w-3 h-3 border-0 rounded-full cursor-pointer transition-[filter,transform] duration-[160ms] group-hover/lights:brightness-[1.18] active:scale-95 no-drag";

export default function App() {
  const [isPinned, setIsPinned] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>(initialTabs);
  const [isElectronEnv, setIsElectronEnv] = useState(true);
  const [isDark, setIsDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  // Single memo that gives both the active tab object and its id
  const activeTab = useMemo(
    () => tabs.find((t) => t.active) ?? tabs[0],
    [tabs],
  );
  const activeTabId = activeTab?.id;

  // Derive sidebar selection from the active tab
  const activeSidebarItem = activeTab?.sidebarId ?? null;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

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

  /** Click a sidebar item: find an existing tab of this type, or create one */
  const handleSidebarClick = useCallback(
    (sidebarId: SidebarItemId) => {
      // If the active tab already matches, do nothing
      if (activeTab?.sidebarId === sidebarId) return;

      // Try to find an existing tab with this sidebarId
      const existing = tabs.find((t) => t.sidebarId === sidebarId);
      if (existing) {
        setTabs((prev) =>
          prev.map((t) => ({ ...t, active: t.id === existing.id })),
        );
        return;
      }

      // Create a new tab for this sidebar item
      const label =
        allSidebarItems.find((s) => s.id === sidebarId)?.label ?? sidebarId;
      const newTab: Tab = {
        id: `tab-${sidebarId}-${Date.now()}`,
        title: label,
        active: true,
        sidebarId,
      };
      setTabs((prev) => [
        ...prev.map((t) => ({ ...t, active: false })),
        newTab,
      ]);
    },
    [activeTab, tabs],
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
              className="bg-[rgba(30,30,30,0.9)] backdrop-blur-sm text-white text-xs leading-none px-[10px] py-1.5 rounded-md shadow-[0_4px_12px_rgba(0,0,0,0.15)] [animation:tooltip-in_120ms_ease-out] select-none dark:bg-[rgba(240,240,240,0.92)] dark:text-[#1a1a1a]"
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

  useEffect(() => {
    if (!window.workbench) {
      setIsElectronEnv(false);
      return;
    }

    window.workbench.getWindowState().then((result) => {
      if (!result.ok) {
        console.error("getWindowState failed:", result.error);
        return;
      }
      setIsPinned(result.data.isPinned);
      setIsMac(result.data.isMac);
    });
  }, []);

  const activateTab = async (id: string) => {
    // Skip IPC call if the tab is already active
    if (id === activeTabId) return;
    if (!window.workbench) return;
    const result = await window.workbench.activateTab(id);
    if (!result.ok) {
      console.error("activateTab failed:", result.error);
      return;
    }
    setTabs((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
  };

  const addTab = async () => {
    if (!window.workbench) return;
    const result = await window.workbench.newTab();
    if (!result.ok) {
      console.error("newTab failed:", result.error);
      return;
    }
    const { tabId } = result.data;
    const title = `新建标签 ${tabs.length - 1}`;
    setTabs((prev) => [
      ...prev.map((t) => ({ ...t, active: false })),
      { id: tabId, title, active: true },
    ]);
  };


  const closeTab = async (id: string) => {
    if (!window.workbench) return;
    const result = await window.workbench.closeTab(id);
    if (!result.ok) {
      console.error("closeTab failed:", result.error);
      return;
    }
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (!next.length) return prev;
      if (id !== activeTabId) return next;
      return next.map((t, idx) => ({ ...t, active: idx === next.length - 1 }));
    });
  };

  const togglePin = async () => {
    if (!window.workbench) return;
    const result = await window.workbench.togglePin();
    if (!result.ok) {
      console.error("togglePin failed:", result.error);
      return;
    }
    setIsPinned(result.data.isPinned);
  };

  const controlWindow = async (action: WindowControlAction) => {
    if (!window.workbench) return;
    const result = await window.workbench.controlWindow(action);
    if (!result.ok) {
      console.error("controlWindow failed:", result.error);
    }
  };

  const handleTabContextMenu = async (tabId: string) => {
    if (!window.workbench?.showTabContextMenu) return;
    const isHome = tabId === "tab-home";
    const result = await window.workbench.showTabContextMenu(tabId, isHome);
    if (!result.ok || !result.data.action) return;

    const action = result.data.action;
    if (action === "reload") {
      window.location.reload();
    } else if (action === "close") {
      void closeTab(tabId);
    } else if (action === "close-others") {
      const toClose = tabs.filter((t) => t.id !== tabId && t.id !== "tab-home");
      for (const t of toClose) void closeTab(t.id);
      void activateTab(tabId);
    } else if (action === "close-right") {
      const idx = tabs.findIndex((t) => t.id === tabId);
      const toClose = tabs.filter((t, i) => i > idx && t.id !== "tab-home");
      for (const t of toClose) void closeTab(t.id);
    }
  };

  if (!isElectronEnv) {
    return (
      <div className="w-full h-full grid place-content-center gap-2 text-center">
        <h1>Personal AI Workbench</h1>
        <p>This page should run inside Electron. Start with:</p>
        <code className="justify-self-center bg-black/[0.06] rounded-lg px-[10px] py-1.5">
          pnpm run dev
        </code>
      </div>
    );
  }

  return (
    <Tooltip.Provider>
      <div className="w-full h-full flex flex-col">
        {/* pr-3 is shared; only left padding differs between Mac and non-Mac */}
        <header
          className={`h-11 min-h-11 flex items-center gap-[10px] pr-3 drag ${isMac ? "pl-[88px]" : "pl-4"}`}
          role="banner"
          aria-label="Top Workspace Bar"
        >
          {!isMac && (
            <div
              className="mr-1 flex items-center gap-2 no-drag group/lights"
              aria-label="Window controls"
            >
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-[var(--error)]`}
                onClick={() => void controlWindow("close")}
                aria-label="Close window"
              />
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-[var(--yellow)]`}
                onClick={() => void controlWindow("minimize")}
                aria-label="Minimize window"
              />
              <button
                className={`${TRAFFIC_LIGHT_CLS} bg-[var(--green)]`}
                onClick={() => void controlWindow("maximize_or_restore")}
                aria-label="Maximize or restore window"
              />
            </div>
          )}

          <div className="flex items-center h-full gap-1 no-drag">
            {tabs.map((tab) => (
              <motion.div
                key={tab.id}
                className={`tab h-9 px-3 min-w-[100px] max-w-[200px] rounded-md flex items-center gap-2 cursor-pointer select-none relative group transition-colors duration-[140ms] ${
                  tab.active
                    ? "tab-active text-[var(--on-surface)] font-medium"
                    : "tab-inactive text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)]"
                }`}
                onClick={() => activateTab(tab.id)}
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
                    className="absolute inset-0 bg-[var(--hover-bg-strong)] rounded-md z-0"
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
                    className="border-0 w-5 h-5 rounded p-0 bg-transparent text-[var(--on-surface-variant)] cursor-pointer inline-flex items-center justify-center opacity-0 transition-[opacity,background] duration-[120ms] group-hover:opacity-100 hover:bg-[var(--hover-bg-strong)] no-drag shrink-0 relative z-10"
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
              className="border-0 rounded-md h-9 px-2 bg-transparent text-[var(--on-surface-variant)] cursor-pointer hover:bg-[var(--hover-bg)] no-drag inline-flex items-center justify-center transition-colors duration-[140ms]"
              onClick={addTab}
              aria-label="New tab"
              whileTap={{ scale: 0.95 }}
            >
              <Plus size={18} strokeWidth={1.8} />
            </motion.button>
          </div>

          <div className="flex-1 min-w-[40px] h-full" />

          <div className="flex items-center gap-1.5 no-drag">
            <button
              className={`border-0 rounded-md h-9 px-[10px] cursor-pointer text-[13px] ${
                isPinned
                  ? "bg-[var(--hover-bg-strong)] text-[var(--on-surface)]"
                  : "bg-transparent text-[var(--on-surface-variant)] hover:bg-[var(--hover-bg)]"
              }`}
              onClick={togglePin}
            >
              {isPinned ? "Pinned" : "Pin"}
            </button>
            <button
              className="border-0 rounded-md h-9 px-[10px] bg-transparent text-[var(--on-surface-variant)] cursor-pointer text-[13px] hover:bg-[var(--hover-bg)]"
              aria-label="More options"
            >
              ⋯
            </button>
          </div>
        </header>

        <main
          className="flex-1 grid min-h-0 grid-cols-[auto_minmax(0,1fr)]"
        >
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

          <section className="overflow-hidden min-w-0">
            {activeTabId === "tab-home" ? (
              <HomePage />
            ) : activeSidebarItem === "knowledge" ? (
              <KnowledgePage />
            ) : (
              <div className="p-4">
                <div className="text-[13px] font-semibold text-[var(--on-surface)] mb-3">
                  {activeTab?.title}
                </div>
                <div className="text-[var(--on-surface-variant)]">
                  Active Tab: {activeTab?.title}
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </Tooltip.Provider>
  );
}
