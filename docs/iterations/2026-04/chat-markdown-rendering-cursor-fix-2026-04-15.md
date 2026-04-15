# Chat Markdown 渲染与流式光标修复（2026-04-15）

## 背景

对话流式输出中，光标总出现在下一行，未贴合文本末尾；同时需要确认 AI 回复的 Markdown 渲染方案。

## Markdown 渲染工具调研

| 方案 | 优点 | 风险/不足 | 结论 |
| --- | --- | --- | --- |
| `react-markdown` + `remark-gfm` | React 生态成熟；可通过 `components` 精细控制样式；支持 GFM（表格/任务列表）；与当前代码一致 | 默认不含代码高亮（可后续扩展） | **采用** |
| `markdown-it` + `dangerouslySetInnerHTML` | 渲染速度快；插件生态大 | 需自行做 XSS 清洗（通常需额外接 `DOMPurify`）；React 组件级样式控制弱 | 不采用 |
| `marked` + `DOMPurify` | 实现直观；可快速接入 | 需要双库维护；定制化渲染复杂度高于 React 组件映射 | 不采用 |

## 本次实现

1. 继续使用既有 `react-markdown + remark-gfm` 作为 AI 消息 Markdown 渲染链路。  
2. 将流式光标从“消息容器伪元素”改为“Markdown 最后一个块元素末尾伪元素”，使光标跟随文本尾部。  
3. 对空文本流式阶段保留独立占位光标，避免首 token 到达前无反馈。

## 变更文件

- `src/renderer/src/components/chat/MessageBubble.tsx`
- `src/renderer/src/styles.css`
