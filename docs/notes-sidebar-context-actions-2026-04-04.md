# Notes 侧边栏交互增强（2026-04-04）

## 本次目标
- 将 Notes 侧边栏动效调整为更偏 iOS 的“柔和过渡”风格。
- 为笔记列表项增加右键菜单：重命名、删除、添加到知识库。
- “添加到知识库”支持在右键菜单中通过二级菜单每次选择目标文件夹。

## 关键改动

### 1) Notes 动效调优（iOS 风格）
文件：`src/renderer/src/components/notes/NotesSidebar.tsx`

- 列表项入场/退场幅度进一步减小：
  - `initial` / `exit` 使用更小 `y` 与 `scale` 变化，降低跳变感。
- 布局重排改为更柔和弹簧参数：
  - `stiffness: 280, damping: 30, mass: 1.05`
- 新建按钮 hover/tap 微交互调整为更克制幅度：
  - `hover: 1.015`
  - `tap: 0.985`
- 保留 `useReducedMotion` 分支，系统减少动态效果时降级动画。

### 2) Notes 右键菜单
文件：`src/renderer/src/components/notes/NotesSidebar.tsx`

- 在列表项增加 `onContextMenu`，弹出上下文菜单。
- 菜单支持：
  - 点击外部关闭
  - `Esc` 关闭
- 菜单项：
  - **重命名**：弹出 `KnowledgeModal` 输入新标题
  - **删除**：复用现有删除流程
  - **添加到知识库**：展示二级菜单（文件夹树）并选择目标文件夹

### 3) Notes Store 新增重命名 action
文件：`src/renderer/src/store/useNotesStore.ts`

- 新增 `renameNote(id, title)`，封装 `window.workbench.updateNote(id, { title })`。
- 更新列表、当前笔记与已持久化快照，保持编辑区与侧边栏一致。

### 4) Knowledge 新增“从文本创建文档”能力

#### Main IPC
- `src/main/ipc/channels.ts`
  - 新增：`knowledge:create-document-from-text`
- `src/main/ipc/handlers/knowledge.ts`
  - 新增 handler，参数：`folderId`, `originalName`, `content`

#### Main Service
- `src/main/services/knowledge/DocumentService.ts`
  - 新增 `createDocumentFromText(folderId, originalName, content)`：
    - 内容写入 `.md` 文件
    - 写入 `documents` 表
    - 返回标准 `Document`
- `src/main/services/knowledge/index.ts`
  - 导出 `createDocumentFromText`

#### Preload / Types / Renderer Store
- `src/preload/index.ts`
  - 暴露 `createDocumentFromText(folderId, originalName, content)`
- `src/types/electron.d.ts`
  - 补充 WorkbenchApi 类型声明
- `src/renderer/src/store/useKnowledgeStore.ts`
  - 新增 `createDocumentFromText` action，供 Notes 组件调用

## 交互说明
- “添加到知识库”采用二级菜单直接选择文件夹，不使用额外弹窗步骤。
- 当前仓库未接入 `@radix-ui/react-context-menu` / shadcn ContextMenu 组件，故沿用现有自定义上下文菜单模式以保持一致性与最小改动。

## 验证清单
1. Notes 页面连续新增/删除笔记，观察过渡是否平滑。
2. 右键笔记项可见三个操作：重命名、添加到知识库、删除。
3. 重命名后，侧边栏与编辑器标题同步更新。
4. “添加到知识库”通过二级菜单选择文件夹后，目标文件夹中出现对应 `.md` 文档。
5. 系统开启“减少动态效果”后，动画降级生效。
