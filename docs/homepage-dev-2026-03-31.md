# Doiy 首页开发实施记录（2026-03-31）

## 1. 本轮做了什么

1. 包管理器从 npm 切换为 pnpm：
   - 创建 `.npmrc`，配置 `onlyBuiltDependencies` 允许 electron/esbuild 构建
   - 在 `package.json` 中配置 `pnpm.onlyBuiltDependencies`

2. 新增首页（HomePage）：
   - 品牌标题 "DOIY" 使用 Caveat Brush 艺术字体 + ShinyText 闪光动画
   - 基于 Lexical 的富文本输入框，带工具栏（对话模式、模型选择、附件、发送）
   - 首页 tab 激活时全宽展示，隐藏右侧预览面板

3. 侧边栏改造为 icon-only 模式：
   - 移除展开/折叠功能，固定 52px 宽
   - 使用 Radix UI Tooltip 实现 hover 提示
   - 使用 framer-motion whileHover/whileTap 实现交互动画
   - 移除所有 border 分隔线

4. 全局透明 + macOS vibrancy：
   - Electron BrowserWindow 启用 `vibrancy: 'under-window'` + `transparent: true`
   - 所有面板（topbar、sidebar、center、right）背景设为 transparent
   - 输入框使用 `backdrop-filter: blur(20px)` 毛玻璃效果

5. 颜色主题优化：
   - 从冷蓝灰色调转为暖中性色调
   - 所有 hover/active 状态统一使用 `rgba(0,0,0,x)` 系列

## 2. 新增文件

```
src/renderer/src/components/
  home/
    HomePage.tsx          # 首页主组件
    ChatInput.tsx         # Lexical 输入框组件
    ChatInput.css         # 输入框样式
    home.css              # 首页样式
  ui/
    ShinyText/
      ShinyText.tsx       # react-bits ShinyText 组件（手动移植）
      ShinyText.css       # ShinyText 样式
.npmrc                    # pnpm 配置
```

## 3. 修改文件

- `package.json`：新增 lexical / @lexical/react / @radix-ui/react-tooltip 依赖，pnpm 配置
- `src/main/services/window/WindowService.ts`：启用 vibrancy + transparent
- `src/renderer/src/App.tsx`：集成 HomePage、icon-only 侧边栏、Tooltip
- `src/renderer/src/styles.css`：全局透明、暖色主题、tooltip 样式

## 4. 新增依赖

| 依赖 | 版本 | 用途 |
|------|------|------|
| lexical | ^0.42.0 | 富文本编辑器内核 |
| @lexical/react | ^0.42.0 | Lexical React 绑定 |
| @radix-ui/react-tooltip | ^1.2.8 | 侧边栏 tooltip 组件 |

## 5. 关键决策

1. ShinyText 手动移植而非 shadcn CLI 安装：shadcn CLI 不识别 electron-vite 项目框架。
2. 侧边栏永久 icon-only：参考 macOS 原生应用风格，减少视觉噪音。
3. 全局透明依托 Electron vibrancy：macOS 上使用系统级毛玻璃，非 macOS 回退到 `#f5f3f0`。

## 6. 下一步建议

1. 完成 Engine Manager（模型配置 UI + OpenAI 协议接入）
2. 对话消息流组件（Markdown 渲染 + 流式输出）
3. better-sqlite3 集成（会话持久化）
