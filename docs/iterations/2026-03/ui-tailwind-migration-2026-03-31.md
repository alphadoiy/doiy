# Doiy UI 改进与 Tailwind 迁移实施记录（2026-03-31）

## 1. 本轮做了什么

### 1.1 UI 细节改进

1. 首页 Tab 标签前加 Home 图标：
   - 使用 `lucide-react` 的 `Home` 图标（`size=13, strokeWidth=1.8`）
   - `opacity-75` 弱化图标，作为辅助标识而非视觉焦点
   - `shrink-0` 防止 tab 宽度收窄时图标被压缩

2. 标签页间距调整：
   - `.tabs` 容器 `gap` 从 `1px` 调整为 `4px`，增加标签之间的呼吸感

### 1.2 Tailwind CSS 引入

完整迁移到 Tailwind CSS v4，尽量将样式直接写在 JSX className 中，方便在 DevTools 中选中元素即可看到完整样式描述，无需再跳转 CSS 文件反查。

**安装的新依赖：**

| 依赖 | 版本 | 用途 |
|------|------|------|
| tailwindcss | ^4.2.2 | CSS 工具类框架 |
| @tailwindcss/vite | ^4.2.2 | Tailwind v4 Vite 插件 |

**配置变更：**

- `electron.vite.config.ts`：在 renderer 的 `plugins` 数组中加入 `tailwindcss()`
- `src/renderer/index.html`：Google Fonts 从 CSS `@import url()` 移到 HTML `<link>` 标签（避免与 `@import "tailwindcss"` 的 CSS 规范冲突）
- `src/renderer/src/styles.css`：顶部加入 `@import "tailwindcss"`

**已删除的 CSS 文件：**

```
src/renderer/src/components/home/home.css
src/renderer/src/components/home/ChatInput.css
src/renderer/src/components/ui/ShinyText/ShinyText.css
```

**`styles.css` 精简结果：**

从 413 行缩减至 89 行，只保留 4 类真正无法用 Tailwind 表达的内容：

| 保留内容 | 原因 |
|---|---|
| CSS 变量（`--on-surface` 等设计 token） | 需在 JS（framer-motion）和 CSS 中同时读取 |
| `.drag` / `.no-drag` | `-webkit-app-region` 无对应 Tailwind utility |
| `.tab + .tab::before` 分隔线 | 相邻兄弟选择器 + 伪元素，无法内联 |
| `@keyframes tooltip-in` | Radix Tooltip 入场动画关键帧 |

### 1.3 代码质量优化

**`App.tsx`：**

| 问题 | 解决方式 |
|---|---|
| `[...primary, ...secondary]` 在 memo 里每次展开 | 提到模块级常量 `allSidebarItems` |
| `tabs.find()` 在 memo 和 JSX 中执行两次 | 合并为一个 `activeTab` memo，`activeTabId = activeTab?.id` |
| `activateTab` 对已激活 tab 仍发 IPC | 加 `if (id === activeTabId) return` 短路保护 |
| `renderSidebarItem` 每次渲染重建 | 包裹 `useCallback([activeSidebarItem, sidebarColors])` |
| 三个红绿灯按钮重复 200 字符的 className | 提取模块级常量 `TRAFFIC_LIGHT_CLS` |
| `pr-3` 在三元表达式两侧重复 | 提出来写一次，只让 `pl-*` 随 isMac 变化 |
| `gap-0` / `bg-transparent` 是 CSS 默认值 | 删除冗余声明 |
| `{!isMac ? (...) : null}` | 改为更惯用的 `{!isMac && (...)}` |

**`ChatInput.tsx`：**

| 问题 | 解决方式 |
|---|---|
| `handleChange` 是空函数，`OnChangePlugin` 没有实际作用 | 整体删除，移除 `EditorState` 类型 import |
| `initialConfig` 每次渲染重新构建对象 | 提到组件外成为模块级常量（仅依赖模块级 `theme`/`onError`） |
| 三个 chip 按钮重复整段巨长 className | 提取 `CHIP_CLS` / `CHIP_ICON_CLS` 常量 |
| `@` 按钮用 `!px-0` 强制覆盖 `px-3` | 改为专用 `CHIP_ICON_CLS`，从根本上不含 `px-3` |

## 2. 修改文件汇总

```
修改：
  electron.vite.config.ts          # 添加 tailwindcss() 插件
  package.json                     # 新增 tailwindcss / @tailwindcss/vite devDependencies
  pnpm-lock.yaml                   # 锁文件同步
  src/renderer/index.html          # Google Fonts 迁移为 <link> 标签
  src/renderer/src/styles.css      # 精简为 89 行，加 @import "tailwindcss"
  src/renderer/src/App.tsx         # 全量 Tailwind 类 + 逻辑优化
  src/renderer/src/components/home/HomePage.tsx     # 全量 Tailwind 类
  src/renderer/src/components/home/ChatInput.tsx    # 全量 Tailwind 类 + 删除空 OnChangePlugin
  src/renderer/src/components/ui/ShinyText/ShinyText.tsx  # 移除 CSS import

删除：
  src/renderer/src/components/home/home.css
  src/renderer/src/components/home/ChatInput.css
  src/renderer/src/components/ui/ShinyText/ShinyText.css
```

## 3. 关键决策

1. **选用 Tailwind v4 而非 v3**：项目使用 Vite 6，`@tailwindcss/vite` 原生支持，无需 PostCSS 配置，零 `tailwind.config.js`。

2. **CSS 变量保留在 `styles.css` 而非迁入 `@theme`**：设计 token 需在 framer-motion 的 JS `animate` 属性中读取（`sidebarColors` 对象），CSS 变量可以被 `getComputedStyle` 获取；若迁入 `@theme` 成为纯 Tailwind token，则 JS 侧无法直接使用。

3. **Tab 分隔线保留 CSS 实现**：`.tab + .tab::before` 依赖 CSS 相邻兄弟选择器，Tailwind 没有对应的 utility，且在 JSX 中插入额外 DOM 节点会干扰 tab 数量逻辑，故保留在 CSS。

4. **`electron.vite.config.ts` 类型错误规避**：`@tailwindcss/vite` 内部携带独立版本的 Vite 类型定义，与 electron-vite 使用的 Vite 类型版本产生 TypeScript 冲突，用 `tailwindcss() as any` 绕过，运行时完全正常。

## 4. 下一步建议

1. 对话消息流组件：Markdown 渲染 + 流式输出 UI
2. Engine Manager：模型配置 UI + OpenAI 协议接入
3. `ChatInput` 接入 Lexical 文本提取（当前 `handleSubmit` 传空字符串为 stub）
4. `better-sqlite3` 集成，会话持久化