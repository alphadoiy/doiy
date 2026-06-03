import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const args = process.argv.slice(2)
const packIndex = args.indexOf('--pack')
const packId = packIndex >= 0 ? args[packIndex + 1] : null
if (!packId || !/^[a-z0-9-]+$/.test(packId)) {
  throw new Error('Usage: node scripts/python/build_native_assets_manifest.mjs --pack <pack-id>')
}

const manifestName = '.native-assets-manifest.json'
const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`Native asset manifests are supported only on Apple silicon Macs, got ${platformDir}.`)
}
const root = path.resolve('vendor', 'runtime', 'capability-packs', packId, platformDir)

function sha256File(filePath) {
  const content = fs.lstatSync(filePath).isSymbolicLink()
    ? `symlink:${fs.readlinkSync(filePath)}`
    : fs.readFileSync(filePath)
  return createHash('sha256').update(content).digest('hex')
}

function listFiles(directory, base = directory) {
  const result = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      result.push(...listFiles(absolute, base))
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      const relative = path.relative(base, absolute).replace(/\\/g, '/')
      if (relative !== manifestName) result.push(relative)
    }
  }
  return result.sort((left, right) => left.localeCompare(right))
}

if (!fs.existsSync(root)) {
  throw new Error(`Capability pack assets directory is missing: ${root}`)
}
const files = listFiles(root)
if (files.length === 0) {
  throw new Error(`Capability pack assets directory is empty: ${root}`)
}
const manifest = {
  schemaVersion: 1,
  packId,
  platform: platformDir,
  files: files.map((name) => ({ name, sha256: sha256File(path.join(root, name)) })),
}
fs.writeFileSync(path.join(root, manifestName), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Native assets manifest ready: ${root} (${files.length} files)`)
