# Doiy 技术文档导航

本目录按“**权威层 / 过程层 / 归档层**”组织，避免历史记录与当前规范混杂。

## 快速入口

### 1) 权威层（优先阅读）

- [architecture/](./architecture/)
  - [Doiy 目标架构与模块设计](./architecture/doiy-target-architecture.md)
  - [统一文档解析架构（Web: Markdown 协商 + Trafilatura Fallback）](./architecture/unified-document-parsing-architecture.md)
  - [Cherry Studio 架构借鉴分析](./architecture/cherry-studio-architecture-analysis.md)
- [references/](./references/)
  - [IPC Contract（当前实现）](./references/ipc-contract.md)
  - [模块职责边界](./references/module-responsibilities.md)
  - [AI Edit Architecture](./references/ai-edit-architecture.md)

### 2) 过程层

- [guides/](./guides/)
  - [开发指南](./guides/development.md)
- [plans/](./plans/)
  - [当前计划](./plans/README.md)
- [iterations/](./iterations/)
  - [2026-03](./iterations/2026-03/)
  - [2026-04](./iterations/2026-04/)
  - [Chat / Knowledge / Wiki 查询链路收敛（2026-06-11）](./iterations/2026-06/chat-query-pipeline-unification-2026-06-11.md)
  - [架构清理与重复逻辑收敛（2026-05-07）](./iterations/2026-05/architecture-cleanup-2026-05-07.md)
  - [Embedding RAG 解析链路与可观测性（2026-04-16）](./iterations/2026-04/embedding-rag-parsing-and-observability-2026-04-16.md)
  - [Notes 批注边栏移除（2026-04-18）](./iterations/2026-04/notes-remove-annotations-sidebar-2026-04-18.md)

### 3) 归档层

- [archive/](./archive/)
  - 历史归档与已替代内容（优先追溯，不作为当前规范）
  - [Agent 后端任务清单（2026-04-10，已归档）](./archive/superseded/agent-backend-task-checklist-2026-04-10.md)
  - [Agent 工作区工具流式计划（2026-04-15，已归档）](./archive/superseded/agent-workspace-tools-streaming-plan-2026-04-15.md)

## 文档生命周期规则

- `architecture/`、`references/`：当前单一事实来源（SSOT）
- `plans/`：仅保留进行中/待执行计划
- `iterations/`：按月份沉淀实施记录
- `archive/`：已完成计划、被替代内容（先归档，不直接删除）

## 建议阅读顺序

1. `PRD.md`（产品目标）
2. [architecture/doiy-target-architecture.md](./architecture/doiy-target-architecture.md)
3. [references/ipc-contract.md](./references/ipc-contract.md)
4. [guides/development.md](./guides/development.md)
5. 按 [iterations/](./iterations/) 选择对应月份查看实施记录

## 说明

如遇文档冲突，以 `references/` 与 `architecture/` 为准，随后修正 `guides/`、`plans/`、`iterations/`。
