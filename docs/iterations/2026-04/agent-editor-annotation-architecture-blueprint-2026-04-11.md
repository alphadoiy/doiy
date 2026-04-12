# Agent Editor 批注系统完整架构蓝图（Lexical Node-First）

**日期**：2026-04-11  
**状态**：🟡 设计提案（未实施）
**目标**：以长期可维护、可扩展为优先，构建可演进的 Agent Editor 批注与审阅底座。

---

## 1. 设计原则

1. **编辑期锚定依赖 Lexical 树，不自研字符串坐标平移算法**
   - 主锚点：`@lexical/mark`（annotationId）
   - 通过 Lexical 事务与树更新自动处理大部分位置迁移

2. **锚点双层建模**
   - 运行时锚点（Lexical Mark）用于交互与实时定位
   - 持久化锚点（selector bundle）用于迁移、导入、修复、审计

3. **协议版本化与可迁移**
   - 锚点结构、重锚定算法、事件协议均带 `version`
   - 允许未来升级而不破坏历史数据

4. **主链路最小复杂度，修复链路可增强**
   - 正常编辑流不做昂贵重锚定
   - 仅在导入/迁移/恢复场景触发 Reanchor Engine

5. **分层清晰**
   - Renderer 只经 store action 调 IPC
   - Main 负责数据一致性、重锚定、审计记录

---

## 2. 总体架构

### 2.1 运行时分层

1. **Editor Anchor Layer（Lexical Plugin）**
   - 负责创建/更新/清理 annotation mark
   - 输出选区与锚点映射信息给 store

2. **Annotation Domain Store（zustand）**
   - 维护线程、状态、UI 联动
   - 封装所有 `window.workbench.annotations.*` 调用

3. **Main Annotation Service**
   - CRUD、状态流转、权限与约束校验
   - 锚点快照写入与恢复

4. **Reanchor Engine（Main 独立模块）**
   - 非主链路：导入/迁移/恢复时执行
   - 输出 `relocated/orphaned + confidence + reason`

5. **Audit/Event Log**
   - 记录关键状态变化与算法决策

### 2.2 与现有模块关系

- Notes 编辑器 Shell：`src/renderer/src/components/notes/editor/NotesEditorShell.tsx`
- 共享 editor 配置：`src/shared/editor/config.ts`
- IPC 合同：`src/shared/ipc.ts`
- IPC 通道：`src/main/ipc/channels.ts`
- IPC 注册：`src/main/ipc/index.ts`
- DB migration：`src/main/services/database/DatabaseService.ts`

---

## 3. 数据模型（SQLite，建议 V7）

> 目标：保证线程语义、锚点语义、历史可追溯相互独立。

### 3.1 annotations

```sql
CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  status TEXT NOT NULL,                  -- attached | relocated | orphaned | resolved
  anchor_version INTEGER NOT NULL,       -- 当前 anchor payload schema 版本
  anchor_payload_json TEXT NOT NULL,     -- 运行时快照 + selector bundle
  confidence REAL,                       -- 重锚定置信度（0~1）
  created_by TEXT,                       -- user/system/importer
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  resolved_at INTEGER,
  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_annotations_note_updated ON annotations(note_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_annotations_note_status ON annotations(note_id, status);
```

### 3.2 annotation_comments

```sql
CREATE TABLE IF NOT EXISTS annotation_comments (
  id TEXT PRIMARY KEY,
  annotation_id TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_annotation_comments_annotation_created
  ON annotation_comments(annotation_id, created_at ASC);
```

### 3.3 annotation_events（建议）

```sql
CREATE TABLE IF NOT EXISTS annotation_events (
  id TEXT PRIMARY KEY,
  annotation_id TEXT NOT NULL,
  event_type TEXT NOT NULL,              -- created|relocated|orphaned|resolved|reopened|comment_added|comment_deleted
  event_payload_json TEXT,
  actor TEXT,                            -- user/system/migration/reanchor-engine
  created_at INTEGER NOT NULL,
  FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_annotation_events_annotation_created
  ON annotation_events(annotation_id, created_at ASC);
```

---

## 4. 锚点结构（版本化）

### 4.1 AnchorPayloadV1（推荐）

```ts
interface AnchorPayloadV1 {
  version: 1

  // 运行时主锚点（Lexical）
  runtime: {
    markIds: string[]              // annotation 绑定的 lexical mark id 列表
    noteRevision?: number          // 可选：创建时文档修订号
  }

  // 持久化恢复锚点（selector bundle）
  selectors: {
    textQuote?: {
      exact: string
      prefix?: string
      suffix?: string
    }
    textPosition?: {
      start: number
      end: number
      basis: 'normalized-plain-text-v1'
    }
    nodePath?: {
      startPath: number[]
      startOffset: number
      endPath: number[]
      endOffset: number
    }
  }

  // 元信息
  metadata: {
    createdFrom: 'selection' | 'import' | 'migration'
    resolverVersion?: number
    lastResolvedAt?: number
    lastResolveReason?: string
  }
}
```

### 4.2 约束

1. 运行时编辑流以 `runtime.markIds` 为第一定位来源。
2. `selectors` 仅作为恢复/迁移兜底，不参与每次输入事件处理。
3. 所有 `selectors` 采用固定 normalize 规则（必须记录 `basis`）。

---

## 5. 生命周期状态机

### 5.1 AnnotationStatus

```ts
type AnnotationStatus =
  | 'attached'    // 正常挂载于文档
  | 'relocated'   // 经重锚定恢复到新位置
  | 'orphaned'    // 无法定位
  | 'resolved'    // 业务上已解决（可保留定位）
```

### 5.2 关键迁移

- `create` -> `attached`
- `editing-loss` + recover success -> `relocated`
- `editing-loss` + recover fail -> `orphaned`
- `resolve` -> `resolved`
- `reopen` from `resolved` -> `attached | relocated | orphaned`（取决于当前位置）

---

## 6. IPC 合同（Annotations 域）

> 返回统一遵循 `IpcResponse<T>`。

### 6.1 请求/响应

1. `annotations:list-for-note`
   - request: `{ noteId: string }`
   - response: `{ annotations: AnnotationThread[] }`

2. `annotations:create-from-selection`
   - request:
     ```ts
     {
       noteId: string
       draftComment?: string
       anchor: AnchorPayloadV1
     }
     ```
   - response: `{ annotation: AnnotationThread }`

3. `annotations:add-comment`
   - request: `{ annotationId: string; body: string }`
   - response: `{ comment: AnnotationComment }`

4. `annotations:update-status`
   - request: `{ annotationId: string; status: 'resolved' | 'attached' }`
   - response: `{ annotation: AnnotationThread }`

5. `annotations:delete-comment`
   - request: `{ annotationId: string; commentId: string }`
   - response: `{ success: boolean; commentId: string }`

6. `annotations:reanchor-note`（维护入口）
   - request: `{ noteId: string; strategy?: 'runtime-first-v1' }`
   - response:
     ```ts
     {
       updated: number
       orphaned: number
       relocated: number
     }
     ```

### 6.2 事件推送（Main -> Renderer）

1. `annotations:status-changed`
2. `annotations:comment-appended`
3. `annotations:anchor-relocated`

> 事件封套建议复用 agent stream 文档中的 versioned envelope 设计思想，保证扩展一致性。

---

## 7. Renderer 侧实现分层

### 7.1 插件拆分

1. `AnnotationAnchorPlugin`
   - 负责 mark 应用、读取、定位

2. `AnnotationInteractionPlugin`
   - hover/click/select 行为
   - 与 Selection Toolbar 协作

3. `AnnotationSyncPlugin`
   - editor 事件 -> store action
   - store 状态 -> editor 高亮更新

### 7.2 Store 拆分

`useAnnotationsStore.ts`：

- state
  - `threadsByNoteId`
  - `activeAnnotationId`
  - `isSyncing`
  - `lastReanchorSummary`

- actions
  - `loadThreads(noteId)`
  - `createFromSelection(noteId, anchor, draftComment?)`
  - `addComment(annotationId, body)`
  - `resolve(annotationId)` / `reopen(annotationId)`
  - `requestReanchor(noteId)`

> UI 组件禁止直接调用 `window.workbench.*`，统一走 store action。

---

## 8. Reanchor Engine 设计（仅非主链路）

### 8.1 策略管线（runtime-first-v1）

1. **Mark 直连**：根据 `runtime.markIds` 恢复（命中即结束）
2. **NodePath 恢复**：基于结构路径恢复
3. **TextQuote exact**：`exact` 全文匹配
4. **TextQuote + context**：`exact + prefix/suffix` 候选评分
5. **TextPosition fallback**：仅在文本基准一致时使用
6. **失败**：标记 `orphaned`

### 8.2 输出结构

```ts
interface ReanchorResult {
  status: 'attached' | 'relocated' | 'orphaned'
  confidence: number
  reason: string
  nextAnchor: AnchorPayloadV1
}
```

### 8.3 触发时机

- 外部导入历史批注
- 版本迁移（anchor_version 升级）
- 用户手动“修复本笔记批注”

> 不在日常输入事件中自动全量执行，避免性能与复杂度负担。

---

## 9. 可测试性与回归策略

### 9.1 单元测试

- Anchor payload schema 校验与版本转换
- Reanchor pipeline 每个步骤的命中/冲突/失败分支
- 状态机流转（attached/relocated/orphaned/resolved）

### 9.2 集成测试

- 创建批注 -> 编辑文档 -> 定位仍可用
- 删除被批注文本 -> orphaned
- 导入历史批注 -> 触发 reanchor -> relocated/orphaned

### 9.3 E2E（关键路径）

- Selection Toolbar 创建评论
- 侧栏线程与文中高亮双向定位
- resolve/reopen 行为与渲染一致

---

## 10. 演进路线（维护优先）

### Phase 1：基础设施

- 引入 `@lexical/mark`
- DB V7（annotations/comments/events）
- IPC 合同与 types/preload bridge

### Phase 2：核心交互

- Anchor/Interaction/Sync 三插件
- Sidebar 线程闭环
- 状态机 + 事件日志

### Phase 3：恢复能力

- Reanchor Engine v1
- 导入/迁移工具链
- 手动修复入口与诊断信息

### Phase 4：Agent Editor 融合

- AI suggestion 与 annotation 统一审阅入口
- 共享事件封套与操作审计
- 多视图/并发协同扩展

---

## 11. 与 TipTap 风格体验的对齐点

1. 选区即入口（评论 + AI）
2. 文中高亮与侧栏线程强联动
3. 变更后锚点尽量稳定，不强依赖字符偏移
4. 审阅态可解释（为什么 relocated/orphaned）

---

## 12. 需要先冻结的决策清单

1. `AnchorPayloadV1` 字段是否采用本文定义（含 selectors 三元组）
2. 是否在 V1 就引入 `annotation_events`
3. `resolved` 是否仍参与重锚定（建议：参与，但 UI 不主动高亮）
4. `reanchor-note` 是否允许自动后台触发（建议默认手动触发）
5. 是否在 Phase 1 同步引入 `noteRevision` 机制

---

## 13. 实施前检查

- `src/shared/editor/config.ts` 节点注册扩展评估
- `src/renderer/src/components/notes/editor/NotesEditorShell.tsx` 插件挂载顺序评审
- `src/shared/ipc.ts` + `src/preload/index.ts` + `src/main/ipc/channels.ts` 合同一致性
- `docs/references/ipc-contract.md` 与 `docs/architecture/doiy-target-architecture.md` 同步更新计划
