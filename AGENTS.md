# Doiy Agent Guide

## 项目风格

Doiy 使用克制的黑白主题。所有新增 UI 默认以黑、白、灰和透明度层级建立视觉层次，避免依赖彩色装饰。

### 颜色规则

1. 禁止使用紫色相关颜色：不要使用 `purple`、`violet`、`indigo`、`fuchsia`、`magenta`，也不要引入紫蓝渐变、紫色发光、紫色 focus ring 或紫色状态标签。
2. 主色、强调色、选中态、focus ring、拖拽态、链接态优先使用现有 token：`--kb-accent`、`--ui-accent`、`--ui-focus`、`--on-surface`、`--on-surface-variant`、`--kb-hover`、`--kb-active`。
3. 新增颜色必须先判断是否能由黑白灰 token、`color-mix()`、透明度或边框粗细表达；不能为了区分类型随意增加彩色 tag。
4. 语义状态色仅用于错误、警告、成功等明确反馈，面积要小，不能成为页面主视觉。
5. 禁止使用紫色或紫蓝色作为代码高亮、批注、聊天气泡、知识库卡片、设置页按钮、loader、图标容器或占位缩略图的默认色。

### 视觉方向

- 明亮模式：温和白底、细灰边、黑色文字，使用低透明黑色叠层表达 hover、active、selected。
- 暗色模式：深灰/近黑底、低透明白色叠层、柔和白色文字，使用白色或浅灰表达 accent。
- 组件应依赖对比度、间距、边框、层级和动效表达状态，而不是依赖彩色装饰。
- 卡片、按钮、输入框和弹层保持安静、工具化、可扫描；避免营销式渐变、发光边框和大面积装饰色。

## 实现约定

1. Tailwind class 中不要写 `purple-*`、`violet-*`、`indigo-*`、`fuchsia-*`、`magenta-*`、`from-purple-*`、`to-indigo-*` 等色彩 utility。
2. CSS 中不要新增紫色 hex/rgb/hsl/oklch 色值；如需强调，用 `var(--kb-accent)` 或 `var(--on-surface)` 派生。
3. 组件内联样式优先引用 CSS 变量，避免散落不可复用的硬编码颜色。
4. 修改主题 token 后，要用 `rg` 检查紫色关键词和常见旧色值是否回流。
