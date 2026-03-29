# Doiy 技术文档优化方案

## 1. 现状评估

当前技术文档以 `PRD.md` 为主，覆盖了产品需求和验收目标，但缺少工程实施所必需的文档层。

主要缺口：

1. 架构文档缺失：模块边界、调用链路、目录约定未沉淀。
2. 协议文档缺失：IPC 通道、请求/响应、错误码没有统一口径。
3. 开发规范缺失：分支策略、提交流程、测试口径未明确。
4. 运行文档缺失：本地开发、构建发布、故障排查路径不完整。

## 2. 优化目标

构建“PRD -> Architecture -> API/IPC -> Runbook -> Testing”的文档闭环，确保：

1. 新增功能前，先能定位落在哪个模块。
2. 前后端协作时，接口契约清晰。
3. 出问题时，有明确排查入口。

## 3. 建议文档信息架构

```txt
docs/
  README.md
  cherry-studio-architecture-analysis.md
  doiy-target-architecture.md
  tech-doc-optimization-plan.md
  guides/
    development.md
    branching-strategy.md
    testing.md
    release.md
  references/
    ipc-contract.md
    data-model.md
    module-responsibilities.md
    error-codes.md
```

## 4. 文档编写规范（建议）

1. 统一模板
- 背景、目标、范围、接口/流程、异常与边界、验收标准。

2. 统一术语
- 例如“主进程服务”“预加载 API”“领域模块”“引用溯源”等固定词汇。

3. 统一版本标记
- 每篇文档包含：版本、更新时间、适用代码版本。

4. 代码引用必须可定位
- 例如：`src/main/index.ts` 中的某 handler 对应 `references/ipc-contract.md` 的某节。

## 5. 高优先级补文档顺序

1. `references/ipc-contract.md`
- 定义现有通道：
  - `window:get-state`
  - `window:pin-toggle`
  - `window:control`
  - `tabs:new`
  - `tabs:activate`
  - `tabs:close`

2. `references/module-responsibilities.md`
- 明确 Main/Preload/Renderer 的边界与禁区。

3. `guides/development.md`
- 本地开发命令、常见问题、调试方式。

4. `guides/testing.md`
- 至少定义冒烟测试清单（窗口控制、Tab、Pin 状态持久化）。

## 6. 可复用模板

## 6.1 IPC 文档模板

```md
# IPC Contract: {channel}

## 目标

## 请求参数

## 返回结构

## 错误语义

## 调用方（Renderer）

## 处理方（Main）

## 兼容性说明
```

## 6.2 模块职责模板

```md
# Module: {module_name}

## 职责

## 输入

## 输出

## 依赖

## 非职责（明确不做）

## 未来演进
```

## 7. 结合 Cherry Studio 的借鉴落点

1. 借鉴其 `guides + references` 双层文档结构。
2. 借鉴其“服务机制文档化”的做法（例如并发处理、消息生命周期）。
3. 借鉴其“状态/模块拆分先文档后编码”的方式，减少返工。

## 8. 验收标准（文档优化完成定义）

1. 新成员在 30 分钟内可完成本地运行并理解三层架构。
2. 新增一个 IPC 能按模板落文档并通过代码评审。
3. 遇到窗口/Tab/Pin 问题可在文档中快速定位到责任模块。
