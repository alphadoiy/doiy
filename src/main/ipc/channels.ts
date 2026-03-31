export const IPC_CHANNELS = {
  windowGetState: 'window:get-state',
  windowPinToggle: 'window:pin-toggle',
  windowControl: 'window:control',
  tabsNew: 'tabs:new',
  tabsActivate: 'tabs:activate',
  tabsClose: 'tabs:close',
  tabsContextMenu: 'tabs:context-menu'
} as const

export type WindowControlAction = 'minimize' | 'maximize_or_restore' | 'close'

export type TabContextMenuAction = 'reload' | 'close' | 'close-others' | 'close-right' | null
