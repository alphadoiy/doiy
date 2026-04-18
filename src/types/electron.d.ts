import type { WorkbenchApi } from '@/shared/ipc'
import type { DetailedHTMLProps, HTMLAttributes } from 'react'

declare global {
  interface Window {
    workbench?: WorkbenchApi
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string
        allowpopups?: string | boolean
        partition?: string
        webpreferences?: string
      }
    }
  }
}

export {}
