import { create } from "zustand";

// ── Types ────────────────────────────────────────────────────────────────────

export type SidebarItemId = "knowledge" | "notes" | "settings";

export type Tab = {
  id: string;
  title: string;
  active?: boolean;
  /** Which sidebar item this tab belongs to (undefined = home/generic) */
  sidebarId?: SidebarItemId;
  /** Document ID for viewer tabs */
  viewerDocId?: string;
};

interface TabState {
  tabs: Tab[];
}

interface TabActions {
  activateTab: (id: string) => Promise<void>;
  addTab: () => Promise<void>;
  closeTab: (id: string) => Promise<void>;
  /** Click a sidebar item: reuse existing tab of this type, or create one */
  handleSidebarClick: (sidebarId: SidebarItemId) => void;
  handleTabContextMenu: (tabId: string) => Promise<void>;
  /** Open a document in a new viewer tab */
  openDocumentInTab: (documentId: string, documentName: string) => void;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const SIDEBAR_LABELS: Record<SidebarItemId, string> = {
  knowledge: "知识库",
  notes: "笔记",
  settings: "设置",
};

const initialTabs: Tab[] = [{ id: "tab-home", title: "首页", active: true }];

// ── Selectors ─────────────────────────────────────────────────────────────────

export const selectActiveTab = (s: TabState): Tab =>
  s.tabs.find((t) => t.active) ?? s.tabs[0];

export const selectActiveTabId = (s: TabState): string | undefined =>
  selectActiveTab(s)?.id;

export const selectActiveSidebarItem = (s: TabState): SidebarItemId | null =>
  selectActiveTab(s)?.sidebarId ?? null;

export const selectActiveViewerDocId = (s: TabState): string | undefined =>
  selectActiveTab(s)?.viewerDocId;

export const selectTabs = (s: TabState): Tab[] => s.tabs;

// ── Store ─────────────────────────────────────────────────────────────────────

export const useTabStore = create<TabState & TabActions>((set, get) => ({
  // ── initial state ──
  tabs: initialTabs,

  // ── actions ──

  activateTab: async (id) => {
    const { tabs } = get();
    if (id === selectActiveTabId({ tabs })) return;
    if (!window.workbench) return;

    const result = await window.workbench.activateTab(id);
    if (!result.ok) {
      console.error("[useTabStore] activateTab failed:", result.error);
      return;
    }
    set((state) => ({
      tabs: state.tabs.map((t) => ({ ...t, active: t.id === id })),
    }));
  },

  addTab: async () => {
    if (!window.workbench) return;

    const result = await window.workbench.newTab();
    if (!result.ok) {
      console.error("[useTabStore] newTab failed:", result.error);
      return;
    }
    const { tabId } = result.data;
    const { tabs } = get();
    const title = `新建标签 ${tabs.length - 1}`;

    set((state) => ({
      tabs: [
        ...state.tabs.map((t) => ({ ...t, active: false })),
        { id: tabId, title, active: true },
      ],
    }));
  },

  closeTab: async (id) => {
    if (!window.workbench) return;

    const result = await window.workbench.closeTab(id);
    if (!result.ok) {
      console.error("[useTabStore] closeTab failed:", result.error);
      return;
    }
    set((state) => {
      const activeTabId = selectActiveTabId(state);
      const next = state.tabs.filter((t) => t.id !== id);
      if (!next.length) return {};
      // If the closed tab was not active, just remove it
      if (id !== activeTabId) return { tabs: next };
      // Otherwise activate the last remaining tab
      return {
        tabs: next.map((t, idx) => ({ ...t, active: idx === next.length - 1 })),
      };
    });
  },

  handleSidebarClick: (sidebarId) => {
    const { tabs } = get();
    const activeTab = selectActiveTab({ tabs });

    // Already on this sidebar item — do nothing
    if (activeTab?.sidebarId === sidebarId) return;

    // Reuse existing tab for this sidebar item
    const existing = tabs.find((t) => t.sidebarId === sidebarId);
    if (existing) {
      set({
        tabs: tabs.map((t) => ({ ...t, active: t.id === existing.id })),
      });
      return;
    }

    // Create a new dedicated tab
    const label = SIDEBAR_LABELS[sidebarId] ?? sidebarId;
    const newTab: Tab = {
      id: `tab-${sidebarId}-${Date.now()}`,
      title: label,
      active: true,
      sidebarId,
    };
    set({
      tabs: [...tabs.map((t) => ({ ...t, active: false })), newTab],
    });
  },

  handleTabContextMenu: async (tabId) => {
    if (!window.workbench?.showTabContextMenu) return;

    const { tabs, closeTab, activateTab } = get();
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
      const toClose = tabs
        .filter((_, i) => i > idx)
        .filter((t) => t.id !== "tab-home");
      for (const t of toClose) void closeTab(t.id);
    }
  },

  openDocumentInTab: (documentId: string, documentName: string) => {
    const { tabs } = get();

    // Check if this document is already open in a tab
    const existingTab = tabs.find((t) => t.viewerDocId === documentId);
    if (existingTab) {
      set({
        tabs: tabs.map((t) => ({ ...t, active: t.id === existingTab.id })),
      });
      return;
    }

    // Create a new viewer tab
    const newTab: Tab = {
      id: `tab-viewer-${documentId}-${Date.now()}`,
      title: documentName,
      active: true,
      viewerDocId: documentId,
    };

    set({
      tabs: [...tabs.map((t) => ({ ...t, active: false })), newTab],
    });
  },
}));
