# Code Quality Tooling

本仓库使用轻量的本地工具链守住 TypeScript/Electron 项目的基础质量线，并提供严格的冗余和循环依赖审计命令，方便在本地和 CI 中发现退化。

## 提交前检查

- `pnpm lint`: ESLint flat config，检查 TypeScript、React Hooks、React Refresh 和常见 JS 问题。
- `pnpm typecheck`: TypeScript 严格类型检查。
- `.husky/pre-commit`: 提交前自动运行 `pnpm lint` 和 `pnpm typecheck`。

## 冗余和依赖审计

- `pnpm lint:dead`: 使用 Knip 检查未使用文件、依赖、导出和类型。
- `pnpm lint:dead:report`: 同样运行 Knip，但总是退出 0，适合本地巡检和 CI 先收集报告。

当前 Knip 配置说明：

- `tailwindcss` 通过 `src/renderer/src/styles.css` 的 `@import "tailwindcss"` 加载，Knip 无法从 TS/JS 入口识别，因此在 `knip.ts` 中作为 false positive 保留。

## 循环依赖审计

- `pnpm lint:cycles`: 使用 Madge 扫描 `src` 下 TS/TSX 循环依赖，发现循环时退出非 0。
- `pnpm lint:cycles:report`: 同样输出循环依赖，但总是退出 0，适合先做基线观察。
- `pnpm lint:all`: 运行 ESLint、typecheck、循环依赖报告和 Knip 报告，适合日常本地全量巡检。
- `pnpm lint:strict`: 运行同一组检查，并在 ESLint、typecheck、Knip 或 Madge 发现问题时失败。

当前 Madge 基线为 0 个循环依赖。

## 渐进收敛原则

1. 新代码优先做到 `pnpm lint:strict` 通过。
2. 修复 warning 或冗余时按模块分批提交，避免格式化和行为改动混在一起。
3. Knip 报告的依赖删除前必须确认运行时加载、Electron builder、Vite 插件和 package manager peer dependency。
4. Madge 循环依赖优先从 barrel export 和跨 service index 依赖入手。
