# Doiy 设计语言与 Ladle 守卫迭代

## 背景

本次迭代将 Doiy 的 UI 优化从单纯主题调整推进到可持续演进的产品设计语言。目标是建立一套稳定、安静、适合长时间阅读和写作的工作台视觉基线，并用 Ladle 承载共享组件的可视化检查。

## 设计方向

本轮采用 **Doiy Quiet Workbench / Doiy 静谧工作台** 作为第一版设计语言方向：

- 内容优先，减少装饰噪音。
- 以桌面工作台为基调，借鉴 macOS 式层级和直接操控感，但不伪装成系统控件。
- 通过 Base / Panel / Elevated / Active 的 surface 层级表达空间关系。
- 次级操作通过 hover、focus、active 渐进出现。
- 删除、AI 写回、知识库生成等高影响操作使用更明确的状态和确认反馈。

## 已落地范围

### Token 基线

`src/renderer/src/styles.css` 新增 `--doiy-*` token，覆盖：

- surface / text / border
- accent / danger / success / warning
- hover / selected / focus ring
- radius / shadow / motion

旧 token 保持兼容 alias，避免一次性破坏现有 Knowledge、Chat、Notes 组件。

### 共享 UI 组件

新增共享组件：

- `Button`
- `IconButton`
- `Surface`
- `EmptyState`
- `SidebarItemActions`

这些组件只接收 props/children，不直接访问 store 或 IPC。

### Ladle 组件检查

新增 Ladle 配置和 stories，用于检查基础 UI 组件、弹窗和侧边栏操作状态。

为避免 Tailwind v4 在 Ladle 中漏扫 arbitrary utility，Ladle 使用 `.ladle/styles.css` 追加 story/source 扫描范围；生产 renderer stylesheet 只扫描 app runtime 源码。

### UI 守卫

新增 `pnpm run ui:guardrails`，用于防止后续迭代绕开统一组件约束，例如：

- 侧边栏条目操作应复用 `SidebarItemActions`。
- 知识库确认类操作应复用 `KnowledgeModal`。
- 新增共享 UI 组件应配套 story。

### 确定性链路清理

聊天首轮自动标题改为从用户问题确定性派生，不再触发额外 LLM 标题生成，也不保留生成失败 fallback 链。

## 验证

本轮完成后验证：

```bash
pnpm run typecheck
pnpm run ui:guardrails
pnpm run ui:build
pnpm run build
```

并通过 headless Chrome 对 Ladle 关键 story 做过截图检查，确认组件样式已正常生成和渲染；临时截图已清理。
