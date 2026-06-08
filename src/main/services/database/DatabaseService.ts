import path from 'node:path'
import fs from 'node:fs'
import Database from 'better-sqlite3'
import type { App } from 'electron'
import { normalizeNoteContent } from '@/shared/editor/config'
import { getLogger } from '../logging/LoggerService'

const DB_FILE = 'doiy.db'
const logger = getLogger('database')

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

  if (userVersion < 5) {
    migrateToV5(database)
  }

  if (userVersion < 6) {
    migrateToV6(database)
  }

  if (userVersion < 7) {
    migrateToV7(database)
  }

  if (userVersion < 8) {
    migrateToV8(database)
  }

  if (userVersion < 9) {
    migrateToV9(database)
  }

  if (userVersion < 10) {
    migrateToV10(database)
  }

  if (userVersion < 11) {
    migrateToV11(database)
  }

  if (userVersion < 12) {
    migrateToV12(database)
  }

  if (userVersion < 13) {
    migrateToV13(database)
  }

  if (userVersion < 14) {
    migrateToV14(database)
  }

  if (userVersion < 15) {
    migrateToV15(database)
  }

  if (userVersion < 16) {
    migrateToV16(database)
  }

  if (userVersion < 17) {
    migrateToV17(database)
  }

  if (userVersion < 18) {
    migrateToV18(database)
  }
}

function migrateToV18(database: Database.Database): void {
  ensureChatAgentMessageSchema(database)
  ensureChatOperationSchema(database)
  database.pragma('user_version = 18')
}

function migrateToV17(database: Database.Database): void {
  ensureChatAgentMessageSchema(database)
  ensureChatOperationSchema(database)

  database.pragma('user_version = 17')
}

function ensureChatAgentMessageSchema(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_agent_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      message_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
    );
  `)

  if (!tableHasColumn(database, 'chat_agent_messages', 'run_id')) {
    database.exec('ALTER TABLE chat_agent_messages ADD COLUMN run_id TEXT')
  }
  if (!tableHasColumn(database, 'chat_agent_messages', 'turn_id')) {
    database.exec('ALTER TABLE chat_agent_messages ADD COLUMN turn_id TEXT')
  }
  if (!tableHasColumn(database, 'chat_agent_messages', 'status')) {
    database.exec("ALTER TABLE chat_agent_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'committed'")
  }
  if (!tableHasColumn(database, 'chat_agent_messages', 'seq')) {
    database.exec('ALTER TABLE chat_agent_messages ADD COLUMN seq INTEGER NOT NULL DEFAULT 0')
  }
  if (!tableHasColumn(database, 'chat_agent_messages', 'committed_at')) {
    database.exec('ALTER TABLE chat_agent_messages ADD COLUMN committed_at INTEGER')
  }

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_chat_agent_messages_session_created
      ON chat_agent_messages(session_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_chat_agent_messages_session_status_seq
      ON chat_agent_messages(session_id, status, seq ASC, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_chat_agent_messages_run
      ON chat_agent_messages(run_id);
  `)
}

function ensureChatOperationSchema(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_operations (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      stream_id TEXT,
      message_id TEXT,
      parent_id TEXT,
      turn_id TEXT,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT,
      context_json TEXT,
      error_code TEXT,
      error_message TEXT,
      started_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      finished_at INTEGER,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
    );
  `)

  if (tableHasColumn(database, 'chat_operations', 'id') && !tableHasColumn(database, 'chat_operations', 'turn_id')) {
    database.exec('ALTER TABLE chat_operations ADD COLUMN turn_id TEXT')
  }

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_chat_operations_session_updated
      ON chat_operations(session_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_operations_stream
      ON chat_operations(stream_id);
    CREATE INDEX IF NOT EXISTS idx_chat_operations_message
      ON chat_operations(message_id);
    CREATE INDEX IF NOT EXISTS idx_chat_operations_parent
      ON chat_operations(parent_id);
    CREATE INDEX IF NOT EXISTS idx_chat_operations_turn
      ON chat_operations(turn_id);
    CREATE INDEX IF NOT EXISTS idx_chat_operations_status
      ON chat_operations(status);
  `)
}

function migrateToV16(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_agent_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      message_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_agent_messages_session_created
      ON chat_agent_messages(session_id, created_at ASC);
  `)

  database.pragma('user_version = 16')
}

function migrateToV15(database: Database.Database): void {
  database.exec(`
    DELETE FROM notes;
  `)

  database.pragma('user_version = 15')
}

function migrateToV14(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS wiki_source_status (
      source_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      error_code TEXT,
      error_message TEXT,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (source_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_wiki_source_status_status ON wiki_source_status(status);
  `)

  database.pragma('user_version = 14')
}

function migrateToV13(database: Database.Database): void {
  database.exec(`
    DELETE FROM annotation_events;
    DELETE FROM annotation_comments;
    DELETE FROM annotations;

    DELETE FROM citations
    WHERE document_id IN (
      SELECT id FROM documents WHERE file_type = 'note'
    );

    DELETE FROM embeddings
    WHERE chunk_id IN (
      SELECT id FROM chunks
      WHERE document_id IN (
        SELECT id FROM documents WHERE file_type = 'note'
      )
    );

    DELETE FROM chunks
    WHERE document_id IN (
      SELECT id FROM documents WHERE file_type = 'note'
    );

    DELETE FROM document_index_status
    WHERE document_id IN (
      SELECT id FROM documents WHERE file_type = 'note'
    );

    DELETE FROM documents WHERE file_type = 'note';
    DELETE FROM notes;
  `)

  database.pragma('user_version = 13')
}

function migrateToV12(database: Database.Database): void {
  if (!tableHasColumn(database, 'chunks', 'start_offset')) {
    database.exec('ALTER TABLE chunks ADD COLUMN start_offset INTEGER NOT NULL DEFAULT 0')
  }
  if (!tableHasColumn(database, 'chunks', 'end_offset')) {
    database.exec('ALTER TABLE chunks ADD COLUMN end_offset INTEGER NOT NULL DEFAULT 0')
  }
  if (!tableHasColumn(database, 'chunks', 'offset_scope')) {
    database.exec("ALTER TABLE chunks ADD COLUMN offset_scope TEXT NOT NULL DEFAULT 'document'")
  }
  if (!tableHasColumn(database, 'citations', 'chunk_id')) {
    database.exec('ALTER TABLE citations ADD COLUMN chunk_id TEXT')
  }
  if (!tableHasColumn(database, 'citations', 'start_offset')) {
    database.exec('ALTER TABLE citations ADD COLUMN start_offset INTEGER')
  }
  if (!tableHasColumn(database, 'citations', 'end_offset')) {
    database.exec('ALTER TABLE citations ADD COLUMN end_offset INTEGER')
  }
  if (!tableHasColumn(database, 'citations', 'offset_scope')) {
    database.exec("ALTER TABLE citations ADD COLUMN offset_scope TEXT")
  }

  database.exec(`
    UPDATE chunks
    SET offset_scope = CASE
      WHEN region_type = 'page' THEN 'region'
      ELSE 'document'
    END
    WHERE offset_scope IS NULL OR offset_scope = ''
  `)
  database.exec(`
    UPDATE citations
    SET offset_scope = COALESCE(offset_scope, 'document')
  `)

  database.pragma('user_version = 12')
}

function migrateToV11(database: Database.Database): void {
  if (!tableHasColumn(database, 'chunks', 'chunk_identity')) {
    database.exec('ALTER TABLE chunks ADD COLUMN chunk_identity TEXT')
  }
  if (!tableHasColumn(database, 'chunks', 'region_type')) {
    database.exec("ALTER TABLE chunks ADD COLUMN region_type TEXT NOT NULL DEFAULT 'section'")
  }
  if (!tableHasColumn(database, 'chunks', 'region_key')) {
    database.exec("ALTER TABLE chunks ADD COLUMN region_key TEXT NOT NULL DEFAULT 'section:root'")
  }
  if (!tableHasColumn(database, 'chunks', 'region_hash')) {
    database.exec("ALTER TABLE chunks ADD COLUMN region_hash TEXT NOT NULL DEFAULT ''")
  }

  database.exec(`
    UPDATE chunks
    SET chunk_identity = lower(hex(randomblob(16)))
    WHERE chunk_identity IS NULL OR chunk_identity = ''
  `)

  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_document_identity
      ON chunks(document_id, chunk_identity);
    CREATE INDEX IF NOT EXISTS idx_chunks_region
      ON chunks(document_id, region_type, region_key);

    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts
      USING fts5(
        chunk_id UNINDEXED,
        document_id UNINDEXED,
        content,
        section_title,
        tokenize = 'unicode61'
      );
  `)

  database.exec(`
    INSERT INTO chunks_fts (chunk_id, document_id, content, section_title)
    SELECT id, document_id, content, COALESCE(section_title, '')
    FROM chunks
    WHERE id NOT IN (SELECT chunk_id FROM chunks_fts)
  `)

  database.pragma('user_version = 11')
}

function migrateToV10(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      token_count INTEGER,
      char_count INTEGER NOT NULL,
      start_offset INTEGER NOT NULL DEFAULT 0,
      end_offset INTEGER NOT NULL DEFAULT 0,
      offset_scope TEXT NOT NULL DEFAULT 'document',
      page INTEGER,
      paragraph INTEGER,
      section_title TEXT,
      document_name TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);
    CREATE INDEX IF NOT EXISTS idx_chunks_document_index ON chunks(document_id, chunk_index);
    CREATE INDEX IF NOT EXISTS idx_chunks_hash ON chunks(content_hash);

    CREATE TABLE IF NOT EXISTS embeddings (
      chunk_id TEXT PRIMARY KEY,
      model_name TEXT NOT NULL,
      dimensions INTEGER NOT NULL,
      vector_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (chunk_id) REFERENCES chunks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_embeddings_model ON embeddings(model_name);

    CREATE TABLE IF NOT EXISTS document_index_status (
      document_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      content_version TEXT,
      indexed_version TEXT,
      active_job_id TEXT,
      last_indexed_at INTEGER,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_document_index_status_status ON document_index_status(status);
  `)

  database.pragma('user_version = 10')
}

function migrateToV9(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_source TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_message_at INTEGER NOT NULL,
      archived_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_chat_sessions_last_message_at
      ON chat_sessions(last_message_at DESC);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      parts_json TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_message_id TEXT,
      error_code TEXT,
      error_message TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created
      ON chat_messages(session_id, created_at ASC);

    CREATE INDEX IF NOT EXISTS idx_chat_messages_status
      ON chat_messages(status)
  `)

  database.pragma('user_version = 9')
}

function tableHasColumn(database: Database.Database, tableName: string, columnName: string): boolean {
  const columns = database.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  return columns.some((column) => column.name === columnName)
}

function migrateToV8(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      status TEXT NOT NULL,
      anchor_version INTEGER NOT NULL,
      anchor_payload_json TEXT NOT NULL,
      confidence REAL,
      created_by TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      resolved_at INTEGER,
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_annotations_note_updated ON annotations(note_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_annotations_note_status ON annotations(note_id, status);
    CREATE INDEX IF NOT EXISTS idx_annotations_created_at ON annotations(created_at DESC);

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

    CREATE TABLE IF NOT EXISTS annotation_events (
      id TEXT PRIMARY KEY,
      annotation_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_payload_json TEXT,
      actor TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (annotation_id) REFERENCES annotations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_annotation_events_annotation_created
      ON annotation_events(annotation_id, created_at ASC)
  `)

  database.pragma('user_version = 8')
}

function migrateToV7(database: Database.Database): void {
  if (!tableHasColumn(database, 'agent_jobs', 'attempt')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0')
  }

  if (!tableHasColumn(database, 'agent_jobs', 'max_attempts')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 1')
  }

  if (!tableHasColumn(database, 'agent_jobs', 'next_retry_at')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN next_retry_at INTEGER')
  }

  database.exec('CREATE INDEX IF NOT EXISTS idx_agent_jobs_next_retry_at ON agent_jobs(next_retry_at)')

  database.exec(`
    CREATE TABLE IF NOT EXISTS agent_job_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `)

  database.exec('CREATE INDEX IF NOT EXISTS idx_agent_job_idempotency_job ON agent_job_idempotency(job_id)')

  database.pragma('user_version = 7')
}

function migrateToV6(database: Database.Database): void {
  if (!tableHasColumn(database, 'agent_jobs', 'run_id')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN run_id TEXT')
  }

  if (!tableHasColumn(database, 'agent_jobs', 'started_at')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN started_at INTEGER')
  }

  if (!tableHasColumn(database, 'agent_jobs', 'finished_at')) {
    database.exec('ALTER TABLE agent_jobs ADD COLUMN finished_at INTEGER')
  }

  database.exec('CREATE INDEX IF NOT EXISTS idx_agent_jobs_run_id ON agent_jobs(run_id)')
  database.pragma('user_version = 6')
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
 * Migration to V4: Normalize legacy note content into the editor JSON format at startup.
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
        logger.warn({ noteId: item.id, error }, 'skip note content migration')
      }
    }
  })

  migrateRows(rows)
  database.pragma(`user_version = 4`)
}

/**
 * Migration to V5: Agent runtime tables.
 */
function migrateToV5(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      error_code TEXT,
      error_message TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_agent_runs_job ON agent_runs(job_id);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_status ON agent_runs(status);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_started ON agent_runs(started_at DESC);

    CREATE TABLE IF NOT EXISTS agent_jobs (
      id TEXT PRIMARY KEY,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      result_json TEXT,
      error_code TEXT,
      error_message TEXT,
      trace_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_jobs_status ON agent_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_agent_jobs_type ON agent_jobs(task_type);
    CREATE INDEX IF NOT EXISTS idx_agent_jobs_created ON agent_jobs(created_at DESC);

    CREATE TABLE IF NOT EXISTS citations (
      id TEXT PRIMARY KEY,
      answer_run_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      page INTEGER,
      paragraph INTEGER,
      quote TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_citations_run ON citations(answer_run_id);
    CREATE INDEX IF NOT EXISTS idx_citations_document ON citations(document_id);

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT,
      content TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.5,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at DESC);
  `)

  database.pragma(`user_version = 5`)
}
