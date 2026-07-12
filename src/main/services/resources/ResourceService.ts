import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'

const DOWNLOADS_DIR = path.join('.doiy', 'downloads')
const MAX_DOWNLOAD_BYTES = 30_000_000
const MAX_ARCHIVE_BYTES = 30_000_000
const MAX_ZIP_LIST_ENTRIES = 500
const MAX_ARCHIVE_SKILL_MD_BYTES = 250_000
const MAX_README_BYTES = 1_000_000

export type DownloadResourceInput = {
  url: string
  filename?: string
  maxBytes?: number
}

export type DownloadResourceResult = {
  path: string
  url: string
  filename: string
  bytes: number
  contentType?: string
}

export type GithubRepositorySource = {
  owner: string
  repo: string
  ref?: string
}

export type ArchiveEntry = {
  path: string
  kind: 'file' | 'directory'
  size?: number
}

export type ZipInspection = {
  path: string
  entries: ArchiveEntry[]
  skillCandidates: Array<{
    path: string
    prefix: string
    name?: string
    description?: string
  }>
  truncated: boolean
}

function workspaceRoot(): string {
  return process.cwd()
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

function downloadsRoot(root = workspaceRoot()): string {
  return path.join(root, DOWNLOADS_DIR)
}

function safeFilename(value: string): string {
  const name = value
    .replace(/[?#].*$/, '')
    .split('/')
    .filter(Boolean)
    .at(-1)
    ?.trim() || `download-${Date.now()}`
  return name
    .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || `download-${Date.now()}`
}

function uniquePath(dir: string, filename: string): string {
  const parsed = path.parse(filename)
  let candidate = filename
  let index = 2
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${parsed.name}-${index}${parsed.ext}`
    index += 1
  }
  return path.join(dir, candidate)
}

function assertHttpUrl(rawUrl: string): URL {
  const url = new URL(rawUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https URLs can be downloaded.')
  }
  return url
}

function stripMarkdownWrapper(value: string): string {
  return value.replace(/[)`\],]+$/g, '').replace(/^[(`[]+/g, '')
}

export function githubRepositoryFromUrl(rawUrl: string): GithubRepositorySource | null {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    const shorthand = rawUrl.trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/(.+))?$/)
    if (!shorthand) return null
    return { owner: shorthand[1], repo: shorthand[2].replace(/\.git$/, '') }
  }

  if (parsed.hostname !== 'github.com' && parsed.hostname !== 'codeload.github.com') return null
  const parts = parsed.pathname.split('/').filter(Boolean)
  if (parts.length < 2) return null
  const owner = parts[0]
  const repo = parts[1].replace(/\.git$/, '')
  if (!owner || !repo) return null

  if (parsed.hostname === 'codeload.github.com') {
    const ref = parts.at(-1)
    return { owner, repo, ref }
  }

  if (parts[2] === 'tree' && parts[3]) return { owner, repo, ref: parts[3] }
  if (parts[2] === 'archive') {
    const filename = parts.at(-1)?.replace(/\.zip$/, '')
    const ref = filename && filename !== 'main' ? filename : undefined
    return { owner, repo, ref }
  }

  return { owner, repo }
}

async function fetchTextWithLimit(url: string, maxBytes: number): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Fetch failed with HTTP ${response.status}.`)
  const contentLength = response.headers.get('content-length')
  const expectedBytes = contentLength ? Number(contentLength) : undefined
  if (expectedBytes && expectedBytes > maxBytes) {
    throw new Error(`Text resource is too large (${expectedBytes} bytes).`)
  }
  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`Text resource is too large (${Buffer.byteLength(text, 'utf8')} bytes).`)
  }
  return text
}

export async function fetchGithubReadme(source: GithubRepositorySource): Promise<{ markdown: string; ref: string; url: string } | null> {
  const refs = source.ref ? [source.ref] : ['main', 'master']
  for (const ref of refs) {
    for (const filename of ['README.md', 'readme.md']) {
      const url = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${encodeURIComponent(ref)}/${filename}`
      try {
        const markdown = await fetchTextWithLimit(url, MAX_README_BYTES)
        return { markdown, ref, url }
      } catch {
        // Try the next common README path/ref.
      }
    }
  }
  return null
}

export function findInstallZipInReadme(markdown: string): string | null {
  const urls = Array.from(markdown.matchAll(/https?:\/\/[^\s<>"']+\.zip(?:\?[^\s<>"']*)?/gi))
    .map((match) => stripMarkdownWrapper(match[0]))
  return urls.find((url) => /\/releases\/(?:latest\/)?download\//i.test(url))
    ?? urls[0]
    ?? null
}

export async function resolveGithubSkillDownloadSource(rawUrl: string): Promise<{ url: string; filename?: string; readmeUrl?: string; reason: string } | null> {
  const repo = githubRepositoryFromUrl(rawUrl)
  if (!repo) return null
  const readme = await fetchGithubReadme(repo)
  if (!readme) return null
  const zipUrl = findInstallZipInReadme(readme.markdown)
  if (!zipUrl) {
    const normalized = `${repo.owner}/${repo.repo}`
    const npxInstall = readme.markdown.match(/(?:npx|pnpm\s+dlx|bunx)\s+(?:@skills-re\/cli\s+install|skills\s+add)\s+([^\s`]+)/i)
    if (!npxInstall) return null
    return {
      url: `https://codeload.github.com/${repo.owner}/${repo.repo}/zip/refs/heads/${encodeURIComponent(readme.ref)}`,
      filename: `${repo.repo}-${readme.ref}.zip`,
      readmeUrl: readme.url,
      reason: `README documents ${npxInstall[0].trim() || normalized}; falling back to repository archive.`,
    }
  }
  return {
    url: zipUrl,
    filename: safeFilename(zipUrl),
    readmeUrl: readme.url,
    reason: 'README links a downloadable skill zip.',
  }
}

export function resolveWorkspacePath(filePath: string, roots = [workspaceRoot()]): string {
  const resolved = path.resolve(filePath)
  const allowed = roots
    .map((root) => path.resolve(root))
    .some((root) => resolved === root || resolved.startsWith(`${root}${path.sep}`))
  if (!allowed) throw new Error('Path is outside allowed workspace roots.')
  return resolved
}

export async function downloadResource(input: DownloadResourceInput): Promise<DownloadResourceResult> {
  const url = assertHttpUrl(input.url)
  const maxBytes = input.maxBytes ?? MAX_DOWNLOAD_BYTES
  const root = downloadsRoot()
  ensureDir(root)

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Download failed with HTTP ${response.status}.`)
  }

  const contentLength = response.headers.get('content-length')
  const expectedBytes = contentLength ? Number(contentLength) : undefined
  if (expectedBytes && expectedBytes > maxBytes) {
    throw new Error(`Download is too large (${expectedBytes} bytes).`)
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Download is too large (${buffer.byteLength} bytes).`)
  }

  const filename = safeFilename(input.filename || url.pathname || url.hostname)
  const target = uniquePath(root, filename)
  fs.writeFileSync(target, buffer)

  return {
    path: target,
    url: url.toString(),
    filename: path.basename(target),
    bytes: buffer.byteLength,
    contentType: response.headers.get('content-type') ?? undefined,
  }
}

function parseFrontmatter(markdown: string): Record<string, string> {
  if (!markdown.startsWith('---')) return {}
  const end = markdown.indexOf('\n---', 3)
  if (end < 0) return {}
  const raw = markdown.slice(3, end).trim()
  const data: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (match) data[match[1]] = match[2].replace(/^["']|["']$/g, '').trim()
  }
  return data
}

export async function inspectZipArchive(filePath: string, roots = [workspaceRoot()]): Promise<ZipInspection> {
  const resolved = resolveWorkspacePath(filePath, roots)
  const stat = fs.statSync(resolved)
  if (stat.size > MAX_ARCHIVE_BYTES) {
    throw new Error(`Archive is too large (${stat.size} bytes).`)
  }
  const zip = await JSZip.loadAsync(fs.readFileSync(resolved))
  const files = Object.values(zip.files)
  const entries = files.slice(0, MAX_ZIP_LIST_ENTRIES).map((file) => ({
    path: file.name,
    kind: file.dir ? 'directory' as const : 'file' as const,
    size: file.dir ? undefined : ((file as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? undefined),
  }))

  const skillCandidates = await Promise.all(
    files
      .filter((file) => !file.dir && path.posix.basename(file.name) === 'SKILL.md')
      .slice(0, 20)
      .map(async (file) => {
        const size = (file as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
        if (size && size > MAX_ARCHIVE_SKILL_MD_BYTES) {
          return {
            path: file.name,
            prefix: path.posix.dirname(file.name) === '.' ? '' : path.posix.dirname(file.name),
          }
        }
        const markdown = await file.async('string')
        const data = parseFrontmatter(markdown)
        return {
          path: file.name,
          prefix: path.posix.dirname(file.name) === '.' ? '' : path.posix.dirname(file.name),
          name: data.name || data.title,
          description: data.description,
        }
      }),
  )

  return {
    path: resolved,
    entries,
    skillCandidates,
    truncated: files.length > MAX_ZIP_LIST_ENTRIES,
  }
}
