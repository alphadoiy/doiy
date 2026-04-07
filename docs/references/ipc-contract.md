# IPC Contract（当前实现）

版本：v0.6  
更新时间：2026-04-06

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
  sidebarId?: 'knowledge' | 'notes' | 'settings'
  viewerDocId?: string
  viewerUrl?: string
}
```

### tabs:new

- 请求（可选）：
```ts
{
  title?: string
  sidebarId?: 'knowledge' | 'notes' | 'settings'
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
- 成功返回（`IpcResponse<{ documents: Document[] }>`）
- 失败错误码：
  - `INVALID_PAYLOAD`
  - `LIST_DOCUMENTS_FAILED`
- 处理位置：`src/main/ipc/handlers/knowledge.ts`

### knowledge:upload-documents

- 请求：
```ts
{ folderId: string }
```
- 示例调用：
```ts
const res = await window.workbench.uploadDocuments(folderId)
```
- 行为：打开系统文件选择对话框（支持 PDF、Markdown），复制到应用数据目录并入库。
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
- 行为：从指定路径复制文件到应用数据目录并入库（用于拖拽上传）。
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
- 行为：将文本内容保存为 Markdown 文档（`.md`）并写入知识库目标文件夹。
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
- 行为：为已有笔记创建知识库文档映射（`fileType='note'`）。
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
- 行为：创建网页链接文档（`fileType='web'`），当前先写入链接占位内容并沿用现有卡片渲染。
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

### thumbnail:status-changed（主进程推送事件）

- 方向：Main -> Renderer（`ipcRenderer.on`）
- 事件载荷：
```ts
{
  documentId: string
  folderId: string
  status: 'ready' | 'failed'
}
```
- 用途：缩略图异步生成完成后通知渲染层刷新当前文件夹文档列表，替代 `setTimeout` 轮询。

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
  source_document_id: 'doc-123' // 可选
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
- 成功返回（`IpcResponse<{ success: boolean; noteId: string }>`）：
```ts
{
  ok: true
  data: { success: true, noteId: string }
  error: null
}
```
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

## 备注

- Notes 功能于 v0.5 新增，提供独立笔记域能力
- Notes 数据存储在 SQLite `notes` 表中，与知识库文档独立
- `source_document_id` 用于关联知识库文档，但 Notes 仍保持独立性
- 笔记内容以 Lexical EditorState JSON 字符串格式存储
- 服务端会在读取/写入时自动将历史 Markdown 内容迁移为 Lexical JSON
