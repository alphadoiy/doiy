import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { App } from 'electron'
import { getLogDir, sanitizeLogValue } from './LoggerService'

const CHAT_LOG_ROOT = path.resolve('.doiy', 'runtime', 'chat-logs')
const MAX_LOG_LINES = 600
const MAX_CHAT_LOG_FILES = 8

type DiagnosticBundleInput = {
  sinceMinutes?: number
  streamId?: string
  sessionId?: string
  runId?: string
  note?: string
}

type LogLine = {
  file: string
  timestamp?: number
  record: unknown
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

function timestampFromRecord(record: unknown): number | undefined {
  if (!record || typeof record !== 'object') return undefined
  const value = (record as Record<string, unknown>).time ?? (record as Record<string, unknown>).timestamp
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function parseJsonlLine(file: string, line: string): LogLine {
  try {
    const record = JSON.parse(line) as unknown
    return { file, timestamp: timestampFromRecord(record), record: sanitizeLogValue(record) }
  } catch {
    return { file, record: sanitizeLogValue(line) }
  }
}

async function readRecentLines(filePath: string, maxLines = MAX_LOG_LINES): Promise<LogLine[]> {
  try {
    const content = await fs.readFile(filePath, 'utf8')
    return content
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-maxLines)
      .map((line) => parseJsonlLine(filePath, line))
  } catch {
    return []
  }
}

async function listJsonlFiles(root: string): Promise<string[]> {
  const files: string[] = []
  if (!(await fileExists(root))) return files
  const visit = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await visit(entryPath)
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(entryPath)
      }
    }
  }
  await visit(root)
  return files
}

function matchesFilter(item: LogLine, input: DiagnosticBundleInput): boolean {
  const searchable = JSON.stringify(item.record)
  return [input.streamId, input.sessionId, input.runId]
    .filter((value): value is string => Boolean(value?.trim()))
    .every((value) => searchable.includes(value))
}

function isWithinWindow(item: LogLine, cutoffMs: number): boolean {
  return item.timestamp === undefined || item.timestamp >= cutoffMs
}

function aiPrompt(input: DiagnosticBundleInput): string {
  return [
    '你是 Doiy 诊断助手。请基于此诊断包按时间线重建故障。',
    '任务：找出第一个异常事件、受影响模块、最可能根因、可验证假设、建议修改文件和回归测试。',
    '规则：不要泄露被脱敏字段；不要把后续连锁错误误判为根因；优先引用 traceId/operationId/streamId/runId/documentId 等关联字段。',
    input.note?.trim() ? `用户补充：${input.note.trim()}` : null,
  ].filter(Boolean).join('\n')
}

export async function createDiagnosticBundle(app: App, input: DiagnosticBundleInput = {}): Promise<{ path: string }> {
  const now = Date.now()
  const sinceMinutes = Math.max(1, Math.min(24 * 60, input.sinceMinutes ?? 60))
  const cutoffMs = now - sinceMinutes * 60_000
  const diagnosticsDir = path.join(app.getPath('userData'), 'diagnostics')
  await fs.mkdir(diagnosticsDir, { recursive: true })

  const mainLogPath = path.join(getLogDir(), 'doiy-main.jsonl')
  const mainLogs = (await readRecentLines(mainLogPath))
    .filter((item) => isWithinWindow(item, cutoffMs))
    .filter((item) => matchesFilter(item, input))

  const chatLogFiles = (await listJsonlFiles(CHAT_LOG_ROOT))
    .sort()
    .reverse()
    .slice(0, MAX_CHAT_LOG_FILES)
  const chatLogs = (await Promise.all(chatLogFiles.map((file) => readRecentLines(file, 220))))
    .flat()
    .filter((item) => isWithinWindow(item, cutoffMs))
    .filter((item) => matchesFilter(item, input))

  const bundle = sanitizeLogValue({
    schemaVersion: 1,
    createdAt: new Date(now).toISOString(),
    window: {
      sinceMinutes,
      filters: {
        streamId: input.streamId,
        sessionId: input.sessionId,
        runId: input.runId,
      },
    },
    app: {
      name: app.getName(),
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      paths: {
        userData: app.getPath('userData'),
        logs: getLogDir(),
        chatLogs: CHAT_LOG_ROOT,
      },
    },
    runtime: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      pid: process.pid,
      cwd: process.cwd(),
      os: {
        type: os.type(),
        release: os.release(),
        totalmem: os.totalmem(),
        freemem: os.freemem(),
      },
    },
    logs: {
      main: mainLogs,
      chat: chatLogs,
    },
    aiPrompt: aiPrompt(input),
  })

  const fileName = `diagnostic-${new Date(now).toISOString().replace(/[:.]/g, '-')}.json`
  const outputPath = path.join(diagnosticsDir, fileName)
  await fs.writeFile(outputPath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8')
  return { path: outputPath }
}
