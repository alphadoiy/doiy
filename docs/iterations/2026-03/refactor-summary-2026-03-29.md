# Doiy 重构实施记录与复盘（2026-03-29）

## 1. 本轮做了什么

1. 构建链路改为 `electron-vite`：
- `dev`: `electron-vite dev`
- `build`: `electron-vite build`
- `start`: `electron-vite preview`

2. 工程结构重构为三层：
- Main: `src/main/*`
- Preload: `src/preload/*`
- Renderer: `src/renderer/*`

3. 主进程按服务化拆分：
- `src/main/services/window/*`
- `src/main/services/preferences/*`
- `src/main/services/tabs/*`
- `src/main/ipc/handlers/*`

4. IPC 统一返回结构：
- `ok/data/error`
- 失败统一错误码（如 `WINDOW_NOT_READY`、`INVALID_PAYLOAD`、`TAB_PROTECTED`）

5. `window.workbench` 类型声明独立沉淀：
- `src/types/electron.d.ts`

6. 文档体系完善：
- 架构分析、目标架构、IPC 契约、开发指南、复盘文档已建立并互相引用。

## 2. 实现了什么

1. 项目从原型级脚手架升级为可扩展架构。
2. 渲染层入口符合 `electron-vite` 规范：
- `src/renderer/index.html`
- `src/renderer/src/main.tsx`
- `src/renderer/src/App.tsx`
- `src/renderer/src/styles.css`

3. 主进程与渲染进程通信具备统一协议语义，前端调用方可明确区分成功/失败。
4. 新增能力可以沿 `service -> handler -> preload -> renderer` 路径持续扩展。

## 3. 关键问题与修复

1. 问题：`index.html file is not found in /src/renderer directory`
- 原因：`electron-vite` 默认 renderer root 期望 `src/renderer`。
- 修复：创建 `src/renderer/index.html` 并迁移 renderer 代码到 `src/renderer/src/*`。

2. 问题：`build.rollupOptions.input option is required`
- 原因：renderer 入口未在配置中显式声明。
- 修复：`electron.vite.config.ts` 中设置：
  - `renderer.root = 'src/renderer'`
  - `renderer.build.rollupOptions.input = 'index.html'`

3. 问题：`npm ERESOLVE`（vite 与 electron-vite peer 冲突）
- 原因：`electron-vite@3.1.0` 不支持 `vite@7`。
- 修复：将 `vite` 降为 `^6.0.0`。

## 4. 当前限制

1. 当前执行环境缺少 `node/npm`，无法在代理环境内跑完整验证。
2. `package-lock.json` 需要在本地执行 `npm install` 后更新。

## 5. 学到的教训

1. 要先对齐工具约定目录，再改业务代码。
- `electron-vite` 的 `src/renderer` 约定属于硬约束，偏离会直接阻断启动。

2. IPC 契约要在重构早期统一。
- 否则调用方会出现多套返回风格，后续改动成本陡增。

3. 借鉴大项目应复制“原则”，不是复制“体量”。
- Cherry Studio 可借鉴的是分层、服务化、契约化，而不是全量模块规模。

4. 文档要和代码同批更新。
- 否则团队会沿旧路径继续开发，造成二次返工。

## 6. 下一步建议

1. 本地执行并验证：
- `npm install`
- `npm run dev`
- `npm run build`

2. 在同一模式下继续扩展 `model` / `knowledge` 领域服务与 IPC。
3. 为新增 IPC 增加 schema 校验与统一错误码文档化流程。

## 7. 构建一致性检查结果

1. 当前唯一构建系统：`electron-vite`。
2. 运行脚本已收敛，无 `wait-on + electron .` 等旧链路。
3. 入口约定已统一：
- main: `src/main/index.ts`
- preload: `src/preload/index.ts`
- renderer: `src/renderer/index.html`
4. 历史产物目录已清理：`dist/`、`dist-electron/`。
5. `.gitignore` 已加入构建产物忽略规则，避免双轨回流。
