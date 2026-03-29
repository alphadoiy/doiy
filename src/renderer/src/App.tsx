import { useEffect, useMemo, useState } from 'react';

type Tab = {
  id: string;
  title: string;
  active?: boolean;
};

const initialTabs: Tab[] = [
  { id: 'tab-home', title: '首页' },
  { id: 'tab-doc', title: 'Iframe 通信方案', active: true }
];

export default function App() {
  const [isPinned, setIsPinned] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>(initialTabs);
  const [isElectronEnv, setIsElectronEnv] = useState(true);
  const activeTabId = useMemo(() => tabs.find((t) => t.active)?.id ?? tabs[0]?.id, [tabs]);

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
        <code>npm run dev</code>
      </div>
    );
  }

  return (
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

      <main className="workspace">
        <aside className="panel left">History / Knowledge</aside>
        <section className="panel center">Active Tab: {tabs.find((t) => t.active)?.title}</section>
        <aside className="panel right">Preview</aside>
      </main>
    </div>
  );
}
