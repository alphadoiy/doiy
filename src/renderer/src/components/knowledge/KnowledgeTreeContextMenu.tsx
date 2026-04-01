import { useEffect, useRef } from "react";
import { Plus, Edit2, Trash2 } from "lucide-react";

interface KnowledgeTreeContextMenuProps {
  x: number;
  y: number;
  context:
    | { type: "folder"; folderId: string; folderName: string }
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

  return (
    <div
      ref={menuRef}
      className="kb-context-menu"
      style={{
        left: x,
        top: y,
      }}
    >
      {context.type === "folder" ? (
        <>
          <button
            className="kb-context-menu-item"
            onClick={() =>
              handleAction(() => onCreateSubFolder?.(context.folderId))
            }
          >
            <Plus size={14} />
            <span>新建子文件夹</span>
          </button>
          <button
            className="kb-context-menu-item"
            onClick={() =>
              handleAction(() =>
                onRename?.(context.folderId, context.folderName)
              )
            }
          >
            <Edit2 size={14} />
            <span>重命名</span>
          </button>
          <div className="kb-context-menu-divider" />
          <button
            className="kb-context-menu-item danger"
            onClick={() =>
              handleAction(() =>
                onDelete?.(context.folderId, context.folderName)
              )
            }
          >
            <Trash2 size={14} />
            <span>删除</span>
          </button>
        </>
      ) : (
        <button
          className="kb-context-menu-item"
          onClick={() => handleAction(() => onCreateRootFolder?.())}
        >
          <Plus size={14} />
          <span>新建文件夹</span>
        </button>
      )}
    </div>
  );
}
