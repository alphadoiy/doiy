import { createHash, sign } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'

const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`Capability pack packaging is supported only on Apple silicon Macs, got ${platformDir}.`)
}

function parseArgs() {
  const args = process.argv.slice(2)
  const result = {}
  for (let index = 0; index < args.length; index += 2) {
    if (!args[index]?.startsWith('--') || !args[index + 1]) throw new Error(`Invalid argument: ${args[index] ?? ''}`)
    result[args[index].slice(2)] = args[index + 1]
  }
  for (const required of ['id', 'source', 'output', 'base-url', 'provenance-url']) {
    if (!result[required]) throw new Error(`Missing --${required}`)
  }
  return result
}

async function addDirectory(zip, directory, base = directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    const relative = path.relative(base, fullPath).replaceAll(path.sep, '/')
    const stat = await fs.lstat(fullPath)
    if (entry.isDirectory()) await addDirectory(zip, fullPath, base)
    else if (entry.isSymbolicLink()) {
      zip.file(relative, await fs.readlink(fullPath), { unixPermissions: 0o120777 })
    } else if (entry.isFile()) {
      zip.file(relative, await fs.readFile(fullPath), { unixPermissions: stat.mode })
    }
  }
}

const args = parseArgs()
const privateKey = process.env.DOIY_CAPABILITY_PACK_PRIVATE_KEY
if (!privateKey) throw new Error('DOIY_CAPABILITY_PACK_PRIVATE_KEY is required.')

await fs.mkdir(args.output, { recursive: true })
const zip = new JSZip()
await addDirectory(zip, args.source)
const archive = await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE', compressionOptions: { level: 9 } })
const digest = createHash('sha256').update(archive).digest('hex')
const filename = `${args.id}-${platformDir}-${digest.slice(0, 12)}.zip`
await fs.writeFile(path.join(args.output, filename), archive)
await fs.writeFile(path.join(args.output, `${args.id}-${platformDir}.manifest.json`), `${JSON.stringify({
  archiveUrl: `${args['base-url'].replace(/\/$/, '')}/${filename}`,
  sha256: digest,
  signature: sign(null, Buffer.from(digest), privateKey).toString('base64'),
  provenanceUrl: args['provenance-url'],
  bytes: archive.byteLength,
}, null, 2)}\n`)
console.log(JSON.stringify({ id: args.id, filename, sha256: digest, bytes: archive.byteLength }, null, 2))
