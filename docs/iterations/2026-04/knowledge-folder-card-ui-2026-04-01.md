# 知识库文件夹卡片 UI 优化

**日期：** 2026-04-01  
**类型：** UI 优化  
**影响范围：** 知识库内容区文件夹卡片展示

---

## 背景

原有的文件夹卡片展示方式较为简单，图标、名称和统计信息混排在一起，视觉层次不够清晰。用户希望有更清晰的信息分区，以便快速识别文件夹内容。

## 改动内容

### 1. UI 结构重构

将文件夹卡片改为上下两部分的布局：

**上半部分（Header）：**
- 文件夹图标（72x72px 圆角矩形背景）
- 文件夹名称（居中显示，最多2行）

**下半部分（Footer）：**
- 内容数量（子文件夹 + 文档总数）
- 更新时间（相对时间格式：刚刚/N分钟前/N小时前/N天前/具体日期）

### 2. 视觉优化

- 文件夹图标增加 hover 缩放效果（scale: 1.05）
- Footer 区域添加半透明背景和顶部边框，形成明确分隔
- 优化文字大小和间距，提升可读性
- 卡片最小高度 200px，确保所有文件夹卡片高度一致

### 3. 数据统计支持

**后端改动：**
- `FolderService.ts`：新增 `getFolderStats()` 和 `getAllFoldersWithStats()` 函数
- `knowledge.ts` handler：使用 `getAllFoldersWithStats()` 返回带统计数据的文件夹列表

**类型定义：**
- 在 `Folder` 类型中添加 `itemCount?: number` 字段（可选）
- `itemCount` 统计包括直接子文件夹和文档的总数量

## 文件清单

### 修改的文件

1. **src/main/ipc/handlers/knowledge.ts**
   - 导入 `getAllFoldersWithStats`
   - 在 `knowledgeListFolders` handler 中使用带统计的版本

2. **src/main/services/knowledge/FolderService.ts**
   - 新增 `FolderWithStats` 接口
   - 新增 `getFolderStats()` 函数（查询子项数量）
   - 新增 `getAllFoldersWithStats()` 函数

3. **src/main/services/knowledge/index.ts**
   - 导出 `getAllFoldersWithStats` 和 `FolderWithStats`

4. **src/renderer/src/components/knowledge/KnowledgeCard.tsx**
   - 导入 `Files` 图标
   - 新增 `formatTimestamp()` 时间格式化函数
   - 重构文件夹卡片 JSX 结构（上下两部分）
   - 文档卡片保持原有布局不变

5. **src/renderer/src/components/knowledge/knowledge.css**
   - 新增 `.kb-card.folder` 最小高度样式
   - 新增 `.kb-card-folder-header` 样式（上半部分）
   - 新增 `.kb-card-folder-icon` 样式（图标容器 + hover 效果）
   - 新增 `.kb-card-folder-name` 样式（文件夹名称）
   - 新增 `.kb-card-folder-footer` 样式（下半部分 + 分隔线）
   - 新增 `.kb-card-folder-count` 样式（内容数量）
   - 新增 `.kb-card-folder-time` 样式（更新时间）

6. **src/renderer/src/store/useKnowledgeStore.ts**
   - `Folder` 类型添加 `itemCount?: number` 字段注释

7. **src/types/electron.d.ts**
   - `Folder` 类型添加 `itemCount?: number` 字段注释

## 技术实现细节

### 文件夹统计查询

```typescript
export function getFolderStats(folderId: string): { itemCount: number } {
  const db = getDatabase()
  
  // 统计直接子文件夹数量
  const folderCount = (
    db.prepare('SELECT COUNT(*) as count FROM folders WHERE parent_id = ?').get(folderId) as { count: number }
  ).count
  
  // 统计文件夹内文档数量
  const documentCount = (
    db.prepare('SELECT COUNT(*) as count FROM documents WHERE folder_id = ?').get(folderId) as { count: number }
  ).count
  
  return { itemCount: folderCount + documentCount }
}
```

### 时间格式化逻辑

- 7天内：显示相对时间（刚刚/N分钟前/N小时前/N天前）
- 7天外：显示具体日期（YYYY/MM/DD）

### CSS 关键样式

```css
.kb-card-folder-footer {
  padding: 12px 14px;
  border-top: 1px solid var(--kb-border);
  display: flex;
  flex-direction: column;
  gap: 7px;
  background: rgba(0, 0, 0, 0.12);
  backdrop-filter: brightness(0.95);
}
```

## 用户体验提升

1. **信息层次更清晰**：图标+名称作为主要识别区域，统计信息作为辅助信息分离显示
2. **快速识别内容规模**：一眼可见文件夹包含多少项内容
3. **活跃度感知**：通过更新时间判断文件夹的活跃程度
4. **视觉一致性**：所有文件夹卡片高度一致，网格排列整齐

## 向后兼容

- `itemCount` 字段为可选，不影响现有代码
- 文档卡片布局完全不变
- 空文件夹显示 "0 项"，不会出现异常

## 构建与测试

- ✅ TypeScript 编译通过
- ✅ 构建成功（`pnpm build`）
- ✅ 应用启动正常
- ✅ 文件夹卡片显示正常（上半部分：图标+名称，下半部分：数量+时间）

## 后续优化方向

1. **点击统计区域展开预览**：点击 Footer 可以快速预览文件夹内容（无需进入）
2. **排序选项**：支持按内容数量或更新时间排序
3. **空文件夹样式**：为空文件夹（0项）提供特殊视觉提示
4. **大数量格式化**：当内容超过 1000 项时显示为 "1K+" 等紧凑格式

---

**实施完成时间：** 2026-04-01  
**构建状态：** ✅ 通过  
**运行状态：** ✅ 正常
