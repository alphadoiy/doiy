# Doiy 技术文档导航

本目录用于把 `PRD.md` 的产品需求，落到可执行的工程架构与开发规范。

## 文档清单

1. [Cherry Studio 架构借鉴分析](./cherry-studio-architecture-analysis.md)
   - 分析 Cherry Studio 的工程分层、模块组织、可借鉴能力和避坑点。
2. [Doiy 目标架构与模块设计](./doiy-target-architecture.md)
   - 给出当前项目到 MVP 的分层架构、目录建议、核心模块职责和里程碑。
3. [技术文档优化方案](./tech-doc-optimization-plan.md)
   - 说明现有文档缺口，并给出逐步补齐的文档体系与模板。
4. [重构实施记录与复盘（2026-03-29）](./refactor-summary-2026-03-29.md)
   - 记录本轮重构的具体改动、实现结果、限制与经验教训。

## 建议阅读顺序

1. 先读 `PRD.md`（产品范围和验收口径）
2. 再读 `cherry-studio-architecture-analysis.md`（借鉴依据）
3. 再读 `doiy-target-architecture.md`（工程落地设计）
4. 最后按 `tech-doc-optimization-plan.md` 分阶段补全文档
5. 查看 `refactor-summary-2026-03-29.md` 了解近期重构状态和后续动作

## 与当前代码对应关系

当前代码最小骨架：

- 主进程入口：`src/main/index.ts`
- 预加载桥接：`src/preload/index.ts`
- 渲染层入口：`src/renderer/src/main.tsx`
- 主界面：`src/renderer/src/App.tsx`

下一阶段建议按“主进程服务层 + preload IPC 协议层 + renderer 领域模块层”扩展。
