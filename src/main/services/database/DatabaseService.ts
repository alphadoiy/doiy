import path from 'node:path'
import fs from 'node:fs'
import Database from 'better-sqlite3'
import type { App } from 'electron'

const DB_FILE = 'doiy.db'
const SCHEMA_VERSION = 1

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

  // Add future migrations here:
  // if (userVersion < 2) { migrateToV2(database) }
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

  database.pragma(`user_version = ${SCHEMA_VERSION}`)
}
