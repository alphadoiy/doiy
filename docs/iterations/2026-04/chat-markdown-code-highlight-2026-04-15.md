# Chat Markdown 代码块高亮（2026-04-15）

## 需求

对 AI 回复中的 Markdown 代码块增加语法高亮。

## 实现

1. 在 `chat-markdown.tsx` 中接入 `highlight.js/lib/common`。  
2. 对 fenced code block（含语言标记或多行代码）进行高亮渲染，输出 `hljs` token。  
3. 行内代码仍保持原有样式，不走高亮。  
4. 在 `styles.css` 新增 `.chat-code-block .hljs*` 的明暗主题 token 样式。

## 变更文件

- `src/renderer/src/components/chat/chat-markdown.tsx`
- `src/renderer/src/styles.css`
