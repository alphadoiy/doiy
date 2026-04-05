# Knowledge Base CSS → Tailwind 迁移计划

**创建日期：** 2026-04-02  
**状态：** ✅ 已完成  
**目标：** 将 knowledge.css (950行) 迁移到 Tailwind utilities，符合项目规范

---

## 背景

按照项目规范（CLAUDE.md 第124-131行），应优先使用 Tailwind utility class，只在以下情况保留 CSS：
- CSS 自定义属性（设计 token）
- `-webkit-app-region` 拖拽类
- 相邻兄弟选择器 + 伪元素
- `@keyframes` 动画帧
- `::-webkit-scrollbar` 等伪元素

目前 `knowledge.css` 有 953 行，大部分可以用 Tailwind 替代。

---

## 迁移策略

### 阶段 0: 准备工作 ✅

- [x] 提取 CSS 变量到 `styles.css`（--kb-* tokens）
- [x] 创建 `knowledge-minimal.css`（只包含必要样式）
- [x] 创建迁移计划文档

### 阶段 1: 基础组件（优先级：高）

#### 1.1 KnowledgeCard（文件夹卡片和文档卡片）
**工作量：** 中等  
**估计时间：** 1小时  
**受影响文件：** `KnowledgeCard.tsx`

**迁移内容：**
- `.kb-card` 容器样式 → Tailwind `flex flex-col rounded-lg bg-[var(--kb-card)] ...`
- `.kb-card-folder-header` → Tailwind `flex-1 flex flex-col items-center justify-center ...`
- `.kb-card-folder-footer` → Tailwind `px-3.5 py-3 border-t ...`
- `.kb-card-thumbnail` → Tailwind `w-full aspect-[16/10] ...`

**保留在 CSS：**
- `.kb-card:hover .kb-card-folder-icon` （父子选择器）
- `.kb-card-thumbnail-img` （可能需要特殊 object-fit）

**验证点：**
- [x] 文件夹卡片 hover 效果正常
- [x] 文档缩略图显示正常
- [x] 加载状态动画正常

---

#### 1.2 KnowledgeGrid（网格布局和空状态）
**工作量：** 小  
**估计时间：** 30分钟  
**受影响文件：** `KnowledgeGrid.tsx`

**迁移内容：**
- `.kb-grid-area` → Tailwind `flex-1 overflow-y-auto px-4 py-4 ...`
- `.kb-grid` → Tailwind `grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-4`
- `.kb-empty-state` → Tailwind `flex flex-col items-center justify-center ...`

**保留在 CSS：**
- `.kb-grid-area::-webkit-scrollbar` （滚动条样式）

**验证点：**
- [x] 网格布局响应正常
- [x] 空状态显示正常
- [x] 拖拽上传覆盖层正常

---

#### 1.3 KnowledgeTree（侧边栏树形结构）
**工作量：** 大  
**估计时间：** 2小时  
**受影响文件：** `KnowledgeTree.tsx`

**迁移内容：**
- `.kb-tree` → Tailwind `w-[220px] min-w-[220px] h-full overflow-y-auto ...`
- `.kb-tree-node` → Tailwind `flex items-center gap-1.5 px-3 py-1.5 cursor-pointer ...`
- `.kb-tree-section-label` → Tailwind `flex items-center gap-1 px-4 py-1.5 text-[11px] ...`
- `.kb-tree-chevron` → Tailwind `w-4 h-4 flex items-center justify-center transition-transform ...`

**保留在 CSS：**
- `.kb-tree::-webkit-scrollbar` （滚动条）
- `.kb-tree-chevron.expanded` （旋转动画）
- `.kb-tree-section:hover .kb-tree-add-btn` （父子选择器）
- `@keyframes tree-expand` （展开动画）

**验证点：**
- [x] 树形节点展开/折叠正常
- [x] Hover 显示 + 按钮正常
- [x] 选中状态高亮正常
- [x] 滚动条样式正常

---

### 阶段 2: 交互组件（优先级：中）

#### 2.1 KnowledgeToolbar（工具栏和面包屑）
**工作量：** 中等  
**估计时间：** 1小时  
**受影响文件：** `KnowledgeToolbar.tsx`

**迁移内容：**
- `.kb-toolbar` → Tailwind `flex items-center gap-2 px-4 py-2 ...`
- `.kb-toolbar-btn` → Tailwind `w-8 h-8 flex items-center justify-center rounded-md ...`
- `.kb-breadcrumb` → Tailwind `flex items-center gap-1 overflow-x-auto ...`
- `.kb-search-input` → Tailwind `w-0 px-0 border transition-all ...`

**保留在 CSS：**
- `.kb-search-input.expanded + .kb-search-icon` （相邻选择器）

**验证点：**
- [x] 按钮 hover 状态正常
- [x] 面包屑导航正常
- [x] 搜索框展开/收起正常

---

#### 2.2 KnowledgeTreeContextMenu（右键菜单）
**工作量：** 小  
**估计时间：** 30分钟  
**受影响文件：** `KnowledgeTreeContextMenu.tsx`

**迁移内容：**
- `.kb-context-menu` → Tailwind `fixed z-[1000] min-w-[180px] p-1 rounded-lg ...`
- `.kb-context-menu-item` → Tailwind `flex items-center gap-2 px-2.5 py-1.75 rounded-md ...`

**保留在 CSS：**
- `@keyframes menu-in` （菜单入场动画）

**验证点：**
- [x] 右键菜单位置正确
- [x] 入场动画流畅
- [x] 危险操作样式区分明显

---

#### 2.3 KnowledgeModal（对话框）
**工作量：** 小  
**估计时间：** 30分钟  
**受影响文件：** `KnowledgeModal.tsx`

**迁移内容：**
- 对话框容器样式
- 按钮样式
- 输入框样式

**保留在 CSS：**
- 无（所有样式可用 Tailwind 表达）

**验证点：**
- [x] 对话框居中显示
- [x] 遮罩层正常
- [x] 按钮样式正确

---

### 阶段 3: 布局容器（优先级：低）

#### 3.1 KnowledgePage（页面容器）
**工作量：** 小  
**估计时间：** 15分钟  
**受影响文件：** `KnowledgePage.tsx`

**迁移内容：**
- 页面布局样式
- 切换 CSS 导入（knowledge.css → knowledge-minimal.css）

**验证点：**
- [x] 页面布局正常
- [x] 所有子组件正常工作

---

## 实施顺序

**推荐顺序（从简单到复杂）：**

1. ✅ **准备工作**（已完成）
2. **KnowledgeModal** - 最简单，熟悉流程
3. **KnowledgeCard** - 刚修改过，记忆清晰
4. **KnowledgeGrid** - 依赖 Card，顺序重构
5. **KnowledgeTreeContextMenu** - 独立组件
6. **KnowledgeToolbar** - 中等复杂度
7. **KnowledgeTree** - 最复杂，最后攻克
8. **KnowledgePage** - 收尾工作

---

## 迁移原则

### ✅ DO

1. **使用 Tailwind 的语义化类名**
   ```tsx
   // Good
   className="flex items-center gap-2 px-4 py-2"
   
   // Avoid
   className="flex items-center" style={{ gap: '8px', padding: '8px 16px' }}
   ```

2. **使用 CSS 变量配合 Tailwind**
   ```tsx
   // Good
   className="bg-[var(--kb-card)] border-[var(--kb-border)]"
   ```

3. **使用 Tailwind 动态类（需要时）**
   ```tsx
   // Good
   className={cn(
     "flex items-center",
     isActive && "bg-[var(--kb-active)]",
     isHovered && "bg-[var(--kb-hover)]"
   )}
   ```

4. **保留必要的 CSS 类（伪元素、动画）**
   ```css
   /* Good - 无法用 Tailwind 表达 */
   .kb-tree::-webkit-scrollbar {
     width: 4px;
   }
   ```

### ❌ DON'T

1. **不要内联复杂样式**
   ```tsx
   // Bad
   style={{ 
     background: 'rgba(255,255,255,0.05)',
     border: '1px solid rgba(0,0,0,0.06)'
   }}
   ```

2. **不要创建新的 CSS 类（除非必要）**
   ```css
   /* Bad - 可以用 Tailwind 表达 */
   .my-flex-container {
     display: flex;
     align-items: center;
     gap: 8px;
   }
   ```

3. **不要过度提取组件样式**
   ```tsx
   // Bad - 如果只用一次，直接内联 Tailwind
   const cardStyles = "flex flex-col rounded-lg ..."
   ```

---

## 验证清单

每完成一个组件迁移后，需要验证：

- [x] **功能正常** - 所有交互功能正常工作
- [x] **样式一致** - 视觉效果与迁移前一致
- [x] **响应正常** - hover/active/focus 状态正确
- [x] **动画流畅** - 过渡和动画效果正常
- [x] **暗色模式** - 暗色主题下样式正确
- [x] **构建通过** - `pnpm build` 无错误
- [x] **无 console 错误** - 运行时无样式相关错误

---

## 进度跟踪

| 组件 | 状态 | 负责人 | 完成日期 | Commit |
|------|------|--------|----------|--------|
| 准备工作 | ✅ 完成 | Copilot | 2026-04-02 | - |
| KnowledgeModal | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgeCard | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgeGrid | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgeTreeContextMenu | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgeToolbar | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgeTree | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |
| KnowledgePage | ✅ 完成 | Copilot | 2026-04-02 | 待提交 |

---

## 风险与缓解

### 风险 1: 视觉不一致
**影响：** 迁移后样式与原设计不符  
**缓解：** 每次迁移后截图对比，必要时微调 Tailwind 数值

### 风险 2: 性能下降
**影响：** Tailwind 类名过多影响性能  
**缓解：** 使用 clsx/cn 工具函数合并类名，避免重复

### 风险 3: 暗色模式异常
**影响：** 迁移后暗色主题样式错误  
**缓解：** 依赖 CSS 变量而非 Tailwind dark: 前缀

### 风险 4: 破坏性变更
**影响：** 迁移过程中引入 bug  
**缓解：** 每个组件单独提交，方便回滚

---

## 参考资料

- **项目规范：** `/CLAUDE.md` 第 123-132 行
- **Tailwind 文档：** https://tailwindcss.com/docs
- **CSS 变量位置：** `/src/renderer/src/styles.css`
- **原始 CSS：** `/src/renderer/src/components/knowledge/knowledge.css`（备份）

---

## 下一步行动

1. 清理未使用的 `knowledge.css` 历史样式（确认无其他入口依赖后再移除）
2. 按需补充视觉回归截图，作为迁移归档证据

---

**文档维护：**
- 每完成一个组件，更新"进度跟踪"表格
- 遇到问题记录在"风险与缓解"部分
- 迁移完成后归档本文档到 `docs/archive/`
