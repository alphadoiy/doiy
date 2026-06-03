# Code Quality Tooling

本仓库使用轻量的本地工具链守住 TypeScript/Electron 项目的基础质量线，同时保留更严格的冗余和循环依赖审计命令，方便逐步清理历史问题。

## 提交前检查

- `pnpm lint`: ESLint flat config，检查 TypeScript、React Hooks、React Refresh 和常见 JS 问题。当前配置允许历史 warning 存在，但 error 会阻塞。
- `pnpm typecheck`: TypeScript 严格类型检查。
- `.husky/pre-commit`: 提交前自动运行 `pnpm lint` 和 `pnpm typecheck`。

## 冗余和依赖审计

- `pnpm lint:dead`: 使用 Knip 检查未使用文件、依赖、导出和类型。当前会暴露现存历史问题，因此不放入 pre-commit。
- `pnpm lint:dead:report`: 同样运行 Knip，但总是退出 0，适合本地巡检和 CI 先收集报告。

当前 Knip 已识别的高价值清理目标：

- 可能未使用文件：`src/renderer/src/components/wiki/MarkdownEditorShell.tsx`
- 可能未使用依赖：`pino-pretty`
- 可能未使用 devDependency：`tailwindcss`
- 多个 store selector、runtime helper 和 shared IPC 类型导出可能已经不再被引用

## 循环依赖审计

- `pnpm lint:cycles`: 使用 Madge 扫描 `src` 下 TS/TSX 循环依赖，发现循环时退出非 0。
- `pnpm lint:cycles:report`: 同样输出循环依赖，但总是退出 0，适合先做基线观察。
- `pnpm lint:all`: 运行 ESLint、typecheck、循环依赖报告和 Knip 报告，适合日常本地全量巡检。
- `pnpm lint:strict`: 运行同一组检查，但 Knip/Madge 发现历史问题时会失败，适合清理基线后接入 CI。

当前 Madge 已识别的循环依赖基线：

- agent tools -> wiki services -> wiki agent engine
- agent orchestrator -> query engine -> runtime -> tools -> wiki query service
- agent orchestrator -> query task pipeline -> chat pipelines
- ai edit store -> editor ai suggestions

## 渐进收敛原则

1. 新代码优先做到 `pnpm lint` 和 `pnpm typecheck` 无 error。
2. 修复旧 warning 时按模块分批提交，避免格式化和行为改动混在一起。
3. Knip 报告的依赖删除前必须确认运行时加载、Electron builder、Vite 插件和 package manager peer dependency。
4. Madge 循环依赖优先从 barrel export 和跨 service index 依赖入手。
