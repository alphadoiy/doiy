# Code Block 末字符删除 Bug 修复（2026-05-08）

## 现象

在笔记编辑器的 code block 中输入内容后，用 Backspace 逐字删除，当只剩最后一个字符时：

1. 按 Backspace 无法删除该字符，字符被保留
2. 光标位于行首，但后续输入的字符不可见
3. 光标会随输入移动，但字符需要等待较长时间才显示（实际上永远不会显示）

## 根因

ProseMirror 的 `baseKeymap` 中 Backspace 绑定为 `chainCommands(deleteSelection, joinBackward, selectNodeBackward)`，这些命令只处理选区删除和块级合并，**不处理行内字符删除**。行内字符删除依赖浏览器原生 contentEditable 行为 + MutationObserver 回传给 ProseMirror。

CodeBlockView 的 DOM 结构为：

```
<pre>                                 (dom)
  <div contenteditable="false">    (toolbar overlay)
  <code>...</code>                 (contentDOM — 编辑区)
  <div contenteditable="false">    (highlight overlay)
</pre>
```

当浏览器原生 Backspace 删除 `<code>` 中的最后一个字符时，`<code>` 变为空节点。浏览器在复杂 contentEditable 结构中会将 DOM 变更（childList mutation）提升到 `<pre>` 层级，而非保留在 `<code>` 内部。

原来的 `ignoreMutation` 实现只放行 `contentDOM.contains(mutation.target)` 为 true 的 mutation，因此 `<pre>` 上的 mutation 被全部忽略。ProseMirror 无法感知删除，重新渲染旧状态（恢复被删字符），同时浏览器光标已脱离 `<code>` 进入 highlight overlay，导致后续输入全部进入 overlay DOM 并被忽略。

## 修复

在 `CodeBlockView.ignoreMutation` 中增加一行，允许 `mutation.target === this.dom` 的 mutation 通过：

```ts
ignoreMutation(mutation: { type: string; target: Node }): boolean {
  if (this.contentDOM.contains(mutation.target)) return false
  if (mutation.target === this.dom) return false   // ← 新增
  return true
}
```

当 `<pre>` 自身发生结构性 mutation 时，ProseMirror 会重新解析 `contentDOM` 的内容，正确同步为空 code block，光标也能正常保留在 `<code>` 中。

## 影响范围

- 仅影响 `CodeBlockView`（`src/renderer/src/components/notes/editor/nodeviews/CodeBlockView.ts`）
- 不影响其他 nodeView、编辑器插件或 store 逻辑
