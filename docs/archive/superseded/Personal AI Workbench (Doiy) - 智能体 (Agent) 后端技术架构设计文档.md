**Personal AI Workbench (Doiy) - 智能体 (Agent) 后端技术架构设计文档**

### 1. 架构概述
Personal AI Workbench (Doiy) 是一款基于 Electron 的个人本地化 AI 助手，主打“常驻桌面、随处调用、数据私有”。
本后端架构旨在将传统的 RAG 系统升级为**具备自维护能力的“持续演进个人大脑”**。架构深度整合了开源项目 `free-code` 的零遥测（Zero Telemetry）特性和实验性 Agent 能力，结合“LLM Wiki”的持久化知识图谱理念，打造一个兼具极高隐私性与主动陪伴能力的本地智能工作台。

---

### 2. 核心技术选型
*   **基础框架：** Electron + Vite + React (electron-vite) 用于构建主/渲染进程分离的桌面应用。主进程负责所有文件 I/O 与 Agent 逻辑调度，渲染进程负责界面展示。
*   **模型网关 (Engine Manager)：** 支持无缝接入 Anthropic (原生)、OpenAI Codex、AWS Bedrock、Google Vertex AI、Anthropic Foundry，以及本地部署的 Ollama 和 LM Studio。
*   **存储引擎：** 使用 `better-sqlite3` 存储文档元数据，结合 `sqlite-vec` 存储向量索引，实现本地化高性能查询。
*   **文本/图像处理：** PDF/Docx 解析器、网页内容清洗 (`cheerio`)、以及本地截图 OCR (`node-tesseract-ocr`)。

---

### 3. LLM-Wiki 知识引擎分层架构
知识库摒弃了“阅后即弃”的被动检索，转为**持续构建的、相互关联的 Markdown 页面体系**。架构自下而上分为三层：

#### 3.1 底层：原始数据湖 (Raw Sources)
存放用户导入的本地文件（PDF、Markdown、Docx 等）与网页片段。这些文件被视为**不可变（Immutable）的真相源**，Agent 仅有读取权限，用于生成溯源引用。

#### 3.2 中层：自动编排的 Wiki (The Wiki)
Agent 通过阅读原始资料，自动生成、更新并维护一系列 Markdown 页面（摘要、实体概念、对比等），以此代替昂贵的全局重算。包含两个核心调度文件：
*   **`index.md` (全局目录)：** 记录全站页面链接与一句话摘要。Agent 在执行全局查询时，优先阅读此目录以快速定位知识节点。
*   **`log.md` (行为审计)：** 采用追加模式（Append-only）记录系统所有的 ingest（摄入）、query（查询）和 lint（巡检）行为，形成时间轴。

#### 3.3 顶层：控制面与规范 (The Schema)
如 `CLAUDE.md`，用于定义知识库的目录规范、链接规则及 Agent 工作流模板，约束 Agent 成为一名称职的知识库管理员。

---

### 4. 专项 Agent 模块与工作流机制
借助 `free-code` 开启的 54 项实验性特性，系统实现多种场景下的并发工作流：

#### 4.1 动态路由与上下文感知感知 (Query Flow)
*   **阅读模式上下文：** 对应前端的三栏布局设计（左侧分类/历史，中侧对话，右侧预览）。当用户在右侧阅读文档时，系统自动注入局部上下文，屏蔽全局干扰。
*   **全局探索检索：** 响应全局知识库提问，Agent 结合 `index.md` 索引和底层 `qmd` 引擎（支持 BM25 与向量搜索的本地混合检索），跨文档生成综合答复。
*   **强制溯源：** 系统强制所有知识库回答必须附带具体的引用来源（文档名+页码/段落），点击引用即可在右栏直接高亮跳转。

#### 4.2 异步批注与知识抽取 (Memory & Extraction Flow)
*   针对**划线评论场景**，建立独立的“批注数据库”。
*   当用户执行高价值的交互（如划线、截图追问），底层触发 `EXTRACT_MEMORIES` 特性，在后台静默提取关键对话信息。
*   Agent 会将提取出的新认知反哺（写回）Wiki 库，更新相关 Markdown 概念页。

#### 4.3 写作辅助与翻译验证流 (Write & Translate Flow)
*   **长文翻译：** 将消耗大量 Token 的翻译任务放入异步队列，结合 `TOKEN_BUDGET` 对接云端 API 或本地大模型，防止超额消耗并避免阻塞主对话。
*   **笔记生成与润色：** 对应系统内的“改写”、“总结”、“生成待办”快捷操作。路由至极速模型（如 gpt-4o-mini），并开启 `VERIFICATION_AGENT` 进行交叉事实核对，防止生成的摘要出现大模型幻觉。

#### 4.4 自动化后台巡检 (Lint Flow)
利用本地触发器工具 `AGENT_TRIGGERS`，系统在闲置时启动后台健康检查（Lint）。Agent 负责扫描现有 Markdown 文件，寻找互相矛盾的观点、过时信息或没有链接的“孤岛页面”，并自主执行修复或在日志中给出提示。

---

### 5. 双轨主动性模式 (Dual-Track Proactivity)
为适应不同场景下的交互深度，Agent 支持在“静默打理”与“结对共创”间无缝切换：

#### 5.1 模式一：静默助手模式 (Silent Assistant)
*   **特征：** 以用户为主导，极低打扰，契合日常桌面挂机场景。
*   **行为：** Agent 仅在后台利用 `AGENT_TRIGGERS` 执行批量的文档分块和 `index.md` 更新。配合托盘驻留模式和“可关闭”的剪贴板摘要气泡，只在用户按快捷键（如 Option + Space）时才弹出响应。

#### 5.2 模式二：陪伴与探讨模式 (Companion Mode)
*   **特征：** 类似学术研讨，Agent 主动介入协助梳理思路。
*   **行为：** 启用 `VOICE_MODE`（按键语音输入与听写），允许用户像打电话一样与 Agent 探讨复杂长文。
*   **深度推理与启发：** 赋予 Agent 追问权限，触发 `ULTRATHINK`（深度思考模型）与 `BUILTIN_EXPLORE_PLAN_AGENTS`（内置探索规划）。Agent 不仅回答问题，还会根据当前知识网络，主动向用户推荐新的研究问题或建议寻找新的外部资料来源。

---

### 6. 交互边界与安全隐私合规
#### 6.1 顶栏 UI 交互与渲染层安全
*   **顶部工作区约束：** 容器高度 44px，采用低饱和红绿灯组及浏览器式 Tabs 标签。通过 CSS 属性 `-webkit-app-region` 严格控制：仅空白区域允许窗口拖拽（`drag`），红绿灯及交互标签强制为 `no-drag`，彻底解决跨端交互冲突。
*   **进程安全：** 遵循 Electron 最佳实践，开启 `contextIsolation`，禁用 `nodeIntegration`，所有外接通信均须通过白名单 `IPC` 协议在 contextBridge 进行。

#### 6.2 全透明与零追踪
*   得益于 `free-code` 的特性剥离，系统不包含任何 Sentry 崩溃报告、GrowthBook 节点分析或 OpenTelemetry 遥测组件，彻底实现零回传。
*   去除了 Anthropic 强制注入的安全提示词护栏（Guardrails），使模型免受额外系统指令束缚。
*   采用 BYOK（自带密钥），密钥仅利用 macOS Keychain 或 Windows Credential Locker 进行系统级加密存储，知识库 SQLite 默认仅本设备可见。外部工具集成（MCP）仅开放如本地日历/文件搜索的白名单权限，保障系统的绝对自治。