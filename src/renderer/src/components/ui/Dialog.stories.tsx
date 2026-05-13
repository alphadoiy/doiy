import { useState } from "react";
import { Button, Dialog, Input } from ".";

export default {
  title: "UI/Dialog",
};

export const Basic = () => {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Button variant="primary" onClick={() => setOpen(true)}>
        打开弹窗
      </Button>
      <Dialog
        open={open}
        title="新建文件夹"
        description="输入一个清晰的名称，便于后续检索和整理。"
        confirmText="创建"
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      >
        <Input autoFocus placeholder="文件夹名称" />
      </Dialog>
    </div>
  );
};

export const Danger = () => {
  const [open, setOpen] = useState(true);

  return (
    <Dialog
      open={open}
      title="删除确认"
      description="删除后，关联的索引和缩略图也会被清理。"
      confirmText="删除"
      confirmVariant="danger"
      onConfirm={() => setOpen(false)}
      onCancel={() => setOpen(false)}
    />
  );
};
