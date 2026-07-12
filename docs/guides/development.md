# 开发指南

版本：v0.3
更新时间：2026-03-31

## 环境要求

1. Node.js（建议与当前项目锁定版本保持一致）
2. pnpm（项目已从 npm 迁移至 pnpm）
3. macOS（当前优先平台）

## 本地启动

```bash
pnpm install
pnpm run dev
```

说明：

- `electron-vite dev` 会同时拉起 main / preload / renderer 三层开发服务
- 渲染层默认 dev server 为 Vite 注入的 Electron 渲染地址（无需手工 `wait-on`）
- 应用启动时会检查并准备项目自己的 Python venv：`.doiy/runtime/venvs/default`
- 系统 Python 仅用于首次创建项目 venv，不会作为开发态 Python runtime 执行环境
- Python 顶层依赖声明在 `scripts/python/requirements.in`，运行时安装使用完全锁定的 `scripts/python/requirements.txt`
- 修改 Python 依赖后需要重新生成锁定文件；内容指纹变化时，应用会在下次启动时重建 venv
- 开发态 Python 的 venv、pip cache、pycache、user base 和临时文件统一写入 `.doiy/runtime/`，不会修改用户级 Python 环境或缓存

## Python runtime 发布准备

开发态允许使用系统 Python 创建项目本地 venv。发布准备只依赖 Node.js 和下载后的内置 Python；生产态不会回退用户机器上的 Python，也不会在启动时访问包索引：

1. 一次性准备并校验当前平台资源：

```bash
pnpm run runtime:prepare
```

该命令会下载经过 SHA-256 校验的 standalone Python、使用内置 Python 为目标平台生成离线 wheels，并校验资源完整性。Python 和 wheelhouse 与清单一致时会直接复用。也可以单独执行：

```bash
pnpm run runtime:python
pnpm run runtime:wheelhouse
pnpm run runtime:validate
```

2. 生成安装包：

```bash
pnpm run package
```

打包时，electron-builder 会通过 `extraResources` 将 Python、wheels 和脚本复制到应用的 `Resources/runtime/` 与 `Resources/scripts/`。

standalone Python 的固定版本、下载地址和 SHA-256 位于 `scripts/python/runtime-manifest.json`。更新版本时需要同步更新 manifest，并在各目标平台重新生成 wheelhouse。

当前目录命名约定：

```text
darwin-arm64
darwin-x64
win32-x64
linux-x64
```

生产态 venv 始终在 `{userData}/runtime/venvs/default` 中创建。安装包内的 Python 作为只读基础运行时，用户目录中的 venv 作为可删除、可重建缓存。

## 清理重启

```bash
pnpm run clean
pnpm run dev
```

## 生产构建

```bash
pnpm run build
pnpm run start
```

---

## 技术栈说明

### 样式：Tailwind CSS v4

项目使用 **Tailwind CSS v4**（`@tailwindcss/vite` 插件），样式直接写在 JSX className 中。

**核心原则：**

- 尽量将样式写在 JSX className 里，方便在 DevTools 中选中元素即可看到完整样式，无需跳转 CSS 文件
- 全局 CSS 文件（`styles.css`）只保留无法用 Tailwind 表达的内容

**`styles.css` 只保留 4 类规则：**

| 规则 | 原因 |
|---|---|
| CSS 变量（`--on-surface` 等设计 token） | 需在 JS（framer-motion animate）和 CSS 中同时读取 |
| `.drag` / `.no-drag` | `-webkit-app-region` 无对应 Tailwind utility |
| `.tab + .tab::before` 分隔线 | 相邻兄弟选择器 + 伪元素，无法内联 |
| `@keyframes tooltip-in` | Radix Tooltip 入场动画关键帧 |

**CSS 变量引用方式：**

```tsx
// 在 Tailwind 任意值中引用
className="text-[var(--on-surface)] bg-[var(--hover-bg)]"

// framer-motion animate 中直接用变量值（需读取 isDark 状态）
animate={{ color: isDark ? '#e8e4e0' : '#1a1a1a' }}
```

### 字体加载

Google Fonts 通过 `src/renderer/index.html` 的 `<link>` 标签加载，不在 CSS 中使用 `@import url()`。

---

## 目录说明（当前）

```
src/
  main/
    index.ts                        # 主进程入口
    ipc/                            # IPC handler 注册
    services/
      window/                       # 窗口控制 + 置顶状态
      preferences/                  # 偏好持久化
      tabs/                         # 标签页管理
  preload/
    index.ts                        # contextBridge 暴露 window.workbench
  renderer/
    index.html                      # 渲染层入口（含 Google Fonts link）
    src/
      main.tsx                      # React 挂载
      App.tsx                       # 主界面：topbar + sidebar + workspace
      styles.css                    # 全局 CSS（精简，见上文说明）
      components/
        home/
          HomePage.tsx              # 首页：品牌标题 + ChatInput
          ChatInput.tsx             # Lexical 富文本输入框 + 工具栏
        ui/
          ShinyText/
            ShinyText.tsx           # 闪光文字动画组件
  types/
    electron.d.ts                   # window.workbench 类型声明
```

---

## 调试建议

1. 先验证窗口控制功能：关闭 / 最小化 / 最大化
2. 再验证 Pin 状态持久化（重启后仍生效）
3. 验证 Tab 新建、切换、关闭逻辑
4. 首页 UI：确认 ShinyText 动画、ChatInput 输入框 focus 样式、毛玻璃效果

## IPC 调用约定

所有 IPC 返回统一结构（以 `docs/references/ipc-contract.md` 为准）：

```ts
{ ok: true,  data: T,    error: null }
{ ok: false, data: null, error: { code: string; message: string; details?: unknown } }
```

调用方始终先判断 `result.ok` 再读取 `result.data`，失败时优先使用 `result.error.code/message` 处理。
