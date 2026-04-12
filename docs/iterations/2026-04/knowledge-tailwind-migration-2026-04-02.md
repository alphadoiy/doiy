# Knowledge CSS → Tailwind 迁移记录（2026-04-02）

本次根据 `docs/archive/superseded/css-to-tailwind-migration-plan.md` 对知识库页面进行 Tailwind 迁移，覆盖如下组件：

- `KnowledgeModal.tsx`
- `KnowledgeCard.tsx`
- `KnowledgeGrid.tsx`
- `KnowledgeTreeContextMenu.tsx`
- `KnowledgeToolbar.tsx`
- `KnowledgeTree.tsx`
- `KnowledgePage.tsx`

## 主要变更

1. 将上述组件内可表达为 utility 的样式全部内联到 `className`。
2. `KnowledgePage` 样式入口由 `knowledge.css` 切换为 `knowledge-minimal.css`。
3. 为避免依赖旧 CSS 选择器，卡片增加 `data-kb-card="true"`，网格空白区域右键判断同步改为该 data 属性。
4. 保留到 `knowledge-minimal.css` 的样式仅包括：
   - `::-webkit-scrollbar` 样式（tree/grid）
   - `@keyframes tree-expand` / `menu-in` / `spin`
   - 父子 hover 显示逻辑（`.kb-tree-section:hover .kb-tree-add-btn` 等）
   - 搜索框相邻选择器（`.kb-search-input.expanded + .kb-search-icon`）

## 结果

知识库主界面已按迁移计划完成核心组件 Tailwind 化，保留 CSS 缩减到“Tailwind 无法表达”的最小集合，符合项目样式规范约束。

## 验证

- 构建命令：`pnpm build`
- 结果：通过
