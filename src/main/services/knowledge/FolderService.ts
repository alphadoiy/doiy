import { v4 as uuidv4 } from 'uuid'
import { getDatabase } from '../database'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Folder {
  id: string
  name: string
  parentId: string | null
  createdAt: number
  updatedAt: number
}

export interface FolderWithStats extends Folder {
  itemCount: number // 直接子项（文件夹 + 文档）数量
}

export interface FolderWithChildren extends Folder {
  children: FolderWithChildren[]
}

interface FolderRow {
  id: string
  name: string
  parent_id: string | null
  created_at: number
  updated_at: number
}

// ── Queries ───────────────────────────────────────────────────────────────────

function rowToFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * Get all folders.
 */
export function getAllFolders(): Folder[] {
  const db = getDatabase()
  const rows = db.prepare('SELECT * FROM folders ORDER BY created_at ASC').all() as FolderRow[]
  return rows.map(rowToFolder)
}

/**
 * Get folders by parent ID (null for root folders).
 */
export function getFoldersByParent(parentId: string | null): Folder[] {
  const db = getDatabase()
  const stmt = parentId === null
    ? db.prepare('SELECT * FROM folders WHERE parent_id IS NULL ORDER BY created_at ASC')
    : db.prepare('SELECT * FROM folders WHERE parent_id = ? ORDER BY created_at ASC')

  const rows = (parentId === null ? stmt.all() : stmt.all(parentId)) as FolderRow[]
  return rows.map(rowToFolder)
}

/**
 * Get a folder by ID.
 */
export function getFolderById(id: string): Folder | null {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as FolderRow | undefined
  return row ? rowToFolder(row) : null
}

/**
 * Build a tree structure from flat folder list.
 */
export function buildFolderTree(folders: Folder[]): FolderWithChildren[] {
  const map = new Map<string, FolderWithChildren>()
  const roots: FolderWithChildren[] = []

  // First pass: create all nodes
  for (const folder of folders) {
    map.set(folder.id, { ...folder, children: [] })
  }

  // Second pass: build tree
  for (const folder of folders) {
    const node = map.get(folder.id)!
    if (folder.parentId === null) {
      roots.push(node)
    } else {
      const parent = map.get(folder.parentId)
      if (parent) {
        parent.children.push(node)
      } else {
        // Orphan folder (parent deleted?), treat as root
        roots.push(node)
      }
    }
  }

  return roots
}

/**
 * Get the full folder tree.
 */
export function getFolderTree(): FolderWithChildren[] {
  const folders = getAllFolders()
  return buildFolderTree(folders)
}

// ── Mutations ─────────────────────────────────────────────────────────────────

/**
 * Create a new folder.
 */
export function createFolder(name: string, parentId: string | null = null): Folder {
  const db = getDatabase()
  const id = uuidv4()
  const now = Date.now()

  // Verify parent exists if specified
  if (parentId !== null) {
    const parent = getFolderById(parentId)
    if (!parent) {
      throw new Error(`Parent folder not found: ${parentId}`)
    }
  }

  db.prepare(`
    INSERT INTO folders (id, name, parent_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, name, parentId, now, now)

  return {
    id,
    name,
    parentId,
    createdAt: now,
    updatedAt: now
  }
}

/**
 * Rename a folder.
 */
export function renameFolder(id: string, newName: string): Folder {
  const db = getDatabase()
  const folder = getFolderById(id)

  if (!folder) {
    throw new Error(`Folder not found: ${id}`)
  }

  const now = Date.now()
  db.prepare('UPDATE folders SET name = ?, updated_at = ? WHERE id = ?').run(newName, now, id)

  return { ...folder, name: newName, updatedAt: now }
}

/**
 * Delete a folder and all its contents (cascading).
 */
export function deleteFolder(id: string): boolean {
  const db = getDatabase()
  const folder = getFolderById(id)

  if (!folder) {
    return false
  }

  // CASCADE will handle children due to foreign key constraint
  db.prepare('DELETE FROM folders WHERE id = ?').run(id)

  return true
}

/**
 * Move a folder to a new parent.
 */
export function moveFolder(id: string, newParentId: string | null): Folder {
  const db = getDatabase()
  const folder = getFolderById(id)

  if (!folder) {
    throw new Error(`Folder not found: ${id}`)
  }

  // Prevent moving folder into itself or its descendants
  if (newParentId !== null) {
    const descendants = getDescendantFolderIds(id)
    if (newParentId === id || descendants.includes(newParentId)) {
      throw new Error('Cannot move folder into itself or its descendants')
    }

    const newParent = getFolderById(newParentId)
    if (!newParent) {
      throw new Error(`Target parent folder not found: ${newParentId}`)
    }
  }

  const now = Date.now()
  db.prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?').run(
    newParentId,
    now,
    id
  )

  return { ...folder, parentId: newParentId, updatedAt: now }
}

/**
 * Get all descendant folder IDs (for move validation).
 */
function getDescendantFolderIds(folderId: string): string[] {
  const allFolders = getAllFolders()
  const result: string[] = []
  const queue = [folderId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    const children = allFolders.filter((f) => f.parentId === currentId)
    for (const child of children) {
      result.push(child.id)
      queue.push(child.id)
    }
  }

  return result
}

/**
 * Get folder statistics (item count).
 */
export function getFolderStats(folderId: string): { itemCount: number } {
  const db = getDatabase()
  
  // Count direct child folders
  const folderCount = (
    db.prepare('SELECT COUNT(*) as count FROM folders WHERE parent_id = ?').get(folderId) as { count: number }
  ).count
  
  // Count documents in this folder
  const documentCount = (
    db.prepare('SELECT COUNT(*) as count FROM documents WHERE folder_id = ?').get(folderId) as { count: number }
  ).count
  
  return { itemCount: folderCount + documentCount }
}

/**
 * Get all folders with statistics.
 */
export function getAllFoldersWithStats(): FolderWithStats[] {
  const folders = getAllFolders()
  return folders.map((folder) => ({
    ...folder,
    ...getFolderStats(folder.id)
  }))
}

// ── Initialization ────────────────────────────────────────────────────────────

/**
 * Create default folder structure if no folders exist.
 */
export function ensureDefaultFolders(): void {
  // No default folders - let users create their own structure
}
