interface WebViewerProps {
  url: string;
}

export default function WebViewer({ url }: WebViewerProps) {
  return (
    <div className="min-h-0 flex-1 bg-white">
      <iframe
        src={url}
        title={url}
        className="h-full w-full border-0"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
