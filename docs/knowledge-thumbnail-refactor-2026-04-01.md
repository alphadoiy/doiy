# 知识库缩略图与交互重构记录（2026-04-01）

## 背景

在知识库侧边栏与缩略图功能连续迭代后，出现了以下维护性与稳定性问题：

1. 组件内重复的弹窗 JSX 较多，修改成本高。
2. 上传后缩略图状态刷新曾依赖 `setTimeout` 兜底，不够稳定。
3. 本地 `file://` 路径在不同环境下可能导致缩略图加载不稳定。
4. IPC 文档未完整覆盖 Thumbnail 相关协议。

## 本次重构内容

### 1) 抽取通用弹窗组件

- 新增 `src/renderer/src/components/knowledge/KnowledgeModal.tsx`
- `KnowledgeTree.tsx` 与 `KnowledgeGrid.tsx` 统一复用弹窗组件
- 收敛“新建 / 重命名 / 删除确认”弹窗结构，减少重复代码

### 2) 缩略图状态刷新改为事件驱动

- 新增 IPC 事件通道：`thumbnail:status-changed`
- 主进程在缩略图生成 `ready/failed` 后主动推送事件
- 渲染层通过 `onThumbnailStatusChanged` 订阅并刷新当前目录文档列表
- 移除上传后的 `setTimeout` 轮询逻辑

### 3) 缩略图加载链路增强

- `thumbnail:get-path` 返回值增加 `dataUrl`（base64）
- 卡片优先使用 `dataUrl` 渲染，路径方式仅作回退
- 规避 `file://` 路径兼容性问题，提升显示稳定性

### 4) 类型与协议对齐

- `preload/index.ts` 中的 `Document` 补齐 `thumbnailPath / thumbnailStatus`
- 更新 `docs/references/ipc-contract.md`，补充 Thumbnail 协议与事件推送说明

## 结果

- 交互行为更稳定：删除/新建/缩略图刷新均为可预测行为
- 代码可维护性提升：弹窗逻辑集中、事件模型清晰
- 文档一致性提升：实现与 IPC 协议保持同步
