# Doiy 技术文档导航

本目录用于把 `PRD.md` 的产品需求，落到可执行的工程架构与开发规范。

## 文档清单

1. [Cherry Studio 架构借鉴分析](./cherry-studio-architecture-analysis.md)
   - 分析 Cherry Studio 的工程分层、模块组织、可借鉴能力和避坑点。

2. [Doiy 目标架构与模块设计](./doiy-target-architecture.md)
   - 给出当前项目到 MVP 的分层架构、目录建议、核心模块职责和里程碑。

3. [技术文档优化方案](./tech-doc-optimization-plan.md)
   - 说明现有文档缺口，并给出逐步补齐的文档体系与模板。

4. [重构实施记录与复盘（2026-03-29）](./refactor-summary-2026-03-29.md)
   - 记录 electron-vite 架构重构、IPC 统一协议、服务层拆分的具体改动与经验教训。

5. [首页开发实施记录（2026-03-31）](./homepage-dev-2026-03-31.md)
   - 记录 ShinyText 品牌标题、Lexical 输入框、icon-only 侧边栏、macOS vibrancy 透明化的实现过程。

6. [UI 改进与 Tailwind 迁移实施记录（2026-03-31）](./ui-tailwind-migration-2026-03-31.md)
   - 记录引入 Tailwind CSS v4、删除全部独立 CSS 文件、代码质量优化的过程与关键决策。

7. [Notes 编辑器架构评审（2026-04-03）](./notes-editor-architecture-review-2026-04-03.md)
   - 对照 tiptap 架构评估当前 Notes 编辑器分层与扩展能力，并给出演进建议。

## 建议阅读顺序

1. 先读 `PRD.md`（产品范围和验收口径）
2. 再读 `cherry-studio-architecture-analysis.md`（借鉴依据）
3. 再读 `doiy-target-architecture.md`（工程落地设计）
4. 按时间顺序阅读实施记录，了解各阶段演进：
   - `refactor-summary-2026-03-29.md`
   - `homepage-dev-2026-03-31.md`
   - `ui-tailwind-migration-2026-03-31.md`
5. 参考 `guides/development.md` 了解当前开发环境与样式规范

## 与当前代码对应关系

```
src/
  main/index.ts               # 主进程入口
  preload/index.ts            # contextBridge 桥接
  renderer/
    index.html                # 渲染层入口（含 Google Fonts）
    src/
      App.tsx                 # 主界面：topbar + sidebar + workspace
      styles.css              # 全局 CSS（精简版，仅保留 token / drag / 伪元素 / keyframes）
      components/
        home/HomePage.tsx     # 首页
        home/ChatInput.tsx    # Lexical 输入框
        ui/ShinyText/         # 闪光文字动画
  types/electron.d.ts         # window.workbench 类型声明
```

下一阶段建议按「对话消息流 → Engine Manager → SQLite 持久化」顺序推进。
