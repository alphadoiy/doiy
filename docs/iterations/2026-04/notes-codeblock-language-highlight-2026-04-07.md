# Notes Code Block 语言高亮与语言菜单优化（2026-04-07）

## 背景

当前 Notes 编辑器仅具备基础代码块能力（工具栏创建、```+空格创建），缺少：

- 语法高亮的稳定链路（编辑态与只读态统一）
- 代码语言自动检测
- Notion 风格的代码块语言切换 UI

同时，项目已统一使用 Lexical JSON 存储，因此本次优化保持存储模型不变，在 Lexical 节点体系内完成增强。

## 变更摘要

1. 统一高亮插件链路（Lexical 单通道）
   - 新增 `NotesCodeHighlightPlugin`，内部使用 `registerCodeHighlighting(editor, PrismTokenizer)`
   - 编辑态 `NotesEditorShell` 挂载高亮插件
   - 只读态 `NoteViewer` 同步挂载高亮插件，保证展示一致

2. 新增共享语言定义与归一逻辑
   - 新增 `src/shared/editor/code-languages.ts`
   - 提供语言选项、常用语言优先排序、别名归一（如 `js -> javascript`, `yml -> yaml`）
   - 提供 `normalizeCodeLanguage` / `getCodeLanguageLabel`

3. 扩展 editor context/commands
   - `toolbarState` 增加：
     - `isInCodeBlock`
     - `currentCodeLanguage`
     - `activeCodeBlockKey`
   - commands 增加：
     - `setCodeBlockLanguage(language)`
     - `clearCodeBlockLanguage()`
   - 创建代码块时默认 language 设为 `null`，使自动检测可接管

4. 自动语言检测
   - 新增 `CodeLanguageAutoDetectPlugin`
   - 使用 `highlight.js` 的 `highlightAuto` 做检测（仅检测，不参与渲染）
   - 触发约束：仅在当前位于 code block 且 language 为空时
   - 性能保护：`400ms debounce`、最小长度 `24`、采样上限 `5000` 字符
   - 检测结果经归一后回写 `CodeNode.language`

5. 代码块语言菜单（Notion 风格）
   - 新增 `CodeBlockLanguageMenuPlugin`
   - 在激活 code block 顶部左侧显示语言按钮
   - 点击弹出可滚动下拉：`Auto Detect` + 常用语言 + 全量语言
   - 交互支持：outside click 关闭、Esc 关闭

6. 主题样式适配
   - 在 `styles.css` 新增 code language trigger/menu/item/divider 样式
   - 样式复用现有 token：`--kb-menu-bg`、`--kb-menu-border`、`--kb-hover`、`--kb-active`、`--on-surface*`

## 主要修改文件

- `package.json`
- `src/shared/editor/code-languages.ts`
- `src/renderer/src/components/notes/editor/features.ts`
- `src/renderer/src/components/notes/editor/context.ts`
- `src/renderer/src/components/notes/editor/commands.ts`
- `src/renderer/src/components/notes/editor/NotesEditorShell.tsx`
- `src/renderer/src/components/notes/editor/CodeHighlightPlugin.tsx`
- `src/renderer/src/components/notes/editor/CodeLanguageAutoDetectPlugin.tsx`
- `src/renderer/src/components/notes/editor/CodeBlockLanguageMenuPlugin.tsx`
- `src/renderer/src/components/document-viewer/NoteViewer.tsx`
- `src/renderer/src/styles.css`

## 验证

- `pnpm -s exec tsc --noEmit --pretty false` 通过
- `pnpm -s build` 通过
