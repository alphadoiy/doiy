import { useEffect, useRef } from "react";
import { Plus, Edit2, Trash2 } from "lucide-react";

interface KnowledgeTreeContextMenuProps {
  x: number;
  y: number;
  context:
    | { type: "folder"; folderId: string; folderName: string; isProtected?: boolean }
    | { type: "blank" };
  onClose: () => void;
  onCreateSubFolder?: (parentId: string) => void;
  onCreateRootFolder?: () => void;
  onRename?: (folderId: string, currentName: string) => void;
  onDelete?: (folderId: string, folderName: string) => void;
}

export default function KnowledgeTreeContextMenu({
  x,
  y,
  context,
  onClose,
  onCreateSubFolder,
  onCreateRootFolder,
  onRename,
  onDelete,
}: KnowledgeTreeContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const handleAction = (action: () => void) => {
    action();
    onClose();
  };

  const isProtected = context.type === "folder" && context.isProtected;

  return (
    <div
      ref={menuRef}
      className="fixed z-[1000] min-w-[180px] rounded-lg border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] [animation:menu-in_120ms_ease-out] backdrop-blur-[20px] backdrop-saturate-[1.6]"
      style={{
        left: x,
        top: y,
      }}
    >
      {context.type === "folder" ? (
        <>
          {!isProtected && (
            <button
              className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
              onClick={() =>
                handleAction(() => onCreateSubFolder?.(context.folderId))
              }
            >
              <Plus size={14} />
              <span>新建子文件夹</span>
            </button>
          )}
          {!isProtected && (
            <button
              className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
              onClick={() =>
                handleAction(() =>
                  onRename?.(context.folderId, context.folderName)
                )
              }
            >
              <Edit2 size={14} />
              <span>重命名</span>
            </button>
          )}
          {!isProtected && <div className="mx-1.5 my-[3px] h-px bg-[var(--kb-border)]" />}
          {!isProtected && (
            <button
              className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[#ef4444] transition-[background,color] duration-75 hover:bg-[rgba(239,68,68,0.1)]"
              onClick={() =>
                handleAction(() =>
                  onDelete?.(context.folderId, context.folderName)
                )
              }
            >
              <Trash2 size={14} />
              <span>删除</span>
            </button>
          )}
        </>
      ) : (
        <button
          className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] border-0 bg-transparent px-2.5 py-[7px] text-left text-[13px] text-[var(--on-surface)] transition-[background,color] duration-75 hover:bg-[var(--kb-hover)]"
          onClick={() => handleAction(() => onCreateRootFolder?.())}
        >
          <Plus size={14} />
          <span>新建文件夹</span>
        </button>
      )}
    </div>
  );
}
