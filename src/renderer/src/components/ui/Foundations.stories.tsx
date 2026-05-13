import { FileText, Search } from "lucide-react";
import { Badge, Button, EmptyState, Input, Surface } from ".";

export default {
  title: "UI/Foundations",
};

export const Tokens = () => (
  <div className="grid max-w-[760px] gap-4">
    <Surface className="p-4">
      <div className="mb-3 text-sm font-semibold">状态标签</div>
      <div className="flex flex-wrap gap-2">
        <Badge>默认</Badge>
        <Badge tone="accent">索引中</Badge>
        <Badge tone="success">已完成</Badge>
        <Badge tone="warning">等待中</Badge>
        <Badge tone="danger">失败</Badge>
      </div>
    </Surface>
    <Surface className="p-4">
      <div className="mb-3 text-sm font-semibold">输入</div>
      <div className="flex max-w-sm items-center gap-2">
        <Input placeholder="搜索文档" />
        <Button icon={<Search size={14} />}>搜索</Button>
      </div>
    </Surface>
  </div>
);

export const Empty = () => (
  <Surface className="h-72 w-[420px]">
    <EmptyState
      icon={<FileText size={48} />}
      title="此文件夹为空"
      description="拖拽 PDF 或 Markdown 文件到此处上传"
      action={<Button variant="primary">上传文件</Button>}
    />
  </Surface>
);
