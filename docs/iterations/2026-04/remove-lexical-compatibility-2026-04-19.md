# 移除 Lexical 相关与兼容逻辑

日期：2026-04-19

## 变更范围

1. 笔记内容解析层移除 Lexical 识别分支
   - 文件：`src/shared/editor/config.ts`
   - 删除 `isLexicalEditorStateJson`
   - `NoteContentParseErrorCode` 仅保留 `INVALID_JSON`

2. `note_write` 工具移除 Lexical 兼容判断
   - 文件：`src/main/services/agent/tools/noteWriteTool.ts`
   - JSON 内容校验仅接受 ProseMirror doc JSON，其他 JSON 直接报错

3. 检索命名去 Lexical 化（保留功能不变）
   - `LexicalSearchService` → `FtsSearchService`
   - `searchLexicalChunks` → `searchFtsChunks`
   - `lexicalScore` → `ftsScore`
   - 同步更新调用方：`HybridSearchService`、`retrieval/index.ts`

## 结果

- 代码中不再包含 Lexical 依赖、兼容分支与相关命名残留。
- 检索链路语义统一为 FTS 术语，更准确反映实现。
