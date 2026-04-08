import path from 'node:path'
import fs from 'node:fs'
import Database from 'better-sqlite3'
import type { App } from 'electron'
import { normalizeNoteContent } from '@/shared/editor/config'

const DB_FILE = 'doiy.db'

let db: Database.Database | null = null

function getDbPath(app: App): string {
  return path.join(app.getPath('userData'), DB_FILE)
}

/**
 * Initialize the database connection and run migrations.
 * Should be called once during app startup.
 */
export function initDatabase(app: App): Database.Database {
  if (db) return db

  const dbPath = getDbPath(app)
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  runMigrations(db)

  return db
}

/**
 * Get the database instance. Throws if not initialized.
 */
export function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.')
  }
  return db
}

/**
 * Close the database connection.
 */
export function closeDatabase(): void {
  if (db) {
    db.close()
    db = null
  }
}

function runMigrations(database: Database.Database): void {
  const userVersion = database.pragma('user_version', { simple: true }) as number

  if (userVersion < 1) {
    migrateToV1(database)
  }

  if (userVersion < 2) {
    migrateToV2(database)
  }

  if (userVersion < 3) {
    migrateToV3(database)
  }

  if (userVersion < 4) {
    migrateToV4(database)
  }

  // Add future migrations here:
  // if (userVersion < 5) { migrateToV5(database) }
}

function migrateToV1(database: Database.Database): void {
  database.exec(`
    -- Folders table (virtual folder structure)
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES folders(id) ON DELETE CASCADE
    );

    -- Documents table
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
    );

    -- Indexes for common queries
    CREATE INDEX IF NOT EXISTS idx_documents_folder ON documents(folder_id);
    CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);
  `)

  database.pragma(`user_version = 1`)
}

/**
 * Migration to V2: Add thumbnail support for documents.
 */
function migrateToV2(database: Database.Database): void {
  database.exec(`
    -- Add thumbnail columns to documents table
    ALTER TABLE documents ADD COLUMN thumbnail_path TEXT;
    ALTER TABLE documents ADD COLUMN thumbnail_status TEXT DEFAULT 'pending';

    -- Create index for thumbnail status queries
    CREATE INDEX IF NOT EXISTS idx_documents_thumbnail_status ON documents(thumbnail_status);
  `)

  database.pragma(`user_version = 2`)
}

/**
 * Migration to V3: Add notes table for independent notes feature.
 */
function migrateToV3(database: Database.Database): void {
  database.exec(`
    -- Notes table
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      source_document_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (source_document_id) REFERENCES documents(id) ON DELETE SET NULL
    );

    -- Index for querying notes by update time
    CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);

    -- Index for querying notes linked to documents
    CREATE INDEX IF NOT EXISTS idx_notes_source ON notes(source_document_id);
  `)

  database.pragma(`user_version = 3`)
}

/**
 * Migration to V4: Normalize legacy note content to Lexical JSON at startup.
 */
function migrateToV4(database: Database.Database): void {
  type LegacyNoteRow = { id: string; content: string }

  const rows = database.prepare('SELECT id, content FROM notes').all() as LegacyNoteRow[]
  const updateStmt = database.prepare('UPDATE notes SET content = ? WHERE id = ?')

  const migrateRows = database.transaction((items: LegacyNoteRow[]) => {
    for (const item of items) {
      try {
        const normalized = normalizeNoteContent(item.content)
        if (normalized !== item.content) {
          updateStmt.run(normalized, item.id)
        }
      } catch (error) {
        console.warn('[DatabaseService] Skip note content migration for row:', item.id, error)
      }
    }
  })

  migrateRows(rows)
  database.pragma(`user_version = 4`)
}
