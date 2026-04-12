# Docs 治理规则

更新时间：2026-04-11

## 1. 文档分层（必须遵守）

- **权威层（SSOT）**
  - `docs/architecture/`：系统架构、模块边界与演进方向
  - `docs/references/`：IPC 合约、职责约束等“必须一致”的规范
- **过程层**
  - `docs/plans/`：仅保留进行中/待执行计划
  - `docs/iterations/YYYY-MM/`：迭代实施记录与复盘（历史保留）
- **归档层**
  - `docs/archive/`：已完成计划、被替代内容、历史草案

## 2. 冲突处理优先级

当不同文档描述冲突时，按以下优先级解释并修复：

1. `references/` 与 `architecture/`（最高优先级）
2. `guides/`
3. `plans/` 与 `iterations/`

`guides/` 只能解释“如何开发”，不得覆盖 `references/` 契约定义。

## 3. 命名规范

- 文件名统一使用英文 `kebab-case`。
- 迭代记录使用：`<topic>-<yyyy-mm-dd>.md`。
- 可在标题中使用中文；文件名保持英文可检索性。

## 4. 生命周期规则

- 权威信息优先写入：`architecture/`、`references/`。
- 实施过程写入：`iterations/YYYY-MM/`。
- 计划文档写入：`plans/`；落地后应在 `iterations/` 沉淀结果。
- 已完成或被替代内容：**先归档**到 `archive/superseded/`，不直接删除。
- `plans/` 默认只放 active 计划，已完成计划应迁出。

## 5. 同步要求（项目约束）

- IPC 新增/变更：必须同步更新 `docs/references/ipc-contract.md`。
- 架构调整：必须同步更新 `docs/architecture/doiy-target-architecture.md`。
- 每次开发迭代：在 `docs/iterations/YYYY-MM/` 新增对应记录。

## 6. 链接与导航

- `docs/README.md` 是文档总入口，新增/归档文档后必须更新导航。
- 文档内路径优先使用项目根相对路径（如 `docs/references/ipc-contract.md`）。
- `README` 只列关键入口，不展开全部历史条目。必要历史信息通过月份目录进入。