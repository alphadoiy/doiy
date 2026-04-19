import { create } from "zustand";
import type { SidebarItemId, Tab } from "@/shared/ipc";
import { getLogger } from "../lib/logger";

const logger = getLogger("tabs.store");

// ── Types ────────────────────────────────────────────────────────────────────

export type { SidebarItemId, Tab } from "@/shared/ipc";

interface TabState {
  tabs: Tab[];
}

interface TabActions {
  activateTab: (id: string) => Promise<void>;
  addTab: () => Promise<void>;
  closeTab: (id: string) => Promise<void>;
  /** Click a sidebar item: reuse existing tab of this type, or create one */
  handleSidebarClick: (sidebarId: SidebarItemId) => Promise<void>;
  handleTabContextMenu: (tabId: string) => Promise<void>;
  /** Open a document in a new viewer tab */
  openDocumentInTab: (documentId: string, documentName: string) => Promise<void>;
  /** Open a web link in a new in-app tab */
  openWebLinkInTab: (url: string, title: string) => Promise<void>;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const SIDEBAR_LABELS: Record<SidebarItemId, string> = {
  knowledge: "知识库",
  notes: "笔记",
  chat: "对话",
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

export const selectActiveViewerUrl = (s: TabState): string | undefined =>
  selectActiveTab(s)?.viewerUrl;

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
      logger.error({ tabId: id, error: result.error }, "activateTab failed");
      return;
    }
    set((state) => ({
      tabs: state.tabs.map((t) => ({ ...t, active: t.id === id })),
    }));
  },

  addTab: async () => {
    if (!window.workbench) return;

    const { tabs } = get();
    const title = `新建标签 ${tabs.length - 1}`;
    const result = await window.workbench.newTab({ title });
    if (!result.ok) {
      logger.error({ title, error: result.error }, "addTab failed");
      return;
    }

    const { tab } = result.data;
    set((state) => ({
      tabs: [
        ...state.tabs.map((t) => ({ ...t, active: false })),
        { ...tab, active: true },
      ],
    }));
  },

  closeTab: async (id) => {
    if (!window.workbench) return;

    const result = await window.workbench.closeTab(id);
    if (!result.ok) {
      logger.error({ tabId: id, error: result.error }, "closeTab failed");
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

  handleSidebarClick: async (sidebarId) => {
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

    if (!window.workbench) {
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
      return;
    }

    const label = SIDEBAR_LABELS[sidebarId] ?? sidebarId;
    const result = await window.workbench.newTab({ title: label, sidebarId });
    if (!result.ok) {
      logger.error({ sidebarId, error: result.error }, "newTab(sidebar) failed");
      return;
    }

    set({
      tabs: [...tabs.map((t) => ({ ...t, active: false })), { ...result.data.tab, active: true }],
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
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === tabId ? { ...t, reloadToken: (t.reloadToken ?? 0) + 1 } : t
        ),
      }));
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

  openDocumentInTab: async (documentId: string, documentName: string) => {
    const { tabs } = get();

    // Check if this document is already open in a tab
    const existingTab = tabs.find((t) => t.viewerDocId === documentId);
    if (existingTab) {
      set({
        tabs: tabs.map((t) => ({ ...t, active: t.id === existingTab.id })),
      });
      return;
    }

    if (!window.workbench) {
      const newTab: Tab = {
        id: `tab-viewer-${documentId}-${Date.now()}`,
        title: documentName,
        active: true,
        viewerDocId: documentId,
      };

      set({
        tabs: [...tabs.map((t) => ({ ...t, active: false })), newTab],
      });
      return;
    }

    const result = await window.workbench.newTab({
      title: documentName,
      viewerDocId: documentId,
    });
    if (!result.ok) {
      logger.error({ documentId, error: result.error }, "newTab(viewer) failed");
      return;
    }

    set({
      tabs: [...tabs.map((t) => ({ ...t, active: false })), { ...result.data.tab, active: true }],
    });
  },

  openWebLinkInTab: async (url: string, title: string) => {
    const { tabs } = get();

    const existingTab = tabs.find((t) => t.viewerUrl === url);
    if (existingTab) {
      set({
        tabs: tabs.map((t) => ({ ...t, active: t.id === existingTab.id })),
      });
      return;
    }

    if (!window.workbench) {
      const newTab: Tab = {
        id: `tab-web-${Date.now()}`,
        title,
        active: true,
        viewerUrl: url,
      };

      set({
        tabs: [...tabs.map((t) => ({ ...t, active: false })), newTab],
      });
      return;
    }

    const result = await window.workbench.newTab({
      title,
      viewerUrl: url,
    });
    if (!result.ok) {
      logger.error({ url, error: result.error }, "newTab(web) failed");
      return;
    }

    set({
      tabs: [...tabs.map((t) => ({ ...t, active: false })), { ...result.data.tab, active: true }],
    });
  },
}));
