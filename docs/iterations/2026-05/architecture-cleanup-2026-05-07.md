# 架构清理与重复逻辑收敛（2026-05-07）

## 背景

本轮审计发现项目主干边界基本健康，但若干跨模块能力开始重复散落：

- Web URL 提取、Twitter/X 判断、网页文档命名分别出现在 Knowledge、Parsing、Thumbnail 链路。
- PDF 加载与 standard fonts 配置分别出现在 PDF 文本解析和缩略图生成链路。
- Renderer 多个 store 各自维护 IPC error message helper。
- `shared/ipc.ts` 与 `preload/index.ts` 仍存在大量手写 API 映射，后续新增 IPC 通道时维护成本较高。

## 已落地

1. 新增 `src/main/services/web/urlUtils.ts`
   - 统一 `extractFirstAbsoluteUrl`
   - 统一 `isTwitterUrl`
   - 统一 `normalizeHttpUrl`
   - 统一网页文档文件名生成逻辑

2. 新增 `src/main/services/pdf/PdfDocumentLoader.ts`
   - 集中管理 `pdfjs-dist/legacy/build/pdf.mjs` 动态加载
   - 集中管理 `standardFontDataUrl` 发现逻辑
   - `PdfParser` 与 `ThumbnailService` 复用同一 PDF 打开入口

3. 新增 `src/renderer/src/store/apiResult.ts`
   - 统一 `getErrorMessage`
   - 统一 `getCaughtErrorMessage`
   - `useChatStore`、`useRuntimeStore`、`useSettingsStore`、`useNotesStore` 改为复用公共 helper

4. 新增 `src/main/services/agent/AgentJobStarter.ts`
   - Retrieval / Wiki 调度链路不再动态 import `../agent`
   - Agent 初始化时注入 job starter，关闭时清空
   - 消除生产构建中 “同一模块动态/静态混用导入” 的 chunk 警告来源

## 保持不变

- IPC 通道名称和 payload/response shape 未变。
- Web 链接导入仍保留当前 placeholder + 异步 ingest 行为。
- PDF 文本解析和 PDF 缩略图仍使用 `pdfjs-dist` legacy build。
- Renderer store 的公开 selector/action API 未变。
- Agent job 的队列、幂等和调度语义未变，仅调整调度入口依赖方向。

## 后续建议

1. 拆分 `src/shared/ipc.ts`
   - 按域拆为 `shared/ipc/window.ts`、`knowledge.ts`、`chat.ts` 等。
   - `WorkbenchApi` 保留组合类型，避免 renderer 调用点大改。

2. 生成或表驱动 `src/preload/index.ts`
   - 用 descriptor 表统一 `ipcRenderer.invoke(channel, payload)` 与 `ipcRenderer.on(channel)` 的包装。
   - 减少新增 IPC 时需要同步修改的手写样板。

3. 拆分 `useKnowledgeActionsStore`
   - 建议拆为 navigation、document mutations、wiki files、pipeline events 四组 actions。
   - 保留 façade，降低组件迁移成本。

4. 引入架构守门工具
   - `dependency-cruiser` 或 `madge`：检查环依赖。
   - `knip`：检查未使用导出。
   - `vitest`：优先覆盖 URL utils、PDF loader mock、stream reducer、pipeline status merge。
