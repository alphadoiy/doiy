# Doiy 技术文档导航

本目录按“权威规范 + 迭代记录”组织，避免历史记录与当前规范混杂。

## 目录结构

- [architecture/](./architecture/)
  - [Doiy 目标架构与模块设计](./architecture/doiy-target-architecture.md)
  - [Cherry Studio 架构借鉴分析](./architecture/cherry-studio-architecture-analysis.md)

- [references/](./references/)
  - [IPC Contract（当前实现）](./references/ipc-contract.md)
  - [模块职责边界](./references/module-responsibilities.md)

- [guides/](./guides/)
  - [开发指南](./guides/development.md)

- [plans/](./plans/)
  - [技术文档优化方案](./plans/tech-doc-optimization-plan.md)
  - [CSS 到 Tailwind 迁移计划](./plans/css-to-tailwind-migration-plan.md)
  - [Notes 功能方案（2026-04-03）](./plans/notes-feature-plan-2026-04-03.md)

- [iterations/2026-03/](./iterations/2026-03/)
  - [重构实施记录与复盘（2026-03-29）](./iterations/2026-03/refactor-summary-2026-03-29.md)
  - [首页开发实施记录（2026-03-31）](./iterations/2026-03/homepage-dev-2026-03-31.md)
  - [UI 改进与 Tailwind 迁移实施记录（2026-03-31）](./iterations/2026-03/ui-tailwind-migration-2026-03-31.md)

- [iterations/2026-04/](./iterations/2026-04/)
  - [知识库页面开发记录（2026-04-01）](./iterations/2026-04/knowledge-page-dev-2026-04-01.md)
  - [Zustand 状态管理调整（2026-04-01）](./iterations/2026-04/zustand-state-management-2026-04-01.md)
  - [文件上传功能记录（2026-04-01）](./iterations/2026-04/file-upload-feature-2026-04-01.md)
  - [缩略图重构记录（2026-04-01）](./iterations/2026-04/knowledge-thumbnail-refactor-2026-04-01.md)
  - [文件夹卡片 UI 记录（2026-04-01）](./iterations/2026-04/knowledge-folder-card-ui-2026-04-01.md)
  - [知识库 Tailwind 迁移记录（2026-04-02）](./iterations/2026-04/knowledge-tailwind-migration-2026-04-02.md)
  - [Hypotrochoid Loader 记录（2026-04-02）](./iterations/2026-04/hypotrochoid-loader-2026-04-02.md)
  - [文档查看器记录（2026-04-02）](./iterations/2026-04/document-viewer-2026-04-02.md)
  - [Notes 编辑器架构评审（2026-04-03）](./iterations/2026-04/notes-editor-architecture-review-2026-04-03.md)
  - [Notes XState 重构记录（2026-04-03）](./iterations/2026-04/notes-xstate-refactor-2026-04-03.md)
  - [Notes 实施总结（2026-04-03）](./iterations/2026-04/notes-implementation-summary-2026-04-03.md)
  - [Notes 侧栏上下文操作（2026-04-04）](./iterations/2026-04/notes-sidebar-context-actions-2026-04-04.md)
  - [Notes Lexical JSON 存储统一（2026-04-04）](./iterations/2026-04/notes-lexical-json-storage-unification-2026-04-04.md)
  - [Agent Editor 可行性与实施清单（2026-04-06）](./iterations/2026-04/agent-editor-feasibility-checklist-2026-04-06.md)
  - [知识库网页链接导入（含 Twitter 接口预留）（2026-04-06）](./iterations/2026-04/knowledge-web-link-import-2026-04-06.md)
  - [Notes 代码块语言高亮（2026-04-07）](./iterations/2026-04/notes-codeblock-language-highlight-2026-04-07.md)
  - [Notes 编辑器架构重构与启动迁移（2026-04-08）](./iterations/2026-04/notes-editor-architecture-refactor-2026-04-08.md)
  - [Notes 编辑器 plugin 化（2026-04-08）](./iterations/2026-04/notes-editor-pluginization-2026-04-08.md)
  - [Notes 编辑器结构精简重构（2026-04-08）](./iterations/2026-04/notes-editor-structure-simplification-2026-04-08.md)

- [archive/](./archive/)
  - 历史归档与已替代内容

## 文档生命周期

- `references/`、`architecture/`：当前权威信息（优先阅读）
- `guides/`：开发与协作流程
- `plans/`：方案设计与计划
- `iterations/`：按时间归档的实施记录（保留历史）

## 建议阅读顺序

1. `PRD.md`（产品目标）
2. [architecture/doiy-target-architecture.md](./architecture/doiy-target-architecture.md)
3. [references/ipc-contract.md](./references/ipc-contract.md)
4. [guides/development.md](./guides/development.md)
5. 按 `iterations/YYYY-MM` 阅读对应阶段实施记录
