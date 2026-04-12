# Cherry Studio 架构借鉴分析（面向 Doiy）

## 1. 目标

基于本地代码分析 `~/Downloads/cherry-studio-main`，提炼可借鉴的工程架构与模块分层，服务于 `doiy` 的 MVP 到可扩展版本演进。

## 2. Cherry Studio 的关键架构特征

### 2.1 进程分层清晰

从源码结构可见其采用标准 Electron 三层：

- `src/main/*`：主进程，系统能力、文件能力、窗口/托盘、协议、服务编排
- `src/preload/*`：安全桥接层，暴露受控 API 给渲染进程
- `src/renderer/*`：UI 与状态管理（Redux + slice）

这一点对 `doiy` 最有价值：业务逻辑不堆在 React 组件中，而是拆到主进程服务。

### 2.2 主进程服务化（Service-Oriented Main Process）

Cherry Studio 在 `src/main/services` 下按能力拆分大量服务（如窗口、更新、搜索、MCP、知识库、存储、日志等），并通过统一入口注册。

借鉴意义：

- 降低 `main` 入口耦合度
- 支持模块独立测试
- 新能力（如 OCR、RAG、MCP）可增量接入

### 2.3 预加载 API 的边界意识强

`src/preload/index.ts` 将系统能力封装成白名单 API，而非把 Node/Electron 全量暴露给前端。

借鉴意义：

- 满足安全基线（`contextIsolation` 下的最小暴露）
- 前端调用接口可文档化、可版本化

### 2.4 渲染层状态域拆分

`src/renderer/src/store/index.ts` 将状态按领域拆成多个 slice（knowledge、memory、tabs、toolPermissions 等）。

借鉴意义：

- 避免“一个巨型 store”
- 模块职责清楚，便于并行开发

### 2.5 文档体系分层

Cherry Studio 的 `docs/` 至少包含：

- guides：开发流程、测试计划、分支策略、日志规范
- references：数据库、消息系统、服务机制、组件细节

借鉴意义：

- 不是只写功能说明，而是覆盖“开发规范 + 架构参考 + 运维诊断”

## 3. Doiy 当前状态 vs Cherry Studio

### 3.1 当前 Doiy（已实现）

- 单窗口 Electron 壳体
- preload 暴露少量窗口控制与 tab IPC
- React UI 原型（顶部工作区导航条 + 三栏布局占位）
- `PRD.md` 完整度较高

### 3.2 当前 Doiy（缺口）

- 无 `docs/` 技术体系（仅 PRD）
- 主进程尚未服务化（逻辑集中在 `src/main/index.ts`）
- IPC 协议未文档化（通道、入参、返回结构、错误码）
- 未形成“RAG/模型路由/安全存储”的模块边界定义

## 4. 可直接借鉴的架构模式

## 4.1 推荐借鉴（MVP 即可采用）

1. 主进程服务目录化
- 建议演进为 `src/main/services/*.ts`
- 每个服务负责一类能力：`WindowService`、`PreferenceService`、`ModelService`、`KnowledgeService`

2. IPC 协议集中定义
- 统一维护通道常量与请求/响应类型
- 文档先行，避免前后端约定漂移

3. preload 白名单 API
- 只暴露业务必需能力，不暴露底层 `ipcRenderer`

4. 文档双层结构
- `guides`：开发者如何做
- `references`：系统到底怎么实现

## 4.2 延后借鉴（MVP 后期）

1. 多模块深度状态管理（完整 Redux 体系）
- 目前体量可先用轻量状态方案

2. 复杂迁移系统/多数据库策略
- MVP 先保证单库与基础迁移能力即可

3. 大而全的插件生态
- 先做 MCP 基础工具接入与授权闭环

## 5. 反模式与风险提示

1. 直接复制大项目目录，不按当前规模裁剪
- 风险：维护成本过高，进度变慢

2. 在 UI 组件里直接写文件/模型/索引逻辑
- 风险：安全边界失效，后期重构成本极高

3. 先写功能不写协议文档
- 风险：IPC 迅速混乱，难以测试和演进

## 6. 对 Doiy 的结论

可以访问并分析 Cherry Studio 项目，且其架构对 `doiy` 有明确参考价值。最关键借鉴不是“复制模块数量”，而是复制三件事：

1. 进程分层边界
2. 主进程服务化
3. 文档体系化（guides + references）

以上三点已经在本仓库新增文档中落地为可执行方案，详见：

- `docs/architecture/doiy-target-architecture.md`
- `docs/archive/superseded/tech-doc-optimization-plan.md`
