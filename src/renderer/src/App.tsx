import { motion } from 'framer-motion';
import { Library, NotebookPen, Settings2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import HomePage from './components/home/HomePage';

type Tab = {
  id: string;
  title: string;
  active?: boolean;
};

type SidebarItemId = 'knowledge' | 'notes' | 'settings';

type SidebarItem = {
  id: SidebarItemId;
  label: string;
  icon: typeof Library;
};

type WindowControlAction = 'minimize' | 'maximize_or_restore' | 'close';

const initialTabs: Tab[] = [
  { id: 'tab-home', title: '首页', active: true },
  { id: 'tab-doc', title: 'Iframe 通信方案' }
];

const primarySidebarItems: SidebarItem[] = [
  { id: 'knowledge', label: '知识库', icon: Library },
  { id: 'notes', label: '笔记', icon: NotebookPen }
];

const secondarySidebarItems: SidebarItem[] = [{ id: 'settings', label: '设置', icon: Settings2 }];

const SIDEBAR_WIDTH = 52;

export default function App() {
  const [isPinned, setIsPinned] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>(initialTabs);
  const [isElectronEnv, setIsElectronEnv] = useState(true);
  const [activeSidebarItem, setActiveSidebarItem] = useState<SidebarItemId>('knowledge');
  const activeTabId = useMemo(() => tabs.find((t) => t.active)?.id ?? tabs[0]?.id, [tabs]);

  const activeSidebarLabel = useMemo(() => {
    const item = [...primarySidebarItems, ...secondarySidebarItems].find((entry) => entry.id === activeSidebarItem);
    return item?.label ?? '知识库';
  }, [activeSidebarItem]);

  const renderSidebarItem = (item: SidebarItem) => {
    const Icon = item.icon;
    const isActive = activeSidebarItem === item.id;

    return (
      <Tooltip.Root key={item.id} delayDuration={300}>
        <Tooltip.Trigger asChild>
          <motion.button
            type="button"
            className={`sidebar-item ${isActive ? 'active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            aria-label={item.label}
            onClick={() => setActiveSidebarItem(item.id)}
            whileHover={{
              backgroundColor: isActive ? 'rgba(0, 0, 0, 0.08)' : 'rgba(0, 0, 0, 0.05)',
              color: '#1a1a1a'
            }}
            whileTap={{ scale: 0.92 }}
            animate={{
              backgroundColor: isActive ? 'rgba(0, 0, 0, 0.07)' : 'rgba(0, 0, 0, 0)',
              color: isActive ? '#1a1a1a' : '#6b6560'
            }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          >
            <Icon size={22} strokeWidth={1.6} />
          </motion.button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="tooltip-content" side="right" sideOffset={8}>
            {item.label}
            <Tooltip.Arrow className="tooltip-arrow" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    );
  };

  useEffect(() => {
    if (!window.workbench) {
      setIsElectronEnv(false);
      return;
    }

    window.workbench.getWindowState().then((result) => {
      if (!result.ok) {
        console.error('getWindowState failed:', result.error);
        return;
      }

      setIsPinned(result.data.isPinned);
      setIsMac(result.data.isMac);
    });
  }, []);

  const activateTab = async (id: string) => {
    if (!window.workbench) return;
    const result = await window.workbench.activateTab(id);
    if (!result.ok) {
      console.error('activateTab failed:', result.error);
      return;
    }
    setTabs((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
  };

  const addTab = async () => {
    if (!window.workbench) return;
    const result = await window.workbench.newTab();
    if (!result.ok) {
      console.error('newTab failed:', result.error);
      return;
    }

    const { tabId } = result.data;
    const title = `新建标签 ${tabs.length - 1}`;
    setTabs((prev) => [...prev.map((t) => ({ ...t, active: false })), { id: tabId, title, active: true }]);
  };

  const closeTab = async (id: string) => {
    if (!window.workbench) return;
    const result = await window.workbench.closeTab(id);
    if (!result.ok) {
      console.error('closeTab failed:', result.error);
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
      console.error('togglePin failed:', result.error);
      return;
    }
    setIsPinned(result.data.isPinned);
  };

  const controlWindow = async (action: WindowControlAction) => {
    if (!window.workbench) return;
    const result = await window.workbench.controlWindow(action);
    if (!result.ok) {
      console.error('controlWindow failed:', result.error);
    }
  };

  if (!isElectronEnv) {
    return (
      <div className="browser-hint">
        <h1>Personal AI Workbench</h1>
        <p>This page should run inside Electron. Start with:</p>
        <code>pnpm run dev</code>
      </div>
    );
  }

  return (
    <Tooltip.Provider>
      <div className="app-shell">
        <header className={`topbar no-drag ${isMac ? 'is-mac' : ''}`} role="banner" aria-label="Top Workspace Bar">
          {!isMac ? (
            <div className="traffic-lights-group no-drag" aria-label="Window controls">
              <button className="traffic-light red" onClick={() => void controlWindow('close')} aria-label="Close window" />
              <button className="traffic-light yellow" onClick={() => void controlWindow('minimize')} aria-label="Minimize window" />
              <button
                className="traffic-light green"
                onClick={() => void controlWindow('maximize_or_restore')}
                aria-label="Maximize or restore window"
              />
            </div>
          ) : null}

          <div className="tabs no-drag">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={`tab ${tab.active ? 'tab-active' : 'tab-inactive'}`}
                onClick={() => activateTab(tab.id)}
                role="button"
                tabIndex={0}
              >
                <span className="tab-title">{tab.title}</span>
                {tab.id !== 'tab-home' ? (
                  <button
                    className="tab-close no-drag"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void closeTab(tab.id);
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
            <button className="add-tab no-drag" onClick={addTab} aria-label="New tab">
              +
            </button>
          </div>

          <div className="topbar-drag-space drag" />

          <div className="top-actions no-drag">
            <button className={`pin-btn ${isPinned ? 'active' : ''}`} onClick={togglePin}>
              {isPinned ? 'Pinned' : 'Pin'}
            </button>
            <button className="more-btn" aria-label="More options">
              ⋯
            </button>
          </div>
        </header>

        <main className={`workspace ${activeTabId === 'tab-home' ? 'workspace-home' : ''}`}>
          <aside className="panel left" style={{ width: SIDEBAR_WIDTH }}>
            <nav className="sidebar-nav" aria-label="Sidebar navigation">
              <div className="sidebar-group">{primarySidebarItems.map(renderSidebarItem)}</div>
              <div className="sidebar-group sidebar-group-bottom">{secondarySidebarItems.map(renderSidebarItem)}</div>
            </nav>
          </aside>
          <section className={`panel center ${activeTabId === 'tab-home' ? 'center-home' : ''}`}>
            {activeTabId === 'tab-home' ? (
              <HomePage />
            ) : (
              <>
                <div className="content-header">{activeSidebarLabel}</div>
                <div className="content-body">Active Tab: {tabs.find((t) => t.active)?.title}</div>
              </>
            )}
          </section>
          {activeTabId !== 'tab-home' && (
            <aside className="panel right">Preview</aside>
          )}
        </main>
      </div>
    </Tooltip.Provider>
  );
}
