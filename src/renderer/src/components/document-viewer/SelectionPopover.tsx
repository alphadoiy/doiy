import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Lightbulb, Languages, FileText, Copy, Check } from "lucide-react";
import { useDocumentViewerStore, selectSelection } from "../../store";
import { getLogger } from "../../lib/logger";

const logger = getLogger("document.selection-popover");

interface MenuItem {
  id: string;
  label: string;
  icon: typeof Lightbulb;
  action: (text: string) => void;
}

export default function SelectionPopover() {
  const selection = useDocumentViewerStore(selectSelection);
  const setSelection = useDocumentViewerStore((s) => s.setSelection);
  const clearSelection = useDocumentViewerStore((s) => s.clearSelection);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  // Menu items with placeholder actions
  const menuItems: MenuItem[] = [
    {
      id: "explain",
      label: "解释",
      icon: Lightbulb,
      action: (text) => {
        logger.info({ preview: text.slice(0, 100), length: text.length }, "Explain requested");
        // TODO: Connect to AI service
        clearSelection();
      },
    },
    {
      id: "translate",
      label: "翻译",
      icon: Languages,
      action: (text) => {
        logger.info({ preview: text.slice(0, 100), length: text.length }, "Translate requested");
        // TODO: Connect to AI service
        clearSelection();
      },
    },
    {
      id: "summarize",
      label: "总结",
      icon: FileText,
      action: (text) => {
        logger.info({ preview: text.slice(0, 100), length: text.length }, "Summarize requested");
        // TODO: Connect to AI service
        clearSelection();
      },
    },
    {
      id: "copy",
      label: "复制",
      icon: copied ? Check : Copy,
      action: async (text) => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => {
            setCopied(false);
            clearSelection();
          }, 1000);
        } catch (err) {
          logger.error({ err: err instanceof Error ? err.message : String(err) }, "Copy failed");
        }
      },
    },
  ];

  // Listen for selection changes
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        return;
      }
    };

    const handleMouseUp = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        clearSelection();
        return;
      }

      const text = sel.toString().trim();
      if (!text) {
        clearSelection();
        return;
      }

      // Get selection bounding rect
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();

      // Check if selection is within a viewer container
      const viewerContainer = document.querySelector(".pdf-viewer-scroll, .md-viewer-scroll");
      if (!viewerContainer?.contains(range.commonAncestorContainer)) {
        return;
      }

      setSelection({
        text,
        rect: rect,
      });
    };

    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [setSelection, clearSelection]);

  // Calculate popover position
  useEffect(() => {
    if (!selection) return;

    const { rect } = selection;
    const popoverWidth = 200;
    const popoverHeight = 44;
    const padding = 8;

    // Position above the selection, centered
    let left = rect.left + rect.width / 2 - popoverWidth / 2;
    let top = rect.top - popoverHeight - padding;

    // Keep within viewport
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    if (left < padding) left = padding;
    if (left + popoverWidth > viewportWidth - padding) {
      left = viewportWidth - popoverWidth - padding;
    }

    // If not enough space above, position below
    if (top < padding) {
      top = rect.bottom + padding;
    }

    // If still out of bounds, clamp
    if (top + popoverHeight > viewportHeight - padding) {
      top = viewportHeight - popoverHeight - padding;
    }

    setPosition({ top, left });
  }, [selection]);

  // Close on click outside
  const handleClickOutside = useCallback(
    (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        clearSelection();
      }
    },
    [clearSelection]
  );

  useEffect(() => {
    if (selection) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [selection, handleClickOutside]);

  // Close on escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearSelection();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [clearSelection]);

  if (!selection) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        ref={popoverRef}
        className="fixed z-[9999] flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-(--kb-menu-bg) backdrop-blur-xl border border-(--kb-menu-border) shadow-lg"
        style={{
          top: position.top,
          left: position.left,
        }}
        initial={{ opacity: 0, y: 4, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 4, scale: 0.96 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      >
        {menuItems.map((item) => {
          const Icon = item.icon;
          return (
            <motion.button
              key={item.id}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-sm text-(--on-surface) hover:bg-(--hover-bg) transition-colors"
              onClick={() => item.action(selection.text)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <Icon size={14} strokeWidth={1.8} />
              <span>{item.label}</span>
            </motion.button>
          );
        })}
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}
