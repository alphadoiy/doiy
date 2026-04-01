# 文件上传功能开发记录

**日期**: 2026-04-01  
**功能**: 知识库文件上传与管理

---

## 功能概述

为 Doiy 知识库实现文件上传功能，支持 PDF 和 Markdown 文件的导入与管理。采用虚拟文件夹架构，将文件统一存储并通过 SQLite 数据库管理元数据和层级关系。

### 设计决策

| 决策项 | 选择 | 理由 |
|--------|------|------|
| 存储策略 | 复制到应用数据目录 | 便于备份、索引、跨设备同步 |
| 文件命名 | UUID | 避免文件名冲突，支持重命名 |
| 数据库 | SQLite (better-sqlite3) | 轻量、本地优先、无需服务 |
| 文件夹管理 | 虚拟文件夹 (数据库层级) | 灵活的组织结构，支持跨文件夹引用 |
| 上传方式 | 点击按钮 + 拖拽 | 覆盖常见上传场景 |

---

## 架构设计

### 存储路径

```
~/Library/Application Support/doiy/
├── doiy.db           # SQLite 数据库
└── files/            # 文件存储目录
    ├── <uuid>.pdf
    └── <uuid>.md
```

### 数据库 Schema

```sql
-- 文件夹表
CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 文档表
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  file_type TEXT NOT NULL,          -- 'pdf' | 'md'
  file_size INTEGER NOT NULL,
  storage_path TEXT NOT NULL,        -- 相对于 files/ 目录
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### 服务层架构

```
src/main/services/
├── database/
│   └── DatabaseService.ts    # SQLite 初始化与迁移
├── files/
│   └── FileStorageService.ts # 文件复制、UUID命名、清理
└── knowledge/
    ├── FolderService.ts      # 文件夹 CRUD
    └── DocumentService.ts    # 文档上传、删除、对话框集成
```

---

## IPC 接口

新增 11 个 IPC 通道（详见 `docs/references/ipc-contract.md` v0.4）：

| 通道 | 功能 |
|------|------|
| `knowledge:listFolders` | 获取文件夹树和扁平列表 |
| `knowledge:createFolder` | 创建文件夹 |
| `knowledge:renameFolder` | 重命名文件夹 |
| `knowledge:deleteFolder` | 删除文件夹（级联删除子内容） |
| `knowledge:listDocuments` | 获取文件夹内的文档列表 |
| `knowledge:uploadDocuments` | 打开系统对话框上传文件 |
| `knowledge:uploadFromPaths` | 从指定路径上传（拖拽） |
| `knowledge:deleteDocument` | 删除文档（同时删除物理文件） |
| `knowledge:renameDocument` | 重命名文档 |
| `knowledge:moveDocument` | 移动文档到其他文件夹 |
| `knowledge:getDocumentPath` | 获取文档物理路径 |

---

## 状态管理

### useKnowledgeStore

重构为完全由 IPC 驱动的状态管理：

```typescript
interface KnowledgeState {
  folderTree: FolderWithChildren[];  // 树形结构
  folderMap: Map<string, Folder>;    // 扁平索引
  documents: Document[];             // 当前文件夹文档
  currentFolderId: string | null;
  history: HistoryEntry[];
  historyIndex: number;
  viewMode: "grid" | "list";
  searchQuery: string;
  isLoading: boolean;
  error: string | null;
}
```

### 工具函数

为避免 selector 返回新数组引用导致的无限渲染，提取为工具函数供组件 `useMemo` 使用：

- `findChildrenFolders(tree, parentId)` - 查找子文件夹
- `buildBreadcrumb(folderId, folderMap)` - 构建面包屑路径

---

## 关键实现细节

### 1. Electron Native Module 重编译

`better-sqlite3` 是 native Node 模块，需针对 Electron 的 Node 版本重编译：

```bash
pnpm add -D @electron/rebuild
pnpm exec electron-rebuild -f -w better-sqlite3
```

### 2. 拖拽上传

Electron 环境下，`File` 对象包含 `path` 属性用于获取文件系统路径：

```typescript
const handleDrop = async (e: React.DragEvent) => {
  const files = Array.from(e.dataTransfer.files);
  const filePaths = files.map((f) => (f as File & { path: string }).path);
  await uploadFromPaths(filePaths);
};
```

### 3. 级联删除

数据库外键使用 `ON DELETE CASCADE`，删除文件夹时自动删除子文件夹和文档记录。物理文件通过 `FileStorageService.deleteFile()` 同步清理。

### 4. Zustand Selector 优化

**问题**: 返回新数组/对象的 selector 会导致 React 无限重渲染。

**解决**: 
- Store 中只保留返回原始值或稳定引用的 selector
- 复杂派生数据通过组件内 `useMemo` + 工具函数计算

```typescript
// ❌ 错误: selector 每次返回新数组
const items = useKnowledgeStore(selectCurrentItems);

// ✅ 正确: 订阅稳定数据，组件内 useMemo 派生
const folderTree = useKnowledgeStore((s) => s.folderTree);
const documents = useKnowledgeStore((s) => s.documents);
const items = useMemo(() => 
  computeItems(folderTree, documents), 
  [folderTree, documents]
);
```

---

## 文件变更清单

### 新增文件

- `src/main/services/database/DatabaseService.ts`
- `src/main/services/database/index.ts`
- `src/main/services/files/FileStorageService.ts`
- `src/main/services/files/index.ts`
- `src/main/services/knowledge/FolderService.ts`
- `src/main/services/knowledge/DocumentService.ts`
- `src/main/services/knowledge/index.ts`
- `src/main/ipc/handlers/knowledge.ts`

### 修改文件

- `src/main/index.ts` - 应用启动时初始化数据库和存储
- `src/main/ipc/channels.ts` - 新增 knowledge:* 通道常量
- `src/main/ipc/index.ts` - 注册 knowledge handlers
- `src/preload/index.ts` - 暴露 knowledge API
- `src/types/electron.d.ts` - 类型声明
- `src/renderer/src/store/useKnowledgeStore.ts` - 完全重写
- `src/renderer/src/store/index.ts` - 更新导出
- `src/renderer/src/components/knowledge/*.tsx` - UI 适配
- `docs/references/ipc-contract.md` - 更新至 v0.4

### 依赖更新

```json
{
  "dependencies": {
    "better-sqlite3": "^11.9.1",
    "uuid": "^11.1.0"
  },
  "devDependencies": {
    "@electron/rebuild": "^4.0.1",
    "@types/better-sqlite3": "^7.6.13"
  }
}
```

---

## 后续计划

- [ ] RAG 集成 - 文档内容索引与向量化
- [ ] 文档预览 - PDF/Markdown 内置查看器
- [ ] 批量操作 - 多选删除、移动
- [ ] 导入/导出 - 知识库备份与恢复
