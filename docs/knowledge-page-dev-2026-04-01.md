# 知识库页面开发记录（2026-04-01）

## 1. 本轮做了什么

1. 新增知识库（Knowledge Base）页面：
   - 文件管理器风格的双栏布局：左侧树形目录 + 右侧卡片网格
   - 完全手写实现，未使用第三方文件管理器库
   - 当侧边栏选中"知识库"且非首页 tab 时激活

2. 左侧树形目录（KnowledgeTree）：
   - 递归渲染层级文件夹/文件节点
   - 展开/折叠动画，选中高亮
   - 分组标签（个人知识库、共享知识库）
   - "我创建的"节点旁显示"+"创建按钮

3. 顶部工具栏（KnowledgeToolbar）：
   - ←→ 前进/后退导航，维护历史栈
   - 面包屑路径显示，可点击逐级跳转
   - 可展开搜索框（Escape 关闭）
   - 网格/列表视图切换、上传按钮

4. 卡片网格（KnowledgeGrid + KnowledgeCard）：
   - CSS Grid 自适应列数（minmax 172px）
   - 文档卡片：伪随机缩略图线条 + 标签徽章（网址/笔记/PDF/文档）+ 页数
   - 文件夹卡片：Folder 图标 + 子项计数
   - 双击文件夹可导航进入
   - Hover 上浮 + 阴影动效

5. 右键上下文菜单：
   - 空白区域右键：新建文件夹、上传文件
   - 卡片右键：打开、重命名、删除
   - 自动关闭（点击外部/滚动/调整窗口）
   - macOS 风格毛玻璃背景 + 淡入动画

6. 底部聊天输入栏（浮动毛玻璃）：
   - 基于共享 `RichInput` 组件 (Lexical)
   - `backdrop-filter: blur(24px)` 毛玻璃效果
   - `position: absolute` 悬浮于网格底部
   - 对话模式 / DS 快速 切换（工具栏插槽）
   - 附件、工具按钮 + 发送按钮

7. 共享 RichInput 组件（基于 Lexical）：
   - 支持 `minHeight` / `maxHeight` 高度范围配置
   - `fontSize`、`paddingX/Top/Bottom` 内边距可调
   - `autoFocus` 自动聚焦
   - `onSubmit(text)` Enter 提交（Shift+Enter 换行）
   - IME 输入法兼容（`isComposing` 检测）
   - `toolbarLeft` / `toolbarRight` 工具栏插槽
   - `SubmitBridgePlugin` 读取并清空编辑器文本
   - `useMemo` 稳定 `initialConfig` 避免 Lexical 重挂载
   - 首页 ChatInput 和知识库聊天栏共用

8. 顶栏拖拽修复：
   - `<header>` 从 `no-drag` 改为 `drag`
   - 修复 `.no-drag *` CSS 级联覆盖导致窗口无法拖拽的问题

9. Tab 动画优化（用户手动改进）：
   - 使用 framer-motion layoutId 实现活跃 tab 背景滑动动画
   - Tab 关闭按钮改用 lucide X 图标 + hover/tap 动效

## 2. 新增文件

```
src/renderer/src/components/
  ui/
    RichInput.tsx            # 共享 Lexical 富文本输入组件（可配置高度/样式/工具栏）
  knowledge/
    knowledgeData.ts         # 类型定义 + 层级 mock 数据 + 工具函数
    knowledge.css            # 完整样式（树/工具栏/卡片/菜单/聊天栏 + dark/light 变量）
    KnowledgeTree.tsx        # 左侧树形目录组件
    KnowledgeToolbar.tsx     # 顶部工具栏组件
    KnowledgeCard.tsx        # 文档/文件夹卡片组件
    KnowledgeGrid.tsx        # 网格视图 + 右键菜单组件
    KnowledgePage.tsx        # 主布局容器（树 + 工具栏 + 网格 + 聊天）
```

## 3. 修改文件

- `src/renderer/src/App.tsx`：
  - 集成 KnowledgePage，知识库激活时替换整个内容区域
  - `<header>` 从 `no-drag` 改为 `drag` 修复窗口拖拽
  - Tab 动画增强（layoutId + motion.div/button）
- `src/renderer/src/styles.css`：
  - 新增 RichInput 组件基础样式（editor / content / placeholder / toolbar）
- `src/renderer/src/components/home/ChatInput.tsx`：
  - 重构为使用共享 RichInput 组件，保留 Lexical 支持未来 @mention

## 4. 关键技术决策

1. **全量手写**而非使用开源文件管理器库：虚拟知识库场景不需要真实 FS API，自定义实现可完全控制 UI/UX。
2. **导航历史使用 ref 镜像模式**：`historyRef` + `indexRef` 镜像 state，让 `navigateTo`/`goBack`/`goForward` 回调的 deps 为空数组，彻底避免闭包陷阱。
3. **`canCreate` 直接放在 `KnowledgeNode` 接口**：避免 `as` 类型断言，保持类型安全。
4. **CSS 自定义属性隔离**：知识库页面使用 `--kb-*` 前缀避免与全局 token 冲突。
5. **RichInput 基于 Lexical**：保留富文本能力，未来可扩展 @mention、图片粘贴等功能。
6. **状态管理规范**：当前使用 `useState` + `useRef`；后续引入 `zustand` 管理全局状态，复杂状态机使用 `xstate`。

## 5. 数据结构

```typescript
KnowledgeNode {
  id, name, type: 'folder' | 'file',
  children?, tag?, pageInfo?, hue?, canCreate?
}

TreeSection {
  id, label, children: KnowledgeNode[]
}
```

工具函数：`buildNodeMap`（扁平化查找表）、`findPathToNode`（DFS 路径查找）、`getTagColor/getTagIcon`

## 6. RichInput 配置对比

| 配置项 | 首页 | 知识库 |
|--------|------|--------|
| minHeight | 60px | 32px |
| maxHeight | 200px | 120px |
| fontSize | 15px | 13px |
| paddingX | 24px | 14px |
| autoFocus | ✅ | ❌ |
| toolbarLeft | chip 按钮 + @ | 模式按钮 |
| toolbarRight | 附件 + 发送 | 附件 + 工具 + 发送 |

## 7. 下一步建议

1. 引入 `zustand` 管理全局状态（tab、sidebar、知识库当前路径等）
2. 接入真实数据源（本地 SQLite / 远程 API）替换 mock 数据
3. 实现文件夹创建、重命名、删除的真实操作
4. 文件上传功能（Electron dialog + 文件存储）
5. 列表视图模式（viewMode 已预留，Grid 组件需扩展）
6. 文档预览面板（点击卡片展示详情）
7. RichInput 扩展：@mention 插件、图片粘贴、Markdown 快捷键
