# Wiki 预览 Wikilink 跳转支持（2026-05-01）

## 背景

Wiki `index.md` 使用 `[[slug]]` 记法组织页面索引，但渲染层此前仅启用 `remark-gfm`，导致 `[[iframe-communication]]` 这类链接无法点击跳转。

## 实现

1. 渲染链路引入 `remark-wiki-link`，并与 `remark-gfm` 组合为统一插件配置。
2. 新增 `components/markdown/wiki-links.ts`：
   - 统一 `wikiRemarkPlugins`
   - 解析 `href` 为 Wiki slug（支持 `wiki:slug` / `/wiki/slug`）
3. 聊天与知识查询面板改造：
   - `chat-markdown.tsx` 改为工厂函数 `createChatMarkdownComponents`
   - 在 `MessageBubble`、`KnowledgeQueryPanel` 中注入 `onOpenWikiLink`
   - 点击 wikilink 调用 `useTabStore.openWikiFilePreviewTab(slug, title)`
4. 文档 Markdown 预览改造：
   - `MarkdownViewer` 使用同一插件
   - 链接命中 wikilink 时改为内部跳转到 Wiki 预览 Tab

## 结果

- `[[iframe-communication]]` 等 wikilink 在预览中可直接打开对应 Wiki 页面。
- 外部链接行为保持不变（新窗口打开）。
