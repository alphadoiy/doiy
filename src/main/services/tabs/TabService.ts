import type { Tab, TabCreateInput, TabCreateResult, TabResult } from '@/shared/ipc'

const TAB_HOME_ID = 'tab-home'
const TAB_HOME_TITLE = '首页'

const tabs = new Map<string, Tab>([
  [TAB_HOME_ID, { id: TAB_HOME_ID, title: TAB_HOME_TITLE, active: true }]
])

function getFallbackTitle(tabId: string): string {
  return tabId === TAB_HOME_ID ? TAB_HOME_TITLE : '新建标签'
}

function setActive(tabId: string): void {
  for (const [id, tab] of tabs) {
    tabs.set(id, { ...tab, active: id === tabId })
  }
}

export function createTab(input?: TabCreateInput): TabCreateResult {
  const tabId = `tab-${Date.now()}`
  const title = input?.title?.trim() || '新建标签'

  const tab: Tab = {
    id: tabId,
    title,
    active: true,
    sidebarId: input?.sidebarId,
    viewerDocId: input?.viewerDocId,
    viewerUrl: input?.viewerUrl,
    markdownDoc: input?.markdownDoc,
    artifact: input?.artifact,
  }

  tabs.set(tabId, tab)
  setActive(tabId)
  return { tab }
}

export function activateTab(tabId: string): TabResult {
  if (!tabs.has(tabId)) {
    tabs.set(tabId, {
      id: tabId,
      title: getFallbackTitle(tabId),
      active: false
    })
  }
  setActive(tabId)
  return { tabId }
}

export function closeTab(tabId: string): TabResult {
  if (tabId === TAB_HOME_ID) return { tabId }

  const wasActive = tabs.get(tabId)?.active === true
  tabs.delete(tabId)

  if (wasActive) {
    const ids = Array.from(tabs.keys())
    const fallbackId = ids[ids.length - 1] ?? TAB_HOME_ID
    if (!tabs.has(fallbackId)) {
      tabs.set(TAB_HOME_ID, { id: TAB_HOME_ID, title: TAB_HOME_TITLE, active: true })
    }
    setActive(fallbackId)
  }

  return { tabId }
}
