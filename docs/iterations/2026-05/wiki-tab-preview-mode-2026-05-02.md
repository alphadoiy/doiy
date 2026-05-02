# Wiki Tab 预览模式切换（2026-05-02）

## 背景

Wiki 页面 Tab 之前使用 `MarkdownEditorPage` + ProseMirror 编辑器渲染源码内容，`[[slug]]` 不会走 ReactMarkdown 渲染链路，因此无法体现 `remark-wiki-link` 的跳转能力。

## 改动

1. 将 Wiki Tab 页面从“编辑模式”切换为“预览模式”：
   - `MarkdownPreviewPage` 不再加载/维护 PM JSON 草稿与自动保存逻辑。
   - 改为仅读取 `readWikiFile(slug)` 返回的 markdown 文本并展示。
2. 页面主体改用 `MarkdownViewer` 渲染 markdown。
   - 统一走 ReactMarkdown 渲染链路。
   - `[[slug]]` 由已接入的 wikilink 逻辑解析并支持内部跳转。
   - wikilink 的 `href` 使用 `/wiki/<slug>`（避免自定义协议被 ReactMarkdown URL 过滤清空）。
   - `pageResolver` 与 slug 解析统一按连字符规范（`my-page`），避免下划线 slug（`my_page`）导致的“页面不存在”误判。
3. 适配跳转到新页面：
   - 当 wikilink 指向的 slug 尚不存在时，不自动创建文件。
   - 页面顶部显示错误提示，引导用户先创建对应页面。

## 结果

- 打开 `index.md` 时，`[[iframe-communication]]` 等 wikilink 在 Wiki Tab 内可直接点击跳转。
- `[[new-page]]` 这类尚不存在页面会显示“页面不存在”提示，不会自动落地新文件。
- Wiki Tab 当前为只读预览，不再在该页面进行编辑与自动保存。
