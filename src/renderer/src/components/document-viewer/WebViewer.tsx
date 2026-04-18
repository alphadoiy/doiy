import { useMemo } from 'react'

interface WebViewerProps {
  url: string
}

export default function WebViewer({ url }: WebViewerProps) {
  const key = useMemo(() => `${url}`, [url])

  return (
    <div className="min-h-0 flex-1 bg-white">
      <webview
        key={key}
        src={url}
        className="h-full w-full"
        allowpopups
        webpreferences="contextIsolation=yes,sandbox=yes,nodeIntegration=no,javascript=yes"
      />
    </div>
  )
}
