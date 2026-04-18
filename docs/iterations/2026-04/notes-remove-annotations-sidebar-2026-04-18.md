# Notes 批注边栏移除（2026-04-18）

## 背景

为简化 Notes 主编辑流程，移除页面级“批注边栏”展示与交互逻辑，避免额外布局复杂度与维护成本。

## 代码变更

1. 移除 `NotesPage` 对 `AnnotationsSidebar` 的装配。
2. 移除 `NotesPage` 中批注边栏开关状态、进入/退出动画、以及相关渲染分支。
3. 移除 `NotesEditor` 右上角批注边栏切换按钮及对应 props。
4. 删除组件文件：`src/renderer/src/components/notes/AnnotationsSidebar.tsx`。

## 文档同步

1. 更新 `docs/architecture/doiy-target-architecture.md` 中 Notes 页面装配描述。
2. 本文档记录本次移除的范围与影响。

## 影响范围

1. Notes 页面不再显示批注边栏。
2. 编辑区不再提供批注边栏展开/关闭按钮。
3. 批注领域服务与 IPC 合约未在本次改动中移除。
