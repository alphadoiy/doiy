# Personal AI Workbench (Doiy)

Electron + React + Vite（`electron-vite`）的个人版智能工作台原型项目。

## 当前状态

- 已建立技术文档体系：`docs/`
- 已实现：窗口控制、置顶状态持久化、基础标签页交互
- 已实现：知识库（文件夹/文档 CRUD、缩略图、网页导入）
- 已实现：笔记编辑器（ProseMirror 富文本、自动保存、工作流状态机）
- 已实现：批注系统（Mark 锚定、线程 CRUD）
- 已实现：Agent 查询（Orchestrator + JobQueue + Scheduler + QueryEngine）
- 已实现：Chat 流式对话（Vercel AI SDK、会话/消息管理）
- 已实现：设置页（API Key 管理）

## 快速开始

```bash
npm install
npm run dev
```

如需清理历史构建产物后重启：

```bash
npm run clean
npm run dev
```

## 技术文档

- 文档导航：`docs/README.md`
- Doiy 目标架构：`docs/architecture/doiy-target-architecture.md`
- Cherry Studio 架构借鉴分析：`docs/architecture/cherry-studio-architecture-analysis.md`
- IPC 协议：`docs/references/ipc-contract.md`
- 模块职责边界：`docs/references/module-responsibilities.md`
- 开发指南：`docs/guides/development.md`
- 迭代记录：`docs/iterations/`
- 历史归档：`docs/archive/`
