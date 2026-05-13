import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { Button, IconButton } from ".";

export default {
  title: "UI/Button",
};

export const Variants = () => (
  <div className="flex flex-wrap items-center gap-3">
    <Button variant="primary">主要操作</Button>
    <Button variant="secondary">次要操作</Button>
    <Button variant="ghost">幽灵按钮</Button>
    <Button variant="danger">危险操作</Button>
    <Button variant="primary" icon={<Plus size={14} />} trailingIcon={<ArrowRight size={14} />}>
      带图标
    </Button>
    <Button variant="secondary" loading>
      处理中
    </Button>
  </div>
);

export const IconButtons = () => (
  <div className="flex items-center gap-3">
    <IconButton aria-label="新增" icon={<Plus size={16} />} />
    <IconButton aria-label="新增" variant="secondary" icon={<Plus size={16} />} />
    <IconButton aria-label="删除" variant="danger" icon={<Trash2 size={16} />} />
  </div>
);
