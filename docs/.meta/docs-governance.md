# Docs 治理规则

更新时间：2026-04-04

## 1. 目录职责

- `docs/architecture/`：架构设计与模块边界（当前权威）
- `docs/references/`：接口契约与规范（当前权威）
- `docs/guides/`：开发与协作流程
- `docs/plans/`：方案设计、迁移计划、待落地提案
- `docs/iterations/YYYY-MM/`：迭代实施记录（历史保留）
- `docs/archive/`：已替代或错位历史内容

## 2. 命名规范

- 文件名统一使用英文 `kebab-case`。
- 迭代记录使用：`<topic>-<yyyy-mm-dd>.md`。
- 可在标题中使用中文；文件名保持英文可检索性。

## 3. 生命周期规则

- 权威信息优先写入：`architecture/`、`references/`。
- 实施过程写入：`iterations/YYYY-MM/`。
- 方案提议写入：`plans/`；落地后应在迭代文档中沉淀结果。
- 被替代内容移入：`archive/superseded/`，避免直接删除历史。

## 4. 同步要求（项目约束）

- IPC 新增/变更：必须同步更新 `docs/references/ipc-contract.md`。
- 架构调整：必须同步更新 `docs/architecture/doiy-target-architecture.md`。
- 每次开发迭代：在 `docs/iterations/YYYY-MM/` 新增对应记录。

## 5. 链接与导航

- `docs/README.md` 是文档总入口，新增文档后必须更新导航。
- 文档内路径优先使用项目根相对路径（如 `docs/references/ipc-contract.md`），避免迁移后失效。
