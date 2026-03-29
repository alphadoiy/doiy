# 开发指南

版本：v0.1  
更新时间：2026-03-29

## 环境要求

1. Node.js（建议与当前项目锁定版本保持一致）
2. npm
3. macOS（当前优先平台）

## 本地启动

```bash
npm install
npm run dev
```

说明：

- `electron-vite dev` 会同时拉起 main/preload/renderer 三层开发服务
- 渲染层默认 dev server 为 Vite 注入的 Electron 渲染地址（无需手工 `wait-on`）

## 单一构建约定（参考 Cherry Studio）

1. 只使用 `electron-vite` 作为构建/开发入口。
2. Renderer 目录固定为 `src/renderer`，入口为 `src/renderer/index.html`。
3. 主进程与预加载入口固定为：
- `src/main/index.ts`
- `src/preload/index.ts`
4. 构建产物统一在 `out/`，历史目录 `dist/`、`dist-electron/` 禁止再作为运行入口。

快速自检：

```bash
npm run clean
npm run dev
```

## 生产运行

```bash
npm run build
npm run start
```

## 目录说明（当前）

- `src/main/index.ts`：主进程入口与 IPC handler
- `src/preload/index.ts`：bridge API
- `src/renderer/src/App.tsx`：主界面原型
- `src/renderer/src/styles.css`：样式

## 调试建议

1. 先验证窗口控制功能：关闭/最小化/最大化
2. 再验证 Pin 状态持久化（重启后仍生效）
3. 验证 Tab 新建、切换、关闭逻辑
