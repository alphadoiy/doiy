# Notes 编辑器结构精简重构（UI 不变）

**日期**：2026-04-08

## 本次目标

在不改变 Notes editor UI 和交互行为的前提下，移除过度设计的间接层（自定义 React Context、feature 对象包装、bridge hook），将编辑器组件层重构为可维护、可扩展的结构，对齐 Lexical 生态最佳实践。

Store/Workflow 层（`useNotesStore`、`notesWorkflowMachine`）和 Shared 层（`config.ts`、`NotesCodeNode.ts`、`code-languages.ts`）不受影响。

## 问题诊断

重构前 `editor/` 目录含 13 文件 + 1 子目录，存在以下过度设计：

| 问题 | 文件 | 说明 |
|------|------|------|
| 无收益的间接层 | `features.ts` | 将插件包装进对象再在 Shell 中立即解构 |
| 偏离 Lexical 惯例的 Context | `context.ts` | 70 行 React Context（含 30 行 no-op 默认值），仅用于传递 toolbar state 和 commands |
| 工厂模式 + Context 三层传递 | `commands.ts` | `createNotesEditorCommands(editor)` → 15 方法对象 → Context → 消费方 |
| 过度抽象的 hook | `useNotesEditorBridge.ts` | 33 行，仅两个 `useCallback` |
| 不必要的子目录 | `plugins/` | `editor/` 已是插件目录，子目录仅含 3 文件 |

## 设计原则

1. **每个文件一个职责** — 不过度合并，也不过度拆分
2. **插件自包含** — 每个 Lexical plugin 独立管理自己的状态，不依赖自定义 Context
3. **共享逻辑以函数导出** — 非工厂模式，非对象包装；直接 `import { fn } from '...'` 即可使用
4. **Shell 是纯组合层** — 只负责 LexicalComposer 初始化 + 插件列表挂载
5. **符合 Lexical 生态惯例** — 与 Lexical Playground 组织方式对齐

## 主要改动

### 1) 新建 `editor-commands.ts`（替代 `commands.ts` 工厂模式）

将 `createNotesEditorCommands(editor)` 工厂拆为独立导出函数，每个函数接收 `editor` 参数：

```
formatBold(editor), formatHeading(editor, level), formatQuote(editor), ...
```

扩展方式：新增一个导出函数，Toolbar 或未来的 slash command / 浮动工具栏均可直接 import。

### 2) 新建 `toolbar-state.ts`（替代 `context.ts` + `ToolbarStatePlugin`）

合并为可复用 hook：

- `ToolbarState` 接口定义
- `getToolbarState(editor)` 纯函数
- `useToolbarState()` hook（内部 `useLexicalComposerContext` + `registerUpdateListener`）

消费方无需传递 Context，直接调用 hook 即可获取实时状态。

### 3) 新建 `code-block-utils.ts`（从 `commands.ts` 提取共享 helper）

code-block 语言操作被 `CodeLanguageAutoDetectPlugin` 和 `CodeBlockLanguageMenuPlugin` 共享：

- `$getCodeNodeFromSelection()`
- `setCodeBlockLanguageByKey(editor, key, language)`
- `clearCodeBlockLanguageByKey(editor, key)`

### 4) 精简 `NotesEditorShell.tsx`

- 直接 import 插件组件 + `notesEditorNodes` + `notesEditorTheme`
- 移除 `NotesEditorContext.Provider` 包装
- 移除 `toolbarState` state、`commands` memo、`features.ts` 解构
- Shell 回归纯组合层：初始化 config + 挂载插件列表

### 5) 重构 `NotesToolbar.tsx`

- `useToolbarState()` 获取实时状态
- `useLexicalComposerContext()` 获取 editor
- 按钮 onClick 直接调用 `editor-commands.ts` 导出的函数

### 6) 重构 `CodeLanguageAutoDetectPlugin.tsx` / `CodeBlockLanguageMenuPlugin.tsx`

- 改用 `useToolbarState()` / `useLexicalComposerContext()` 替代自定义 Context
- 改用 `code-block-utils.ts` 的 helper 操作代码块语言

### 7) 内联 `NotesEditor.tsx` bridge 回调

两个 `useCallback` 直接内联到 `NotesEditor.tsx`，删除 `useNotesEditorBridge.ts`。

### 8) 扁平化 `plugins/` 子目录

`InitialContentPlugin.tsx`、`CodeBlockBehaviorPlugins.tsx` 提升到 `editor/` 根目录。

### 9) 清理 `theme.ts`

删除 `notesEditorNodes` 的 re-export（Shell 直接 import `@/shared/editor/config`），仅保留 theme 对象。

### 10) 修复 `NoteViewer.tsx`

更新 import：从 `@/shared/editor/config` 直接引入 `notesEditorNodes`。

## 目录结构变化

```
Before (13 文件 + 1 子目录):              After (10 文件，扁平):
editor/                                   editor/
  NotesEditorShell.tsx                      NotesEditorShell.tsx  (精简)
  commands.ts                               editor-commands.ts    (独立函数)
  context.ts                                toolbar-state.ts      (类型 + hook)
  features.ts                               code-block-utils.ts   (共享 helper)
  theme.ts                                  theme.ts              (仅 theme 对象)
  useNotesEditorBridge.ts                   CodeHighlightPlugin.tsx
  CodeHighlightPlugin.tsx                   CodeLanguageAutoDetectPlugin.tsx
  CodeLanguageAutoDetectPlugin.tsx          CodeBlockLanguageMenuPlugin.tsx
  CodeBlockLanguageMenuPlugin.tsx           InitialContentPlugin.tsx
  plugins/                                  CodeBlockBehaviorPlugins.tsx
    InitialContentPlugin.tsx
    ToolbarStatePlugin.tsx
    CodeBlockBehaviorPlugins.tsx
```

## 删除的文件

- `editor/context.ts` — 被 `toolbar-state.ts` 替代
- `editor/features.ts` — 直接 import 替代
- `editor/commands.ts` — 被 `editor-commands.ts` + `code-block-utils.ts` 替代
- `editor/useNotesEditorBridge.ts` — 内联到 `NotesEditor.tsx`
- `editor/plugins/ToolbarStatePlugin.tsx` — 吸收进 `useToolbarState()` hook
- `editor/plugins/` 子目录整体移除

## 扩展性

| 扩展场景 | 操作 |
|---------|------|
| 添加新格式化操作 | `editor-commands.ts` 加一个函数 + Toolbar 加一个按钮 |
| 添加浮动工具栏 / Slash 命令 | import `editor-commands` + `useToolbarState` 复用 |
| 添加新编辑器插件 | 新建 Plugin 组件 + Shell 加一行 JSX |
| 修改 toolbar state | 只改 `toolbar-state.ts`，所有消费方自动获取 |
| 修改主题 | 只改 `theme.ts` |
| 添加新 code-block 操作 | `code-block-utils.ts` 加一个函数 |

## 回归检查

1. 文本格式化（加粗/斜体/删除线/行内代码）功能正常且 toolbar 高亮同步
2. 标题/列表/引用/代码块 block-level 格式化正常
3. 撤销/重做正常
4. 代码块语言自动检测、手动选择、复制代码功能正常
5. 代码高亮渲染正常
6. ` ``` ` + 空格创建代码块快捷键正常
7. 自动保存状态指示（未保存 → 保存中 → 已保存）正常
8. 切换笔记前自动保存正常
9. 笔记标题编辑正常
10. NoteViewer（知识库中的笔记只读预览）正常
