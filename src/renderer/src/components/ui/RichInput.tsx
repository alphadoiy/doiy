import type { MouseEvent, ReactNode } from "react";
import { useEffect, useMemo, useRef } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { PlainTextPlugin } from "@lexical/react/LexicalPlainTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  KEY_ENTER_COMMAND,
  COMMAND_PRIORITY_HIGH,
} from "lexical";

// ── Internal Lexical plugins ─────────────────────────────────────────────────

function AutoFocusPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.focus();
  }, [editor]);
  return null;
}

function EnterKeyPlugin({ onSubmit }: { onSubmit: () => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event: KeyboardEvent | null) => {
        if (event && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          onSubmit();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );
  }, [editor, onSubmit]);
  return null;
}

/** Exposes a way for the parent to read and clear the editor text */
function SubmitBridgePlugin({
  onSubmitRef,
}: {
  onSubmitRef: React.MutableRefObject<(() => string) | null>;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onSubmitRef.current = () => {
      let text = "";
      editor.getEditorState().read(() => {
        text = $getRoot().getTextContent();
      });
      editor.update(() => {
        $getRoot().clear();
      });
      return text;
    };
    return () => {
      onSubmitRef.current = null;
    };
  }, [editor, onSubmitRef]);
  return null;
}

function TextChangePlugin({
  onTextChange,
}: {
  onTextChange?: (text: string) => void;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (!onTextChange) return;
    return editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        onTextChange($getRoot().getTextContent());
      });
    });
  }, [editor, onTextChange]);
  return null;
}

function ReplaceTextPlugin({
  request,
}: {
  request?: { id: number; text: string };
}) {
  const [editor] = useLexicalComposerContext();
  const lastAppliedIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!request) return;
    if (lastAppliedIdRef.current === request.id) return;
    lastAppliedIdRef.current = request.id;
    editor.update(() => {
      const root = $getRoot();
      root.clear();
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode(request.text));
      root.append(paragraph);
    });
    editor.focus();
  }, [editor, request]);

  return null;
}

// ── Stable module-level Lexical config ───────────────────────────────────────

function onError(error: Error) {
  console.error("Lexical error:", error);
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface RichInputProps {
  /** Placeholder text shown when editor is empty */
  placeholder?: string;
  /** Minimum height of the editable area in px (default: 40) */
  minHeight?: number;
  /** Maximum height before scroll in px (default: 200) */
  maxHeight?: number;
  /** Font size for the editable area (default: "14px") */
  fontSize?: string;
  /** Horizontal padding for the editable area (default: "16px") */
  paddingX?: string;
  /** Top padding for the editable area (default: "12px") */
  paddingTop?: string;
  /** Bottom padding for the editable area (default: "8px") */
  paddingBottom?: string;
  /** Whether to auto-focus on mount (default: false) */
  autoFocus?: boolean;
  /** Callback when Enter is pressed (Shift+Enter for newline) */
  onSubmit?: (text: string) => void;
  /** Callback when editor text changes */
  onTextChange?: (text: string) => void;
  /** One-shot replace editor content */
  replaceTextRequest?: { id: number; text: string };
  /** Content rendered in the toolbar below the editor (left side) */
  toolbarLeft?: ReactNode;
  /** Content rendered in the toolbar below the editor (right side) */
  toolbarRight?: ReactNode;
  /** Whether to show the toolbar row (auto-detected from toolbarLeft/Right) */
  showToolbar?: boolean;
  /** Additional className for the outer wrapper */
  className?: string;
  /** Additional className for the editor scroll area */
  editorClassName?: string;
}

// ── Unique namespace counter ─────────────────────────────────────────────────

let instanceCounter = 0;

// ── Component ────────────────────────────────────────────────────────────────

export default function RichInput({
  placeholder = "输入内容...",
  minHeight = 40,
  maxHeight = 200,
  fontSize = "14px",
  paddingX = "16px",
  paddingTop = "12px",
  paddingBottom = "8px",
  autoFocus = false,
  onSubmit,
  onTextChange,
  replaceTextRequest,
  toolbarLeft,
  toolbarRight,
  showToolbar,
  className = "",
  editorClassName = "",
}: RichInputProps) {
  const submitRef = useRef<(() => string) | null>(null);

  const hasToolbar =
    showToolbar ?? (toolbarLeft != null || toolbarRight != null);

  const handleSubmit = () => {
    if (!submitRef.current) return;
    const text = submitRef.current();
    onSubmit?.(text);
  };

  const handleToolbarRightClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const submitTrigger = target?.closest('[data-rich-input-submit="true"]');
    if (!submitTrigger) return;
    event.preventDefault();
    handleSubmit();
  };

  // Stable config — created once per component instance via useMemo
  const initialConfig = useMemo(
    () => ({
      namespace: `RichInput-${instanceCounter++}`,
      theme: { paragraph: "m-0" },
      onError,
    }),
    [],
  );

  return (
    <div className={`rich-input ${className}`}>
      <LexicalComposer initialConfig={initialConfig}>
        <div
          className={`rich-input-editor ${editorClassName}`}
          style={{ minHeight, maxHeight }}
        >
          <PlainTextPlugin
            contentEditable={
              <ContentEditable
                className="rich-input-content"
                style={{
                  fontSize,
                  paddingLeft: paddingX,
                  paddingRight: paddingX,
                  paddingTop,
                  paddingBottom,
                  minHeight,
                }}
              />
            }
            placeholder={
              <div
                className="rich-input-placeholder"
                style={{
                  fontSize,
                  top: paddingTop,
                  left: paddingX,
                }}
              >
                {placeholder}
              </div>
            }
            ErrorBoundary={({ children }) => <>{children}</>}
          />
          <HistoryPlugin />
          {autoFocus && <AutoFocusPlugin />}
          <EnterKeyPlugin onSubmit={handleSubmit} />
          <SubmitBridgePlugin onSubmitRef={submitRef} />
          <TextChangePlugin onTextChange={onTextChange} />
          <ReplaceTextPlugin request={replaceTextRequest} />
        </div>
      </LexicalComposer>

      {hasToolbar && (
        <div className="rich-input-toolbar">
          <div className="rich-input-toolbar-left">{toolbarLeft}</div>
          <div
            className="rich-input-toolbar-right"
            onClickCapture={handleToolbarRightClickCapture}
          >
            {toolbarRight}
          </div>
        </div>
      )}
    </div>
  );
}
