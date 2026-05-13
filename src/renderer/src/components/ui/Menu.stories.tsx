import { Edit2, FolderPlus, Trash2 } from "lucide-react";
import { Menu, MenuItem, MenuSeparator, Surface } from ".";

export default {
  title: "UI/Menu",
};

export const ContextMenu = () => (
  <Surface className="relative h-64 w-[420px] p-6">
    <div className="text-sm text-[var(--ui-muted)]">菜单固定展示在预览区域内，模拟右键菜单样式。</div>
    <div className="absolute left-12 top-20">
      <Menu className="relative">
        <MenuItem icon={<FolderPlus size={14} />}>新建子文件夹</MenuItem>
        <MenuItem icon={<Edit2 size={14} />}>重命名</MenuItem>
        <MenuSeparator />
        <MenuItem tone="danger" icon={<Trash2 size={14} />}>删除</MenuItem>
      </Menu>
    </div>
  </Surface>
);
