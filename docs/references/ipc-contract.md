# IPC Contract（当前实现）

版本：v0.16  
更新时间：2026-05-06

## 通用约定

1. Renderer 仅通过 `window.workbench.*` 调用，不直接访问 `ipcRenderer`。
2. 通道常量统一定义在 `src/main/ipc/channels.ts`。
3. `window.workbench` 类型声明统一定义在 `src/types/electron.d.ts`。
4. 所有 IPC 返回统一结构：`{ ok, data, error }`。
5. 失败时 `ok=false`，`data=null`，`error` 含 `code/message/details`。

## 统一返回结构

```ts
type IpcResponse<T> =
  | { ok: true; data: T; error: null }
  | {
      ok: false
      data: null
      error: { code: string; message: string; details?: unknown }
    }
```

---

## Window 相关

### window:get-state

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getWindowState()
```
- 返回（`IpcResponse<WindowState>`）：
```ts
{
  ok: true
  data: {
    isPinned: boolean
    isMaximized: boolean
    isFullscreen: boolean
    isMac: boolean
  }
  error: null
}
```
- 备注：该接口当前始终返回 `ok=true`，窗口缺失时 `data` 为安全默认值。
- 处理位置：`src/main/ipc/handlers/window.ts`

### window:pin-toggle

- 请求：
```ts
{ next?: boolean }
```
- 示例调用：
```ts
const res = await window.workbench.togglePin()
const res2 = await window.workbench.togglePin(true)
```
- 成功返回（`IpcResponse<{ isPinned: boolean }>`）：
```ts
{ ok: true, data: { isPinned: boolean }, error: null }
```
- 失败错误码：
  - `WINDOW_NOT_READY`
- 处理位置：`src/main/ipc/handlers/window.ts`

### window:control

- 请求：
```ts
{ action: 'minimize' | 'maximize_or_restore' | 'close' }
```
- 示例调用：
```ts
const res = await window.workbench.controlWindow('minimize')
```
- 成功返回（`IpcResponse<{ action: WindowControlAction }>`）
- 失败错误码：
  - `WINDOW_NOT_READY`
  - `INVALID_PAYLOAD`
  - `INVALID_ACTION`
- 处理位置：`src/main/ipc/handlers/window.ts`

---

## Tabs 相关

### 数据类型

```ts
type Tab = {
  id: string
  title: string
  active?: boolean
  sidebarId?: 'knowledge' | 'notes' | 'chat' | 'settings'
  viewerDocId?: string
  viewerUrl?: string
}
```

### tabs:new

- 请求（可选）：
```ts
{
  title?: string
  sidebarId?: 'knowledge' | 'notes' | 'chat' | 'settings'
  viewerDocId?: string
  viewerUrl?: string
}
```
- 示例调用：
```ts
const res = await window.workbench.newTab()
const res2 = await window.workbench.newTab({ title: '知识库', sidebarId: 'knowledge' })
const res3 = await window.workbench.newTab({ title: '网页', viewerUrl: 'https://example.com' })
```
- 成功返回（`IpcResponse<{ tab: Tab }>`）：
```ts
{ ok: true, data: { tab: Tab }, error: null }
```
- 处理位置：`src/main/ipc/handlers/tabs.ts`

### tabs:activate

- 请求：
```ts
{ tabId: string }
```
- 示例调用：
```ts
const res = await window.workbench.activateTab(tabId)
```
- 成功返回（`IpcResponse<{ tabId: string }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
- 处理位置：`src/main/ipc/handlers/tabs.ts`

### tabs:close

- 请求：
```ts
{ tabId: string }
```
- 示例调用：
```ts
const res = await window.workbench.closeTab(tabId)
```
- 成功返回（`IpcResponse<{ tabId: string }>`）
- 约束：`tab-home` 不可关闭。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `TAB_PROTECTED`
- 处理位置：`src/main/ipc/handlers/tabs.ts`

---

## Knowledge 相关（v0.4 新增）

### 数据类型

```ts
type Folder = {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  updatedAt: number
}

type FolderWithChildren = Folder & {
  children: FolderWithChildren[]
}

type Document = {
  id: string
  originalName: string
  fileType: 'pdf' | 'md' | 'note' | 'web'
  fileSize: number
  storagePath: string
  folderId: string
  createdAt: number
  updatedAt: number
  thumbnailPath?: string | null
  thumbnailStatus?: 'pending' | 'generating' | 'ready' | 'failed'
}
```

### knowledge:list-folders

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.listFolders()
```
- 成功返回（`IpcResponse<{ tree: FolderWithChildren[]; flat: Folder[] }>`）
- 失败错误码：
  - `LIST_FOLDERS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:create-folder

- 请求：
```ts
{ name: string; parentId?: string | null }
```
- 示例调用：
```ts
const res = await window.workbench.createFolder('新文件夹')
const res2 = await window.workbench.createFolder('子文件夹', parentId)
```
- 成功返回（`IpcResponse<{ folder: Folder }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_FOLDER_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:rename-folder

- 请求：
```ts
{ folderId: string; newName: string }
```
- 示例调用：
```ts
const res = await window.workbench.renameFolder(folderId, '新名称')
```
- 成功返回（`IpcResponse<{ folder: Folder }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `RENAME_FOLDER_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:delete-folder

- 请求：
```ts
{ folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.deleteFolder(folderId)
```
- 成功返回（`IpcResponse<{ success: boolean; folderId: string }>`）
- 备注：级联删除子文件夹和文档。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `DELETE_FOLDER_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:move-folder

- 请求：
```ts
{ folderId: string; newParentId: string | null }
```
- 示例调用：
```ts
const res = await window.workbench.moveFolder(folderId, newParentId)
```
- 成功返回（`IpcResponse<{ folder: Folder }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `MOVE_FOLDER_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:list-documents

- 请求：
```ts
{ folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.listDocuments(folderId)
```
- 成功返回（`IpcResponse<DocumentListResult>`），其中 `DocumentListResult` 为：
```ts
{
  documents: Document[]
  /** 各文档当前 embedding / 检索索引状态（与 `document_index_status` 表一致） */
  indexStatusByDocumentId: Record<string, DocumentIndexStatus | null>
  /** 各文档当前 Wiki 编译管线状态（`wiki_source_status` 表） */
  wikiStatusByDocumentId: Record<string, DocumentWikiStatus | null>
}
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `LIST_DOCUMENTS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:list-documents-for-note

- 请求：
```ts
{ noteId: string }
```
- 示例调用：
```ts
const res = await window.workbench.listDocumentsForNote(noteId)
```
- 行为：返回所有「由该笔记导入知识库」产生的文档行，即 `fileType === 'note'` 且 `storagePath === noteId` 的记录（同一笔记可多次导入到不同文件夹，故可能有多条）。
- 成功返回（`IpcResponse<DocumentListResult>`），形状与 `knowledge:list-documents` 相同（含 `indexStatusByDocumentId` 与 `wikiStatusByDocumentId`）。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `LIST_DOCUMENTS_FOR_NOTE_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`
- 用途：删除笔记前由 UI 拉取关联项，用于确认文案；主进程删除笔记时也会按同一条件级联清理，无需 Renderer 再次调用删除文档接口。

### knowledge:upload-documents

- 请求：
```ts
{ folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.uploadDocuments(folderId)
```
- 行为：打开系统文件选择对话框（支持 PDF、Markdown），复制到应用数据目录并入库；自动触发检索索引（ingest），Wiki 编译默认不自动触发。
- 成功返回（`IpcResponse<{ documents: Document[] }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `UPLOAD_DOCUMENTS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:upload-from-paths

- 请求：
```ts
{ filePaths: string[]; folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.uploadFromPaths(['/path/to/file.pdf'], folderId)
```
- 行为：从指定路径复制文件到应用数据目录并入库（用于拖拽上传）；自动触发检索索引（ingest），Wiki 编译默认不自动触发。
- 成功返回（`IpcResponse<{ documents: Document[] }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `UPLOAD_FROM_PATHS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:delete-document

- 请求：
```ts
{ documentId: string }
```
- 示例调用：
```ts
const res = await window.workbench.deleteDocument(documentId)
```
- 行为：
  - 删除 `documents` 行、源文件与缩略图。
  - 清理检索侧数据（`embeddings/chunks/chunks_fts/document_index_status/citations`）。
  - 清理 `wiki_source_status` 对应行。
  - 仅当文档删除成功且其 Wiki 状态为 `succeeded` 时，异步调度 `wiki_cleanup` 任务，让 LLM 清理已写入 wiki 页面中的相关内容（不阻塞删除响应）。
- 成功返回（`IpcResponse<{ success: boolean; documentId: string }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `DELETE_DOCUMENT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:move-document

- 请求：
```ts
{ documentId: string; newFolderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.moveDocument(documentId, newFolderId)
```
- 成功返回（`IpcResponse<{ document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `MOVE_DOCUMENT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:rename-document

- 请求：
```ts
{ documentId: string; newName: string }
```
- 示例调用：
```ts
const res = await window.workbench.renameDocument(documentId, '新名称.pdf')
```
- 成功返回（`IpcResponse<{ document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `RENAME_DOCUMENT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:read-document-content

- 请求：
```ts
{ documentId: string }
```
- 示例调用：
```ts
const res = await window.workbench.readDocumentContent(documentId)
```
- 成功返回（`IpcResponse<{ content: ArrayBuffer | string; mimeType: string; document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `DOCUMENT_NOT_FOUND`
  - `READ_DOCUMENT_CONTENT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:create-document-from-text

- 请求：
```ts
{ folderId: string; originalName: string; content: string }
```
- 示例调用：
```ts
const res = await window.workbench.createDocumentFromText(folderId, '会议纪要', '# 标题\n\n正文')
```
- 行为：将文本内容保存为 Markdown 文档（`.md`）并写入知识库目标文件夹；自动触发检索索引（ingest），Wiki 编译默认不自动触发。
- 成功返回（`IpcResponse<{ document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_DOCUMENT_FROM_TEXT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:create-document-from-note

- 请求：
```ts
{ noteId: string; folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.createDocumentFromNote(noteId, folderId)
```
- 行为：为已有笔记创建知识库文档映射（`fileType='note'`）。不在磁盘上复制笔记文件；`storagePath` 字段存放笔记 ID，用于与 `notes` 表关联。同一 `noteId` 可多次调用以在不同文件夹各创建一条记录。自动触发检索索引（ingest），Wiki 编译默认不自动触发。
- 成功返回（`IpcResponse<{ document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_DOCUMENT_FROM_NOTE_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:create-document-from-web-link

- 请求：
```ts
{ folderId: string; url: string }
```
- 示例调用：
```ts
const res = await window.workbench.createDocumentFromWebLink(folderId, 'https://example.com/post')
```
- 行为：创建网页链接文档（`fileType='web'`），当前先写入链接占位内容并沿用现有卡片渲染。自动触发检索索引（ingest，异步），Wiki 编译默认不自动触发。
- 成功返回（`IpcResponse<{ document: Document }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_DOCUMENT_FROM_WEB_LINK_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:prepare-twitter-import

- 请求：
```ts
{ url: string }
```
- 示例调用：
```ts
const res = await window.workbench.prepareTwitterImport('https://x.com/...')
```
- 行为：Twitter/X 导入预留接口；当前返回未实现状态。
- 成功返回（`IpcResponse<{ supported: boolean; reason?: string }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `PREPARE_TWITTER_IMPORT_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:open-web-document

- 请求：
```ts
{ documentId: string }
```
- 示例调用：
```ts
const res = await window.workbench.openWebDocument(documentId)
```
- 行为：从网页文档占位内容中解析真实 URL，返回给渲染层用于应用内新标签页打开。
- 成功返回（`IpcResponse<{ documentId: string; url: string }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `OPEN_WEB_DOCUMENT_FAILED`
- 常见错误消息：
  - `DOCUMENT_NOT_FOUND`
  - `DOCUMENT_IS_NOT_WEB`
  - `WEB_DOCUMENT_URL_NOT_FOUND`
  - `WEB_DOCUMENT_URL_INVALID`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:get-document-wiki-status

- 请求：`{ documentId: string }`
- 示例调用：`const res = await window.workbench.getDocumentWikiStatus(documentId)`
- 成功返回：`IpcResponse<{ status: DocumentWikiStatus | null }>`
- 失败错误码：`INVALID_PAYLOAD`、`GET_DOCUMENT_WIKI_STATUS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:document-pipeline-changed（主进程推送事件）

- 方向：Main → Renderer（`window.workbench.onDocumentPipelineChanged`）
- 载荷（增量）：
```ts
{
  documentId: string
  folderId: string | null
  index?: DocumentIndexStatus
  wiki?: DocumentWikiStatus
  thumbnail?: {
    status: 'pending' | 'generating' | 'ready' | 'failed'
    path: string | null
  }
}
```
- 用途：统一承载索引、Wiki、缩略图三条文档处理链路的实时状态推送，渲染层按 `documentId` 增量合并本地快照。
- 备注：旧事件 `knowledge:document-index-status-changed`、`knowledge:document-wiki-status-changed`、`thumbnail:status-changed` 已删除。

### knowledge:retry-wiki-compile

- 请求：`{ documentId: string }`
- 行为：校验文档存在后调用 `scheduleWikiCompileForSource(documentId, 'manual')`，手动入队 `wiki_compile` 任务（用于首次生成或失败后重试）。
- 成功返回：`IpcResponse<{ ok: true }>`
- 失败错误码：`INVALID_PAYLOAD`、`DOCUMENT_NOT_FOUND`、`RETRY_WIKI_COMPILE_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:retry-document-ingest

- 请求：`{ documentId: string }`
- 行为：校验文档存在后调用 `scheduleDocumentIngest(documentId, 'manual')`，重新触发检索索引管线。
- 成功返回：`IpcResponse<{ ok: true }>`
- 失败错误码：`INVALID_PAYLOAD`、`DOCUMENT_NOT_FOUND`、`RETRY_DOCUMENT_INGEST_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

---

## Thumbnail 相关（v0.5 新增）

### thumbnail:get-path

- 请求：
```ts
{ documentId: string }
```
- 示例调用：
```ts
const res = await window.workbench.getThumbnailPath(documentId)
```
- 成功返回（`IpcResponse<{ path: string; dataUrl?: string }>`）：
```ts
{
  ok: true
  data: {
    path: string
    dataUrl?: string // 优先使用，用于稳定显示缩略图
  }
  error: null
}
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `DOCUMENT_NOT_FOUND`
  - `THUMBNAIL_NOT_READY`
  - `THUMBNAIL_NOT_FOUND`
  - `GET_THUMBNAIL_PATH_FAILED`
- 处理位置：`src/main/ipc/handlers/thumbnail.ts`

### thumbnail:status-changed（已删除）

- 已并入 `knowledge:document-pipeline-changed` 的 `thumbnail` 字段，不再单独推送。

---

## Notes 相关

### notes:list

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.listNotes()
```
- 成功返回（`IpcResponse<{ notes: Note[] }>`）：
```ts
{
  ok: true
  data: {
    notes: [
      {
        id: string
        title: string
        content: string
        source_document_id: string | null
        created_at: number
        updated_at: number
      }
    ]
  }
  error: null
}
```
- 失败错误码：
  - `LIST_NOTES_FAILED`

### notes:get

- 请求：`id: string`
- 示例调用：
```ts
const res = await window.workbench.getNote(noteId)
```
- 成功返回（`IpcResponse<{ note: Note }>`）：
```ts
{
  ok: true
  data: {
    note: {
      id: string
      title: string
      content: string
      source_document_id: string | null
      created_at: number
      updated_at: number
    }
  }
  error: null
}
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `NOTE_NOT_FOUND`
  - `GET_NOTE_FAILED`

### notes:create

- 请求：
```ts
{
  title: string
  content?: string
  source_document_id?: string
}
```
- 示例调用：
```ts
const res = await window.workbench.createNote({
  title: '我的笔记',
  content: '{"root":{"children":[{"type":"paragraph","children":[{"type":"text","text":"内容"}]}],"type":"root"}}',
  source_document_id: 'doc-123'
})
```
- 成功返回（`IpcResponse<{ note: Note }>`）：创建的笔记对象
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_NOTE_FAILED`

### notes:update

- 请求：`id: string`, `input: { title?: string; content?: string }`
- 示例调用：
```ts
const res = await window.workbench.updateNote(noteId, {
  title: '更新后的标题',
  content: '{"root":{"children":[{"type":"paragraph","children":[{"type":"text","text":"更新后的内容"}]}],"type":"root"}}'
})
```
- 成功返回（`IpcResponse<{ note: Note }>`）：更新后的笔记对象
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `NOTE_NOT_FOUND`
  - `UPDATE_NOTE_FAILED`

### notes:delete

- 请求：`id: string`
- 示例调用：
```ts
const res = await window.workbench.deleteNote(noteId)
```
- 成功返回（`IpcResponse<NoteDeleteResult>`）：
```ts
type NoteDeleteResult = {
  success: true
  noteId: string
  /** 本次删除过程中从知识库移除的、由该笔记导入的文档 ID（与 retrieval 索引清理一致） */
  deletedKnowledgeDocumentIds: string[]
}
```
```ts
{
  ok: true
  data: {
    success: true
    noteId: string
    deletedKnowledgeDocumentIds: string[]
  }
  error: null
}
```
- 行为（主进程顺序）：
  1. 查询 `getDocumentsByNoteId(noteId)`（与 `knowledge:list-documents-for-note` 语义一致）。
  2. 对每条记录执行与 `knowledge:delete-document` 等价的清理：删除 `documents` 行、清理文件存储占位、删除缩略图、调用 `RetrievalRepository.deleteDocumentArtifacts`、清理 `wiki_source_status`。仅当该知识库文档删除成功且其 Wiki 状态为 `succeeded` 时，异步调度 `wiki_cleanup` 任务。
  3. 删除 `notes` 表中的笔记行。
- UI 建议：删除前可调用 `listDocumentsForNote` 提示用户「将同时从知识库移除关联条目」；确认后再调用本接口。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `NOTE_NOT_FOUND`
  - `DELETE_NOTE_FAILED`

### notes:create-from-document

- 请求：`documentId: string`, `title: string`
- 示例调用：
```ts
const res = await window.workbench.createNoteFromDocument('doc-123', '文档笔记')
```
- 成功返回（`IpcResponse<{ note: Note }>`）：创建的笔记对象，其 `source_document_id` 指向该文档
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `CREATE_NOTE_FROM_DOCUMENT_FAILED`

### notes:get-for-document

- 请求：`documentId: string`
- 示例调用：
```ts
const res = await window.workbench.getNotesForDocument('doc-123')
```
- 成功返回（`IpcResponse<{ notes: Note[] }>`）：该文档关联的所有笔记
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `GET_DOCUMENT_NOTES_FAILED`

---

## Annotations 相关（v0.9 新增）

### 数据类型

```ts
type AnnotationStatus = 'attached' | 'relocated' | 'orphaned' | 'resolved'

type AnchorPayloadV1 = {
  version: 1
  runtime: {
    markIds: string[]
    noteRevision?: number
  }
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
  metadata: {
    createdFrom: 'selection' | 'import' | 'migration'
    resolverVersion?: number
    lastResolvedAt?: number
    lastResolveReason?: string
  }
}
```

### annotations:list-for-note

- 请求：`{ noteId: string }`
- 示例调用：
```ts
const res = await window.workbench.listAnnotationsForNote(noteId)
```
- 成功返回：`IpcResponse<{ annotations: AnnotationThread[] }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `LIST_ANNOTATIONS_FAILED`
  - `NOTE_NOT_FOUND`

### annotations:create-from-selection

- 请求：
```ts
{
  noteId: string
  anchor: AnchorPayloadV1
  draftComment?: string
}
```
- 示例调用：
```ts
const res = await window.workbench.createAnnotationFromSelection({
  noteId,
  anchor,
  draftComment: '这里需要补充说明',
})
```
- 成功返回：`IpcResponse<{ annotation: AnnotationThread }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `NOTE_NOT_FOUND`
  - `EMPTY_COMMENT`
  - `CREATE_ANNOTATION_FAILED`

### annotations:add-comment

- 请求：
```ts
{ annotationId: string; body: string }
```
- 示例调用：
```ts
const res = await window.workbench.addAnnotationComment({
  annotationId,
  body: '补充评论',
})
```
- 成功返回：`IpcResponse<{ comment: AnnotationComment }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `ANNOTATION_NOT_FOUND`
  - `EMPTY_COMMENT`
  - `ADD_ANNOTATION_COMMENT_FAILED`

### annotations:update-status

- 请求：
```ts
{ annotationId: string; status: 'resolved' | 'attached' }
```
- 示例调用：
```ts
const res = await window.workbench.updateAnnotationStatus({
  annotationId,
  status: 'resolved',
})
```
- 成功返回：`IpcResponse<{ annotation: AnnotationThread }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `ANNOTATION_NOT_FOUND`
  - `UPDATE_ANNOTATION_STATUS_FAILED`

### annotations:delete-comment

- 请求：
```ts
{ annotationId: string; commentId: string }
```
- 成功返回：
```ts
IpcResponse<{
  success: boolean
  annotationId: string
  commentId: string
}>
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `ANNOTATION_NOT_FOUND`
  - `ANNOTATION_COMMENT_NOT_FOUND`
  - `DELETE_ANNOTATION_COMMENT_FAILED`

### annotations:reanchor-note

- 请求：
```ts
{ noteId: string; strategy?: 'runtime-first-v1' }
```
- 当前实现：已预留维护入口，默认返回空 summary，尚未接入真正 reanchor engine。
- 成功返回：
```ts
IpcResponse<{
  summary: {
    updated: number
    orphaned: number
    relocated: number
  }
}>
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `NOTE_NOT_FOUND`
  - `UNSUPPORTED_REANCHOR_STRATEGY`
  - `REANCHOR_ANNOTATIONS_FAILED`

### 事件推送

1. `annotations:status-changed`
```ts
{ thread: AnnotationThread }
```

2. `annotations:comment-appended`
```ts
{ annotationId: string; comment: AnnotationComment }
```

3. `annotations:anchor-relocated`
```ts
{ annotation: Annotation }
```

- 用途：Renderer store 通过事件同步线程状态、评论追加和手动 reanchor 后的锚点状态变化。

### 数据类型

```ts
type ProviderSettings = {
  providerName: string
  baseUrl: string
  hasToken: boolean
}

type UpdateProviderSettingsInput = {
  providerName?: string
  baseUrl: string
  token?: string
}
```

### settings:get-provider

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getProviderSettings()
```
- 成功返回（`IpcResponse<{ settings: ProviderSettings }>`）：
```ts
{
  ok: true
  data: {
    settings: {
      providerName: string
      baseUrl: string
      hasToken: boolean
    }
  }
  error: null
}
```
- 失败错误码：
  - `GET_PROVIDER_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:save-provider

- 请求：
```ts
{
  providerName?: string
  baseUrl: string
  token?: string
}
```
- 示例调用：
```ts
const res = await window.workbench.saveProviderSettings({
  providerName: 'anthropic-compatible',
  baseUrl: 'https://api.example.com/v1',
  token: 'sk-xxx'
})
```
- 成功返回（`IpcResponse<{ settings: ProviderSettings }>`）：
```ts
{
  ok: true
  data: {
    settings: {
      providerName: string
      baseUrl: string
      hasToken: boolean
    }
  }
  error: null
}
```
- 行为：
  - `baseUrl` 保存前会 `trim` 并规范化，移除末尾 `/`
  - 仅允许 `http/https`
  - `token` 使用 Electron `safeStorage` 加密后持久化，不回传明文
  - 当 `token` 为空字符串或未传时，不覆盖已有 token
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `INVALID_BASE_URL`
  - `SAVE_PROVIDER_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:get-chat-model

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getChatModelSettings()
```
- 成功返回（`IpcResponse<{ settings: ChatModelSettings }>`）：
```ts
{
  ok: true
  data: {
    settings: {
      model: string
    }
  }
  error: null
}
```
- 失败错误码：
  - `GET_CHAT_MODEL_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:save-chat-model

- 请求：
```ts
{
  model: string
}
```
- 示例调用：
```ts
const res = await window.workbench.saveChatModelSettings({ model: 'gpt-5.3-codex' })
```
- 成功返回（`IpcResponse<{ settings: ChatModelSettings }>`）：
```ts
{
  ok: true
  data: {
    settings: {
      model: string
    }
  }
  error: null
}
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `INVALID_MODEL`
  - `SAVE_CHAT_MODEL_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:get-embedding

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getEmbeddingSettings()
```
- 成功返回（`IpcResponse<{ settings: EmbeddingSettings }>`）
- 失败错误码：
  - `GET_EMBEDDING_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:save-embedding

- 请求：
```ts
{
  baseUrl: string
  model: string
  token?: string
  dimensions?: number
}
```
- 成功返回（`IpcResponse<{ settings: EmbeddingSettings }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `INVALID_BASE_URL`
  - `INVALID_EMBEDDING_MODEL`
  - `SAVE_EMBEDDING_SETTINGS_FAILED`
- 处理位置：`src/main/ipc/handlers/settings.ts`

### settings:changed（事件）

- 事件方向：Main -> Renderer
- 订阅：
```ts
const dispose = window.workbench.onSettingsChanged((payload) => {
  // payload.provider / payload.chatModel / payload.embedding 按需出现
})
```
- payload（`SettingsChangedPayload`）：
```ts
type SettingsChangedPayload = {
  provider?: ProviderSettings
  chatModel?: ChatModelSettings
  embedding?: EmbeddingSettings
}
```
- 触发时机：
  - `settings:save-provider` 保存成功后
  - `settings:save-chat-model` 保存成功后
  - `settings:save-embedding` 保存成功后

---

## Runtime 相关（v0.13 新增）

面向多运行时（Node / Python / 后续扩展）的状态探测、健康检查、provision 与状态推送能力。

### 数据类型

```ts
type RuntimeCapability =
  | 'node.core'
  | 'python.core'
  | 'python.ml'
  | 'python.ocr'
  | 'python.science'
  | 'java.core'
  | 'java.tika'
  | string

type RuntimeSource = 'system' | 'bundled' | 'conda' | 'venv' | 'custom'

type RuntimeDetectResult = {
  available: boolean
  version?: string
  executablePath?: string
  source?: RuntimeSource
  error?: string
}

type RuntimeHealthCheckResult = {
  healthy: boolean
  latencyMs: number
  version?: string
  capabilities: RuntimeCapability[]
  error?: string
}

type RuntimeProvisionResult = {
  success: boolean
  runtimePath?: string
  error?: string
}

type RuntimeStatusSnapshot = {
  id: string
  displayName: string
  capabilities: RuntimeCapability[]
  detect: RuntimeDetectResult
  health?: RuntimeHealthCheckResult
}

type RuntimeStatusChangedPayload = {
  runtimes: RuntimeStatusSnapshot[]
  updatedAt: number
}
```

### runtime:get-status

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.getRuntimeStatus()
```
- 成功返回：
```ts
IpcResponse<{
  runtimes: RuntimeStatusSnapshot[]
}>
```
- 行为：
  - 返回当前已注册 runtime provider 的状态快照
  - handler 内会自动注册当前 renderer 对 `runtime:status-changed` 的订阅
- 失败错误码：
  - `RUNTIME_GET_STATUS_FAILED`
- 处理位置：`src/main/ipc/handlers/runtime.ts`

### runtime:detect

- 请求：
```ts
{ runtimeId: string }
```
- 示例调用：
```ts
const res = await window.workbench.detectRuntime('python')
```
- 成功返回：
```ts
IpcResponse<{
  runtime: RuntimeStatusSnapshot
}>
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `RUNTIME_DETECT_FAILED`
- 处理位置：`src/main/ipc/handlers/runtime.ts`

### runtime:health-check

- 请求：
```ts
{ runtimeId: string }
```
- 示例调用：
```ts
const res = await window.workbench.healthCheckRuntime('python')
```
- 成功返回：
```ts
IpcResponse<{
  health: RuntimeHealthCheckResult
}>
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `RUNTIME_HEALTH_CHECK_FAILED`
- 处理位置：`src/main/ipc/handlers/runtime.ts`

### runtime:provision

- 请求：
```ts
{
  runtimeId: string
}
```
- 示例调用：
```ts
const res = await window.workbench.provisionRuntime({
  runtimeId: 'python',
})
```
- 成功返回：
```ts
IpcResponse<{
  result: RuntimeProvisionResult
}>
```
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `RUNTIME_PROVISION_FAILED`
- 处理位置：`src/main/ipc/handlers/runtime.ts`

### runtime:status-changed（主进程推送事件）

- 类型：事件推送
- 方向：Main -> Renderer
- 订阅方式：
```ts
const dispose = window.workbench.onRuntimeStatusChanged((payload) => {
  console.log(payload.updatedAt, payload.runtimes)
})
```
- payload：
```ts
{
  runtimes: RuntimeStatusSnapshot[]
  updatedAt: number
}
```
- 行为：
  - 主进程 `HealthCheckScheduler` 周期执行后发布状态更新
  - 无显式订阅者时广播到全部窗口；有订阅者时定向推送到订阅 renderer
- 用途：
  - Renderer 通过事件驱动同步 runtime 状态，避免轮询

### Preload 暴露 API

```ts
window.workbench.getRuntimeStatus(): Promise<IpcResponse<{ runtimes: RuntimeStatusSnapshot[] }>>
window.workbench.detectRuntime(runtimeId: string): Promise<IpcResponse<{ runtime: RuntimeStatusSnapshot }>>
window.workbench.healthCheckRuntime(runtimeId: string): Promise<IpcResponse<{ health: RuntimeHealthCheckResult }>>
window.workbench.provisionRuntime(input: {
  runtimeId: string
}): Promise<IpcResponse<{ result: RuntimeProvisionResult }>>
window.workbench.onRuntimeStatusChanged(
  listener: (payload: RuntimeStatusChangedPayload) => void,
): () => void
```

## 备注

- Notes 功能于 v0.5 新增，提供独立笔记域能力
- Notes 数据存储在 SQLite `notes` 表中；知识库文档在 `documents` 表中，二者模型独立
- `source_document_id`：从知识库文档「创建笔记」时，笔记行指向来源文档 ID
- 「笔记导入知识库」则相反：在 `documents` 中插入 `fileType='note'` 的行，`storage_path` 存笔记 ID；删除笔记时（`notes:delete`）会级联删除这些知识库行并清理检索工件（见上文 `NoteDeleteResult.deletedKnowledgeDocumentIds`）
- 笔记内容以 ProseMirror doc JSON 字符串格式存储（`{ type: "doc", content: [...] }`）
- 服务端会在读取/写入时自动将历史 Markdown/纯文本内容迁移为 ProseMirror JSON
- Settings 功能于 v0.8 新增，`baseUrl` 保存在 `preferences.json`，token 仅保存安全存储密文
- AI Edit 功能于 v0.12 新增，基于 Tool Call Agent 架构实现笔记编辑器内的 AI 辅助编辑；通过 `pi-agent-core` 运行 LLM Agent，使用结构化工具（doc_read / doc_plan / clarify / doc_edit / doc_insert / doc_append / doc_rewrite）操作文档，支持 diff 预览与 accept/reject

---

## Chat 相关（v0.10）

### chat:start-stream

- 请求：
```ts
{
  sessionId?: string
  message: string
  model?: string
  mode?: ChatPipelineMode  // 'default' | 'knowledge' | 'wiki'，缺省为 'default'
  wikiWriteback?: boolean   // 仅 wiki 模式生效，缺省为 true
  clientViewId?: string
}
```
- 成功返回：`IpcResponse<{ streamId: string; session: ChatSession; userMessage: ChatMessage; assistantMessage: ChatMessage }>`
- 运行语义：
  - 仍通过 `chat:stream-event` 推送流式事件；当前增量内容承载在 `chat.pi.event` 中，Renderer 根据 pi-agent 事件组装文本、thinking、工具与审批状态
  - **执行链路统一经 `PipelineRegistry` 路由**，`default/knowledge` 复用 `AgentQueryEngine`，`wiki` 使用 `WikiPipeline -> WikiQueryService`
  - `mode` 字段控制 Pipeline Mode：
    - `'default'`：`skipKnowledgeRetrieval=true`，不做前置 RAG 注入，保留完整上下文窗口；Agent 仍可按需调用 `knowledge_search`
    - `'knowledge'`：`skipKnowledgeRetrieval=false`，运行 `HybridSearchService` 预检索，并将 top-K chunk 上下文注入最终模型 prompt，同时返回 citation
    - `'wiki'`：进入 Wiki Pipeline，基于 wiki 文档回答，并支持可选写回 insight
  - `wikiWriteback` 仅在 `mode='wiki'` 时生效：
    - `true`：查询完成后允许写回 wiki/insight 存储链路
    - `false`：只回答不写回
  - Pipeline 通过 `PipelineRegistry` 注册/解析，新增模式只需扩展 `ChatPipelineMode` 联合类型并注册对应 pipeline

### chat:stream-event

- 类型：事件推送
- 方向：Main -> Renderer
- 生命周期：`start -> update* -> complete`
- 事件种类：`chat.stream.started`、`chat.pi.event`、`chat.stream.meta`、`chat.session.updated`、`chat.stream.completed`、`chat.stream.error`、`chat.stream.cancelled`
- `chat.pi.event` payload：
```ts
{
  event: PiAgentStreamEvent
  message?: ChatMessage
}
```

---

## Agent 相关（v0.7 新增）

### 数据类型

```ts
type AgentTaskType =
  | 'query'
  | 'ingest'
  | 'lint'
  | 'extract'
  | 'write'
  | 'verification'
  | 'rebuild_index'

type AgentTaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'retrying'

type AgentJob = {
  id: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  payload: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { code: string; message: string; details?: unknown }
  traceId: string
  runId?: string
  attempt: number
  maxAttempts: number
  nextRetryAt?: number
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
}

type AgentCitation = {
  documentId: string
  documentName?: string
  page?: number
  paragraph?: number
  quote?: string
}

type AgentQueryResult = {
  answer: string
  citations: AgentCitation[]
  runId: string
}
```

### agent:start-job

- 请求：
```ts
{
  taskType: 'query' | 'ingest' | 'lint' | 'extract' | 'write' | 'verification' | 'rebuild_index'
  payload?: Record<string, unknown>
  idempotencyKey?: string
  maxAttempts?: number
}
```
- 示例调用：
```ts
const res = await window.workbench.startAgentJob({
  taskType: 'lint',
  payload: { trigger: 'manual' }
})
```
- 成功返回：`IpcResponse<{ job: AgentJob }>`
- 说明：当传入相同 `idempotencyKey` 且已存在映射时，返回已创建 job（避免重复创建）。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `AGENT_START_JOB_FAILED`

### agent:get-job

- 请求：
```ts
{ jobId: string }
```
- 示例调用：
```ts
const res = await window.workbench.getAgentJob(jobId)
```
- 成功返回：`IpcResponse<{ job: AgentJob }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `JOB_NOT_FOUND`
  - `AGENT_GET_JOB_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:list-jobs

- 请求（可选）：
```ts
{
  status?: AgentTaskStatus
  taskType?: AgentTaskType
  limit?: number
}
```
- 示例调用：
```ts
const res = await window.workbench.listAgentJobs({ status: 'running', limit: 20 })
```
- 成功返回：`IpcResponse<{ jobs: AgentJob[] }>`
- 失败错误码：
  - `AGENT_LIST_JOBS_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:cancel-job

- 请求：
```ts
{ jobId: string }
```
- 示例调用：
```ts
const res = await window.workbench.cancelAgentJob(jobId)
```
- 成功返回：`IpcResponse<{ success: boolean; jobId: string }>`
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `JOB_CANCEL_FAILED`
  - `AGENT_CANCEL_JOB_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:query

- 请求：
```ts
{
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
}
```
- 示例调用：
```ts
const res = await window.workbench.queryAgent({
  question: '这份文档的重点是什么？',
  contextDocumentIds: ['doc-1'],
  mode: 'focused'
})
```
- 成功返回：`IpcResponse<{ result: AgentQueryResult }>`
- 当前行为：通过 `AgentOrchestrator.runQuery -> AgentQueryEngine.execute` 执行一次非流式 query，默认运行 `HybridSearchService`（向量召回 + FTS 召回 + RRF 融合 + rerank）并返回真实片段引用（document/page/paragraph/quote）。
- 说明：该入口不经过聊天 `PipelineRegistry`，适合作为直接 query API；主聊天页与知识库页流式查询优先使用 `chat:start-stream` / `agent:query-stream`。
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `AGENT_QUERY_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:rebuild-index

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.rebuildAgentIndex()
```
- 成功返回：`IpcResponse<{ job: AgentJob }>`
- 行为：创建 `rebuild_index` 后台任务。
- 失败错误码：
  - `AGENT_REBUILD_INDEX_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:run-lint

- 请求：无
- 示例调用：
```ts
const res = await window.workbench.runAgentLint()
```
- 成功返回：`IpcResponse<{ job: AgentJob }>`
- 行为：创建 `lint` 后台任务。
- 失败错误码：
  - `AGENT_RUN_LINT_FAILED`
- 处理位置：`src/main/ipc/handlers/agent.ts`

### agent:task-status-changed

- 类型：事件推送
- payload：
```ts
{
  jobId: string
  taskType: AgentTaskType
  status: AgentTaskStatus
  updatedAt: number
  errorCode?: string
}
```
- 订阅方式：
```ts
const dispose = window.workbench.onAgentTaskStatusChanged((payload) => {
  console.log(payload.jobId, payload.status)
})
```

### agent:task-log-appended

- 类型：事件推送
- payload：
```ts
{
  jobId: string
  runId: string
  line: string
  timestamp: number
}
```
- 备注：日志同时写入本地 `wiki/log.md`

### agent:scheduled-task-fired

- 类型：事件推送
- payload：
```ts
{
  taskId: string
  taskType: AgentTaskType
  firedAt: number
}
```
- 备注：当前内置调度器会注册一个周期性 `lint` 任务作为骨架能力验证

### agent:query-stream

- 请求：
```ts
{
  question: string
  contextDocumentIds?: string[]
  mode?: 'global' | 'focused'
  pipelineMode?: 'default' | 'knowledge' | 'wiki'
  wikiWriteback?: boolean
  idempotencyKey?: string
  clientViewId?: string
}
```
- 成功返回：
```ts
IpcResponse<{
  streamId: string
  job: AgentJob
}>
```
- 语义：
  - 校验输入并创建流式 query 对应的 `AgentJob` 与 `streamId`
  - 当 `pipelineMode` 传入时，查询链路与聊天页保持一致，经 `PipelineRegistry` 路由到 `default/knowledge/wiki`
  - `pipelineMode='knowledge'` 会继续下传 `mode/contextDocumentIds`，用于全局/聚焦范围检索
  - 未传 `pipelineMode` 时，保留旧 query 路径：直接走 `AgentQueryEngine`，并使用 `mode/contextDocumentIds`
  - `wikiWriteback` 仅在 `pipelineMode='wiki'` 时生效
  - 首次调用仅返回启动结果，真正的流式内容通过 `agent:query-stream-event` 推送
  - `streamId` 是流式事件的最小归属单位

### agent:cancel-query-stream

- 请求：
```ts
{ streamId: string }
```
- 成功返回：
```ts
IpcResponse<{ success: boolean; streamId: string }>
```
- 语义：
  - 通过 `streamId` 中止对应流式会话
  - 中断上游 provider / network / AbortController
  - 终止后主进程需发送最终事件并清理流运行时资源

### agent:query-stream-event

- 类型：事件推送
- 方向：Main -> Renderer
- 事件基础封套：
```ts
type AgentStreamLifecycleStage = 'start' | 'update' | 'complete'

interface AgentStreamEventBase {
  eventId: string
  streamId: string
  jobId: string
  traceId: string
  runId?: string
  clientViewId?: string
  kind: string
  stage: AgentStreamLifecycleStage
  seq: number
  version: 1
  timestamp: number
}
```
- 推荐事件映射：
```ts
type AgentStreamEventPayloadMap = {
  'agent.query.start': {
    question: string
    mode: 'global' | 'focused'
    contextDocumentIds?: string[]
  }
  'agent.query.delta': {
    delta: string
    fullText?: string
  }
  'agent.query.tool.start': {
    toolCallId: string
    toolName: string
    state: 'input-streaming' | 'input-available'
    inputPreview?: string
    startedAt?: number
  }
  'agent.query.tool.delta': {
    toolCallId: string
    toolName: string
    state: 'input-streaming'
    delta: string
    inputPreview?: string
    startedAt?: number
  }
  'agent.query.tool.complete': {
    toolCallId: string
    toolName: string
    state: 'result'
    inputPreview?: string
    outputPreview?: string
    result?: unknown
    startedAt?: number
    finishedAt?: number
  }
  'agent.query.tool.error': {
    toolCallId: string
    toolName: string
    state: 'error'
    inputPreview?: string
    startedAt?: number
    finishedAt?: number
    error: {
      code: string
      message: string
      details?: unknown
    }
  }
  'agent.query.meta': {
    citations: AgentCitation[]
  }
  'agent.query.complete': {
    final?: AgentQueryResult
    finishReason: 'stop' | 'length' | 'cancelled' | 'error'
    error?: {
      code: string
      message: string
      details?: unknown
    }
  }
}

type AgentStreamEvent<
  K extends keyof AgentStreamEventPayloadMap = keyof AgentStreamEventPayloadMap,
> = AgentStreamEventBase & {
  kind: K
  payload: AgentStreamEventPayloadMap[K]
}
```
- 生命周期约束：
  - 同一个 `streamId` 的第一条事件必须为 `stage='start'`
  - 中间允许 0..N 条 `stage='update'`
  - 终点必须为且仅为 `stage='complete'`
  - 错误必须通过 `agent.query.complete` 表达：`finishReason='error'` 且携带 `payload.error`
  - 终止后不得继续为该 `streamId` 推送事件
  - `seq` 必须在单个 `streamId` 内严格递增
- 归属规则：
  - `streamId`：流式事件的最小归属单位
  - `jobId`：关联后台任务
  - `traceId`：跨任务调试与审计关联
  - `clientViewId`：可选，用于限制 renderer 视图消费范围
- 扩展规则：
  - 新事件类型统一通过新增 `kind` 扩展，不新增独立 IPC 推送通道
  - Renderer 应允许忽略未识别 `kind`，以保证前向兼容
  - 工具参数/结果仅在 `state='result'` 视为完整可消费；loading 阶段优先展示 `inputPreview`

---

## Agent 当前实现说明

- Agent 主入口：`src/main/services/agent/AgentOrchestrator.ts`
- 后台队列：`src/main/services/agent/AgentJobQueue.ts`
- Query 引擎：`src/main/services/agent/AgentQueryEngine.ts`
- 调度器：`src/main/services/agent/AgentScheduler.ts`
- 审计日志：`src/main/services/agent/AgentRunLogger.ts`
- Pipeline 路由：`src/main/services/chat/pipelines/*`
- 已完成：主进程骨架、IPC/preload 桥接、`agent_jobs` 持久化恢复、Hybrid Search 检索与引用返回、流式 query、聊天/知识库查询 Pipeline 收敛、Wiki 查询与可选 insight 写回
- 仍需持续演进：后台 lint/extract/write/verification 任务的真实业务闭环、Wiki 编译质量与观测、更多工具审批与恢复策略

---

## AI Edit 相关（v0.12 新增）

笔记编辑器内的 AI 辅助编辑功能。通过 Agent（Tool Call 架构）对文档执行润色、总结、翻译、续写等操作，支持 diff 预览与 accept/reject。

### 数据类型

```ts
type AiEditRequest = {
  command: string
  docMarkdown: string
  selectionMarkdown?: string
  selectionRange?: { from: number; to: number }
}

type AiEditProgressStage = 'understanding' | 'planning' | 'clarifying' | 'executing' | 'verifying'

type AiEditClarifyOption = {
  id: string
  label: string
  description?: string
  isDefault?: boolean
}

type AiEditClarifyRequest = {
  questionId: string
  question: string
  context?: string
  options: AiEditClarifyOption[]
  allowCustom?: boolean
}

type AiEditClarifyResponse = {
  questionId: string
  selectedOptionId: string
  customInput?: string
}

type AiEditStreamEventKind =
  | 'ai-edit.tool.start'
  | 'ai-edit.tool.complete'
  | 'ai-edit.text_delta'
  | 'ai-edit.review.draft'
  | 'ai-edit.completed'
  | 'ai-edit.error'
  | 'ai-edit.clarify'
  | 'ai-edit.plan.created'
  | 'ai-edit.plan.step_update'

type AiEditStreamEvent = {
  streamId: string
  kind:
    | 'ai-edit.tool.start'
    | 'ai-edit.tool.complete'
    | 'ai-edit.text_delta'
    | 'ai-edit.review.draft'
    | 'ai-edit.completed'
    | 'ai-edit.error'
    | 'ai-edit.clarify'
    | 'ai-edit.plan.created'
    | 'ai-edit.plan.step_update'
  payload:
    | { toolName: string }
    | { toolName: string; toolDescription?: string }
    | { delta: string }
    | { draftMarkdown: string }
    | { finalMarkdown: string }
    | { error: string }
    | { clarifyRequest: AiEditClarifyRequest }
    | { steps: PlanStep[] }
    | { stepIndex: number; status: PlanStepStatus }
}

type StartAiEditResult = { streamId: string }
type CancelAiEditResult = { success: boolean; streamId: string }
```

### ai-edit:start

- 请求：
```ts
{
  command: string
  docMarkdown: string
  selectionMarkdown?: string
  selectionRange?: { from: number; to: number }
}
```
- 示例调用：
```ts
const res = await window.workbench.startAiEdit({
  command: '润色这段文字',
  docMarkdown: '# 标题\n\n正文内容...',
  selectionMarkdown: '正文内容...',
  selectionRange: { from: 8, to: 14 },
})
```
- 成功返回（`IpcResponse<StartAiEditResult>`）：
```ts
{ ok: true, data: { streamId: string }, error: null }
```
- 行为：
  - 启动 AI 编辑 Agent 会话，创建 `streamId` 并立即返回
  - Agent 在后台执行 Tool Call 工作流（doc_read → doc_plan → [clarify] → edit/insert/append/rewrite → verify）
  - 进度与结果通过 `ai-edit:stream-event` 推送
  - 同一时刻仅允许一个活跃 session，新请求会自动取消旧 session
- 失败错误码：
  - `AI_EDIT_START_FAILED`
- 处理位置：`src/main/ipc/handlers/aiEdit.ts`

### ai-edit:cancel

- 请求：
```ts
{ streamId: string }
```
- 示例调用：
```ts
const res = await window.workbench.cancelAiEdit(streamId)
```
- 成功返回（`IpcResponse<CancelAiEditResult>`）：
```ts
{ ok: true, data: { success: boolean, streamId: string }, error: null }
```
- 行为：中止指定 `streamId` 的 Agent 会话，若存在 pending clarify 也会被 reject。
- 处理位置：`src/main/ipc/handlers/aiEdit.ts`

### ai-edit:clarify-response

- 请求：
```ts
{
  questionId: string
  selectedOptionId: string
  customInput?: string
}
```
- 示例调用：
```ts
const res = await window.workbench.respondAiEditClarify({
  questionId: 'clarify-1713...',
  selectedOptionId: 'append',
})
```
- 成功返回（`IpcResponse<{ ok: boolean }>`）
- 行为：
  - 将用户对 Agent clarify 问题的回答发送回主进程
  - Agent 的 `clarify` 工具 Promise 被 resolve，Agent 继续执行
  - 若 `questionId` 不匹配当前 pending clarify，返回 `ok: false`
- 处理位置：`src/main/ipc/handlers/aiEdit.ts`

### ai-edit:stream-event（主进程推送事件）

- 类型：事件推送
- 方向：Main -> Renderer
- 订阅方式：
```ts
const dispose = window.workbench.onAiEditStreamEvent((event) => {
  console.log(event.kind, event.payload)
})
```
- 事件种类与 payload：

| kind | payload 字段 | 说明 |
|------|-------------|------|
| `ai-edit.tool.start` | `toolName` | Agent 开始调用工具 |
| `ai-edit.tool.complete` | `toolName`, `toolDescription?` | 工具调用完成 |
| `ai-edit.text_delta` | `delta` | Agent 文本输出增量 |
| `ai-edit.review.draft` | `draftMarkdown` | 文档工具成功写入后推送当前 AI draft，Renderer 用原始 snapshot 生成 live suggestions |
| `ai-edit.clarify` | `clarifyRequest` | Agent 暂停并向用户提问 |
| `ai-edit.plan.created` | `steps` | Agent 创建编辑计划 |
| `ai-edit.plan.step_update` | `stepIndex`, `status` | Agent 更新计划步骤状态 |
| `ai-edit.completed` | `finalMarkdown` | 编辑完成，返回最终 Markdown |
| `ai-edit.error` | `error` | 编辑失败 |

- 生命周期约束：
  - 第一条事件通常为 `ai-edit.tool.start`、`ai-edit.plan.created` 或 `ai-edit.clarify`
  - 文档工具每次成功写入后，可多次发送 `ai-edit.review.draft`
  - `ai-edit.plan.step_update` 仅在已有 `ai-edit.plan.created` 后出现
  - 终点必须为 `ai-edit.completed` 或 `ai-edit.error`
  - `ai-edit.clarify` 事件会暂停 Agent 执行，直到收到 `ai-edit:clarify-response`

### Agent 工具集

AI Edit Agent 在 session 内使用以下 7 个工具，按强制工作流顺序执行：

| 工具 | 用途 | 调用时机 |
|------|------|---------|
| `doc_read` | 读取文档内容（带行号） | 必须首先调用 |
| `doc_plan` | 意图分类（add/modify/rewrite）+ 编辑计划 | 必须在 `doc_read` 之后 |
| `clarify` | 暂停执行，向用户提问 | 意图模糊、位置不明、破坏性操作时 |
| `doc_edit` | 搜索替换式精确编辑 | 大多数修改场景 |
| `doc_insert` | 在指定位置插入内容（`after_text` 或 `at_line`） | 需要在特定位置添加内容 |
| `doc_append` | 追加内容到文档末尾 | 总结、续写、新增章节 |
| `doc_rewrite` | ⚠️ 整文档重写（有严格前置条件） | 仅翻译或用户显式要求重写 |

- `doc_rewrite` 触发条件：`doc_plan` intent 为 `rewrite` + 用户命令含重写关键词 + 变更比 >50%
- `clarify` 结果会缓存到 session preferences，同 session 相同问题不重复询问
- 最大编辑轮次：5 轮

### Renderer 侧状态

- Store：`useAiEditStore`（`src/renderer/src/store/useAiEditStore.ts`）
- 状态机：`idle → running → reviewing → idle`，其中用户动作通过 `resolution = accepted | rejected` 触发收尾提交/回滚
- 流事件消费：store `handleStreamEvent` 按 `kind` 分发更新
- Review 计算：`NotesEditorShell` 保留 AI 编辑前的 ProseMirror doc snapshot，对比 `originalDocJson` 与 `modifiedDocJson`，通过 `prosemirror-changeset` 生成 `AiSuggestion[]`
- 编辑器集成：`NotesEditorShell` 将 AI 结果作为当前 ProseMirror doc，`aiDiffPlugin` 通过 Decoration 渲染 suggestion（绿色插入 / 红色删除 / 单条 accept-reject 操作）
- UI 组件：`AiEditBar`（输入栏）、`AiDiffReviewBar`（accept/reject 栏）、`AiProgressBar`（进度条）、`AiClarifyCard`（询问卡片）
