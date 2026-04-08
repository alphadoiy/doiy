# Notes 编辑器 plugin 化与 code block 行为收敛

**日期**：2026-04-08

## 本次变更

围绕 Notes 编辑器中 code block 行为难以排查的问题，将原本散落在 `NotesEditorShell.tsx` 内的编辑器行为逻辑收敛为独立 Lexical plugin，并让 shell 回归为组合层。

本次新增/调整：

- 新增 `InitialContentPlugin`
  - 负责初始 Lexical JSON hydration
- 新增 `ToolbarStatePlugin`
  - 负责监听 editor update 并同步 toolbarState
- 新增 `CodeBlockMarkdownShortcutPlugin`
  - 负责 ` ``` + 空格` 转 code block
- 新增 `CodeBlockNormalizationPlugin`
  - 负责拍扁嵌套 `CodeNode`
- 新增 `CodeBlockEnterBehaviorPlugin`
  - 负责在 code block 内按 Enter 时直接跳出代码块
- 调整 `features.ts`
  - 明确区分 built-in plugins 与 notes 自定义 behavior plugins
- 精简 `NotesEditorShell.tsx`
  - 移除内联 editor behavior `useEffect`
  - 改为集中挂载插件

## 背景原因

之前 code block 的输入/退出行为同时受到以下多层链路影响：

- Lexical 默认 `KEY_ENTER_COMMAND`
- Lexical `INSERT_PARAGRAPH_COMMAND`
- `CodeNode.insertNewAfter()` 的默认实现
- `NotesEditorShell.tsx` 内联自定义 command / transform
- `MarkdownShortcutPlugin`

这导致 Enter 相关问题很难判断究竟是：
- 浏览器输入事件
- Lexical 默认行为
- 还是本地自定义逻辑
中的哪一层出了问题。

将其 plugin 化后，后续定位会更集中：
- code fence 输入问题 → `CodeBlockMarkdownShortcutPlugin`
- 结构异常问题 → `CodeBlockNormalizationPlugin`
- Enter 退出问题 → `CodeBlockEnterBehaviorPlugin`

## 当前仍未扩展化但已识别的后续候选

本次没有继续扩大范围，以下能力仍保留现状，但后续可以继续 extension/plugin 化：

1. toolbar item 渲染从静态按钮改为 capability registry
2. markdown transformer 与 notes 自定义快捷输入统一成同一层注册协议
3. editor → store/workflow 的桥接逻辑进一步抽象

## 结果

当前 notes editor 结构更接近“壳层 + plugin 组合”的组织方式，后续继续增加 code block 或 markdown 行为时，不需要再把逻辑堆回 `NotesEditorShell.tsx`。
