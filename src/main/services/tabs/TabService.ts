const tabs = new Set<string>(['tab-home'])

export function createTab() {
  const tabId = `tab-${Date.now()}`
  tabs.add(tabId)
  return { tabId }
}

export function activateTab(tabId: string): void {
  tabs.add(tabId)
}

export function closeTab(tabId: string): void {
  if (tabId === 'tab-home') return
  tabs.delete(tabId)
}
