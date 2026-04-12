# 笔记功能调研与实现方案

**日期**：2026-04-03  
**主题**：Notes 独立域实现、知识库联动、Markdown/WYSIWYG 编辑器调研

---

## 背景

当前项目已有 `notes` 侧边栏入口，但尚未实现真实笔记能力。目标是新增一个独立的 Notes 功能，支持：

1. 创建、编辑、删除笔记
2. Markdown 语法支持
3. 更接近 Typora / Notion / Craft 的实时编辑体验
4. UI 与当前 Doiy 主题保持一致
5. 知识库可以添加笔记，但 Notes 与知识库的数据模型保持独立

用户补充的关键约束：

- **Notes 和知识库独立拆开**
- **Notes 页面需要自己的内部侧栏**，仅展示全部笔记，不做文件管理
- **知识库可以添加笔记**，但这种关系只体现在“创建/跳转关联笔记”，而不是把 Notes 做成知识库文件浏览器
- 编辑器需要：
  - 顶部工具栏（加粗、有序列表、颜色等）
  - 输入 `# `、`1. `、`- ` 等快捷语法时自动格式化
  - 尽量接近所见即所得
- 对 Markdown：**第一版就尽量完整兼容**
- 对 Tiptap：**可以把它作为参考对象来调研和借鉴实现，不等于必须直接集成**

---

## 现有代码基础

### Renderer

- `src/renderer/src/App.tsx`
  - 已有 `notes` 侧边栏入口，但当前仍是占位内容
- `src/renderer/src/store/useTabStore.ts`
  - 已有 `SidebarItemId = "knowledge" | "notes" | "settings"`
- `src/renderer/src/store/useKnowledgeStore.ts`
  - 可复用 zustand + IPC action 的组织方式
- `src/renderer/src/components/document-viewer/MarkdownViewer.tsx`
  - 已有 `react-markdown + remark-gfm` 的只读 Markdown 渲染
- `src/renderer/src/components/ui/RichInput.tsx`
  - 当前是 Lexical PlainText 输入封装，只适合轻量输入，不适合直接扩成笔记编辑器

### Main / IPC / Persistence

- `src/main/services/database/DatabaseService.ts`
  - 当前 schema version = 2，可继续追加 migration
- `src/main/ipc/channels.ts`
  - 已有统一 IPC 常量模式
- `src/main/ipc/handlers/knowledge.ts`
  - 可复用 IPC handler 结构
- `src/preload/index.ts`
  - 已通过 `window.workbench.*` 暴露能力
- `src/types/electron.d.ts`
  - 已有全局类型声明结构

### 依赖现状

当前项目已安装：

- `lexical`
- `@lexical/react`
- `react-markdown`
- `remark-gfm`
- `better-sqlite3`
- `zustand`

说明：
- Markdown 只读渲染已有现成基础
- Rich editor 目前只有最基础 Lexical 使用
- 真正的 Notes 编辑器仍需单独封装

---

## 产品结构建议

### 1. Notes 独立为单独域

不要把 Notes 直接做成知识库文档的另一种展示方式。

建议：
- Notes 拥有自己的页面、store、IPC、SQLite 表
- 知识库只保留“添加笔记 / 打开关联笔记”的入口
- Notes 页面不出现文件夹树、拖拽上传、缩略图等知识库语义

### 2. Notes 页面布局

建议 v1 形态：

- 左侧：Notes 内部侧栏
  - 展示全部笔记
  - 按 `updated_at DESC` 排序
  - 支持创建按钮、选中态、更新时间、标题摘要
- 右侧：编辑区
  - 顶部：标题输入 + 保存状态 + 工具栏
  - 主体：所见即所得编辑区
  - 可选阅读态/预览态切换

### 3. 知识库联动方式

关系应尽量轻：

- 在知识库文档项上提供“添加笔记”入口
- 创建一条 `source_document_id` 指向该文档的笔记
- 创建后可：
  - 直接跳转到 Notes 页并打开该笔记
  - 或在 Notes 中显示来源信息

不要做：
- Notes 内部浏览知识库目录
- Notes 依附知识库文件树生存
- 用知识库 `documents` 表直接承载 Notes

---

## 数据模型建议

新增独立 `notes` 表。

建议字段：

```sql
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_document_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

说明：

- `content`：保存 Markdown 字符串
- `source_document_id`：承接知识库添加笔记能力，可空
- v1 可以不加外键约束，先保证功能闭环

为什么不建议 v1 存独立 `.md` 文件：

- 自动保存更复杂
- 文件命名与移动问题更多
- 外部修改监听会拉高复杂度
- SQLite 更适合当前 Electron 本地应用与 Notes CRUD 场景

---

## 编辑器方案调研

### 用户目标偏向

用户的目标已经从“Typora 风格实时预览”逐步收敛为更接近：

- Notion
- Craft
- 所见即所得
- 有工具栏
- 有快捷输入
- Markdown 作为输入习惯与存储格式，而不是始终暴露源码

这意味着编辑器更接近 **富文本 / block editor** 路线，而不是纯 Markdown 源码编辑器路线。

---

## 方案对比

### 方案 A：继续自己基于 Lexical 做 NotesEditor

#### 优点

- 当前项目已安装 `lexical` / `@lexical/react`
- 与现有技术栈连续
- React 集成自然
- 可以完全按项目需求控制编辑器结构

#### 缺点

- 当前项目里的 Lexical 仅用于 `RichInput` 这类轻量输入，距离 полноценный 笔记编辑器还很远
- 需要自己补齐：
  - rich text nodes
  - heading / list / quote / code block
  - toolbar command 系统
  - selection 状态同步
  - markdown shortcut transform
  - markdown import/export round-trip
  - 颜色 / 高亮 / 链接等 mark 扩展
- 产品级细节成本高，容易把大量时间花在编辑器基础设施上

#### 结论

Lexical 适合“愿意长期打磨自有编辑器”的路线，但不是最快达到 Notion/Craft 感觉的路线。

---

### 方案 B：直接使用 Tiptap

仓库参考：`https://github.com/ueberdosis/tiptap`

#### 优点

- 更接近 Notion / Craft 风格的产品体验
- extension 模式成熟
- toolbar、快捷输入、富文本块能力更完整
- 更容易快速拼出：
  - 标题
  - 列表
  - 任务列表
  - 引用
  - 代码块
  - 链接
  - 高亮 / 颜色
  - BubbleMenu / FloatingMenu
- 更容易做出“像一个完整编辑器”的结果

#### 缺点

- 需要引入一套新的编辑器栈
- 与仓库现有 Lexical 并存，技术栈不统一
- Markdown round-trip 仍然需要认真验证，不是零成本

#### 结论

如果目标是尽快接近 Notion/Craft 体验，Tiptap 的性价比更高。

---

### 方案 C：把 Tiptap 作为参考模板，而不是立即接入

这是当前最符合用户表达的理解。

含义是：
- 先调研 Tiptap 的实现思路
- 学它的：
  - editor 组件封装边界
  - 扩展注册方式
  - toolbar 组织方式
  - markdown shortcut 交互
  - 富文本 block 结构
- 然后再决定：
  - 当前项目直接接 Tiptap
  - 或参考其思路自行封装 NotesEditor

#### 结论

这是当前最稳妥的中间路线：
- 先借鉴成熟实现
- 再决定是否集成库本身
- 避免过早把项目锁死到某个编辑器内核

---

### 方案 D：Milkdown

#### 优点

- 更偏 Markdown-first
- 基于 ProseMirror
- 在 Markdown 与富文本之间的平衡比纯富文本库更自然

#### 缺点

- 当前用户目标更像 Notion/Craft，而不是 Obsidian/Joplin
- 不一定是最贴合当前 UI / 交互目标的方案

#### 结论

是值得观察的备选，但不是当前第一优先。

---

### 方案 E：CodeMirror / textarea 源码编辑

#### 优点

- Markdown round-trip 最简单
- 更适合源码型 Markdown 编辑
- 与 Typora 的“源码 + 渲染”思路有一定关系

#### 缺点

- 不符合当前用户的核心诉求：
  - 工具栏
  - 输入即格式化
  - 富文本感
  - 更像 Notion/Craft

#### 结论

不再作为当前主路线。

---

## 当前推荐结论

### 从“产品结果”看

如果目标是：
- 更像 Notion / Craft
- 尽快有成熟编辑区体验
- 少花时间造编辑器基础设施

那么：

**成熟开源编辑器方案更优，Tiptap 值得优先参考。**

### 从“工程一致性”看

如果目标是：
- 尽量不新增大依赖
- 完全沿用当前技术栈
- 愿意投入更多时间自研

那么：

**Lexical 自己实现也可行，但成本更高。**

### 综合建议

当前建议按两步走：

1. **先参考 Tiptap 的实现和交互模式**
2. 再决定当前项目最终是：
   - 直接集成 Tiptap
   - 还是借鉴其设计后继续自封装

但如果以“最快达到用户预期效果”为第一目标，**更偏向直接集成成熟编辑器，而不是从 Lexical 重新造一套。**

---

## 建议的编辑器组件边界

无论最终是 Tiptap 还是借鉴它，组件边界建议固定为：

```txt
src/renderer/src/components/notes/
  NotesPage.tsx
  NotesSidebar.tsx
  NotesEditor.tsx
  NotesToolbar.tsx
  editor/
    extensions.ts
    markdown.ts
    theme.ts
    commands.ts
```

职责建议：

- `NotesPage.tsx`
  - 页面编排
  - 左侧笔记侧栏 + 右侧编辑区
- `NotesSidebar.tsx`
  - 全部笔记列表、创建按钮、选中态
- `NotesEditor.tsx`
  - 编辑器实例创建、内容绑定、保存桥接
- `NotesToolbar.tsx`
  - 加粗、标题、列表、引用、颜色等命令按钮
- `editor/extensions.ts`
  - 编辑器扩展能力注册
- `editor/markdown.ts`
  - Markdown 导入导出、round-trip 处理
- `editor/theme.ts`
  - 编辑器样式 token 映射
- `editor/commands.ts`
  - toolbar command / 快捷操作封装

---

## Markdown 支持目标

用户已明确：**第一版就尽量完整兼容 Markdown**。

因此建议把 Markdown 作为 Notes 功能的核心验收项，而不是附加能力。

### v1 需要重点保证的语义

- Heading
- Paragraph
- Bold / Italic / Strike
- Bullet list
- Ordered list
- Task list
- Blockquote
- Inline code
- Code block
- Link
- Horizontal rule
- Hard break

### 需要明确边界的能力

- 颜色
- 高亮
- 更复杂的富文本装饰

这些能力不一定能无损映射到标准 Markdown。

因此建议：
- 若强求 Markdown round-trip，颜色能力要谨慎进入 v1
- 若进入 v1，需要明确它属于“编辑增强能力”，不承诺标准 Markdown 完全无损

---

## 状态管理建议

新增 `src/renderer/src/store/useNotesStore.ts`。

### Store 负责

- 笔记列表
- 当前打开的笔记 ID
- 当前笔记数据
- 加载中 / 保存中 / 错误态
- 自动保存时机
- 知识库创建关联笔记

### 编辑器内部自行维护

- selection
- composition
- toolbar active state
- editor 实例状态
- command dispatch

即：
- **zustand 管业务状态**
- **编辑器组件管交互状态**

不要把整个 editor state 塞进全局 store。

---

## 主进程与 IPC 建议

新增 Notes 独立链路：

- `src/main/services/notes/NoteService.ts`
- `src/main/services/notes/index.ts`
- `src/main/ipc/handlers/notes.ts`

建议 IPC：

- `notes:list`
- `notes:get`
- `notes:create`
- `notes:update`
- `notes:delete`
- `notes:create-from-document`

返回结构继续统一：

```ts
{ ok, data, error }
```

---

## 与当前主题融合建议

可以复用现有：

- `src/renderer/src/App.tsx` 的工作区布局
- `src/renderer/src/components/document-viewer/MarkdownViewer.tsx` 的只读 Markdown 视觉映射
- 当前 token：
  - `--on-surface`
  - `--on-surface-variant`
  - `--kb-border`
  - `--kb-card`
  - `--kb-accent`

Notes 区域建议保持：

- 左侧侧栏轻量边框与 hover
- 顶部工具栏采用当前表面色与细边框
- 编辑器内容区尽量简洁，减少“富文本编辑器默认样式感”
- 阅读态与编辑态排版尽量一致

---

## 关键文件建议

### Renderer

- `src/renderer/src/App.tsx`
- `src/renderer/src/store/index.ts`
- `src/renderer/src/store/useNotesStore.ts`
- `src/renderer/src/components/notes/NotesPage.tsx`
- `src/renderer/src/components/notes/NotesSidebar.tsx`
- `src/renderer/src/components/notes/NotesEditor.tsx`
- `src/renderer/src/components/notes/NotesToolbar.tsx`
- `src/renderer/src/components/notes/editor/*`

### Main / IPC / Types

- `src/main/services/database/DatabaseService.ts`
- `src/main/services/notes/NoteService.ts`
- `src/main/services/notes/index.ts`
- `src/main/ipc/channels.ts`
- `src/main/ipc/handlers/notes.ts`
- `src/main/ipc/index.ts`
- `src/preload/index.ts`
- `src/types/electron.d.ts`

### Docs

- `docs/plans/notes-feature-plan-2026-04-03.md`
- `docs/references/ipc-contract.md`
- 如涉及架构边界变化：`docs/architecture/doiy-target-architecture.md`

---

## 实施建议顺序

1. 先完成 Tiptap 参考调研，明确：
   - 直接集成 vs 借鉴实现
2. 设计 notes 数据表和 IPC
3. 搭建 `useNotesStore`
4. 接入 `NotesPage + NotesSidebar`
5. 封装 `NotesEditor + NotesToolbar`
6. 接入知识库“添加笔记”入口
7. 补充文档与 IPC 合约

---

## 验证项

### 结构与交互

- 点击侧边栏 `笔记` 进入真实 Notes 页面
- 左侧笔记侧栏能展示全部笔记并切换当前项
- 创建 / 删除 / 编辑笔记正常
- 自动保存状态清晰可见

### 编辑器

- 工具栏支持基础格式命令
- 输入 `# `、`- `、`1. `、`> ` 等可自动转对应结构
- 编辑区整体更接近所见即所得，而不是纯源码框

### Markdown

- 从 Markdown 初始化能正确恢复常见结构
- 保存导出 Markdown 时结构尽量不丢失
- 标题、列表、任务列表、引用、代码块、链接等 round-trip 基本稳定

### 知识库联动

- 知识库可创建关联笔记
- 创建后可跳转或打开对应笔记
- Notes 仍保持独立域，不出现文件管理语义

### 主题

- 明暗模式正常
- 与当前 Doiy 主题一致
- 编辑区、侧栏、工具栏风格统一

---

## 结论

这次调研后的核心结论是：

- **Notes 应独立于知识库实现**
- **知识库只保留“添加笔记”联动能力**
- **编辑器目标已经从“Markdown 源码编辑”转向“更接近 Notion / Craft 的富文本 WYSIWYG”**
- **Tiptap 非常值得作为参考对象调研，甚至很可能是更高性价比的直接方案**
- **Markdown 在第一版就应作为核心兼容目标，而不是后补功能**

如果以“最快做出接近用户预期的结果”为优先，推荐优先参考并评估 Tiptap；如果最终确认不直接接入，也应尽量复用它在编辑器封装和交互上的成熟思路。