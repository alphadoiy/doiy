# Doiy 目标架构与模块设计（MVP -> v0.3）

## 1. 架构目标

围绕 `PRD.md` 的“搜-读-写 + 本地优先 + 模型可控”目标，采用 Electron 三层架构：

- Main（系统能力与业务服务）
- Preload（安全 API 网关）
- Renderer（UI 与交互编排）

原则：

1. 所有文件 IO、密钥读取、系统能力都在 Main。
2. Renderer 只做状态与视图，不直接触达 Node。
3. IPC 协议稳定优先，功能增量演进。

## 2. 推荐目录（基于当前工程渐进演进）

```txt
doiy/
  electron.vite.config.ts
  src/
    main/
      index.ts
      ipc/
        channels.ts
        handlers/
          window.ts
          tabs.ts
      services/
        window/
          WindowService.ts
        preferences/
          PreferenceService.ts
        tabs/
          TabService.ts
    preload/
      index.ts
    renderer/
      index.html
      src/
        main.tsx
        App.tsx
    app/
      store/
      hooks/
    domains/
      chat/
      knowledge/
      settings/
      workspace/
    shared/
      types/
      constants/
```

## 3. 模块职责定义

## 3.1 Main 层

1. `WindowService`
- 创建窗口、置顶、窗口状态持久化、托盘与快捷键（后续）。

2. `PreferenceService`
- 统一配置读写（替代散落在 `src/main/index.ts` 的 JSON 读写）。

3. `ModelProviderRegistry`
- 管理 Provider 配置（OpenAI 兼容、Ollama、LM Studio）。

4. `ModelRoutingService`
- 根据策略路由模型（通用/推理/本地敏感）。

5. `KnowledgeIngestService`
- 文档导入、分块、向量化、索引入库。

6. `HybridSearchService`
- BM25 + 向量检索融合，返回引用片段。

7. `SecretStoreService`
- API Key 安全存储（Keychain/Credential Locker）。

## 3.2 Preload 层

- 暴露领域化 API：`windowApi`、`tabsApi`、`modelApi`、`knowledgeApi`
- 入参与返回值保持稳定类型定义
- 所有异常返回结构化错误对象

## 3.3 Renderer 层

1. `workspace` 域
- 顶部工作区导航条、三栏布局、窗口交互状态。

2. `chat` 域
- 消息流、消息块、重试/追问/改写。

3. `knowledge` 域
- 文档导入、索引状态、引用预览与跳转。

4. `settings` 域
- 模型配置、路由策略、MCP 工具授权。

## 4. 关键数据流

## 4.1 模型问答流

1. Renderer 提交问题与上下文
2. Main `ModelRoutingService` 选择模型
3. Provider 适配器执行请求
4. 主进程流式回传 chunk
5. Renderer 组装消息块并渲染

## 4.2 RAG 流

1. 用户导入文档
2. `KnowledgeIngestService` 解析+切块+向量化
3. 写入 SQLite（元数据）与向量索引
4. 提问时 `HybridSearchService` 返回片段
5. LLM 生成答案并附带引用

## 5. 与当前代码映射

当前：

- `src/main/index.ts`：入口组装（窗口创建 + IPC 注册）
- `src/main/ipc/handlers/*`：IPC 处理
- `src/main/services/*`：窗口、偏好、tabs、knowledge、notes 等领域服务
- `src/preload/index.ts`：桥接 API 暴露
- `src/renderer/src/App.tsx`：工作区布局编排（标签栏 + 侧边栏 + 内容区路由）
- `src/renderer/src/store/*`：zustand 状态与 IPC action 封装
- `src/renderer/src/components/document-viewer/*`：文档查看器（含 PDF / Markdown / Note / WebTab）

近期拆分建议：

1. 新增 `model` 与 `knowledge` 领域 handlers/services
2. 将 `src/renderer/src/App.tsx` 拆分为 `domains/workspace/*`
3. 为 IPC 增加 schema 校验与统一错误对象
4. 为 preload API 补充版本号与兼容策略

## 6. 三阶段实施计划

## Phase 1（当前到 MVP 基础）

- 完成 Main 服务层最小拆分：window/preferences/ipc
- 建立 IPC 协议文档
- 打通模型配置 + 健康检查

## Phase 2（RAG 可用）

- 完成导入、索引、混合检索
- 回答附带引用并支持预览跳转

## Phase 3（可扩展）

- 接入 MCP 基础工具
- 工具授权与调用日志
- 完成故障诊断与日志规范

## 7. 技术决策建议（针对当前规模）

1. 先“服务分层 + 协议稳定”，再追求复杂状态框架。
2. 先保障单机可靠性（本地存储、错误恢复），再做高级特性。
3. 先实现核心链路闭环：模型配置 -> 问答 -> 引用 -> 可追溯。

## 8. Notes 编辑器架构（2026-04-08 更新）

当前 Notes 编辑器采用以下分层：

1. **Shell 组合层**：`NotesEditorShell`（LexicalComposer 初始化 + 插件列表挂载）
2. **共享工具层**：
   - `editor-commands.ts` — 格式化操作（独立导出函数，可被 Toolbar / Slash Command 等复用）
   - `toolbar-state.ts` — Toolbar 状态类型 + `useToolbarState()` hook
   - `code-block-utils.ts` — 代码块语言操作共享 helper
   - `theme.ts` — 编辑器主题 CSS 类映射
3. **自包含插件**：`CodeHighlightPlugin` / `CodeLanguageAutoDetectPlugin` / `CodeBlockLanguageMenuPlugin` / `InitialContentPlugin` / `CodeBlockBehaviorPlugins`（各自通过 `useLexicalComposerContext()` 获取 editor，不依赖自定义 Context）
4. **Workflow 层**：`notesWorkflowMachine.ts`（XState，自动保存 + 切换前保存 + 加载编排）
5. **Store 层**：`useNotesStore.ts`（笔记 CRUD + draft 管理 + IPC 边界）

运行边界：

- 内容编解码统一复用 `src/shared/editor/config.ts` 中的 notes codec（`normalizeNoteContent` / `lexicalJsonToMarkdown` 等）。
- 历史 notes 内容迁移在 DB 启动迁移阶段执行（V4），读取链路不承担写库副作用。
- 每个插件自包含，扩展新功能 = 新建 Plugin 组件 + Shell 加一行 JSX。

详见：
- `docs/iterations/2026-04/notes-editor-architecture-review-2026-04-03.md`
- `docs/iterations/2026-04/notes-editor-structure-simplification-2026-04-08.md`
