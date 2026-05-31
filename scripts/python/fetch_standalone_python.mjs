import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extract } from 'tar'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..', '..')
const manifestPath = path.join(scriptDir, 'runtime-manifest.json')
const stampName = '.runtime-manifest-sha256'

function runtimePlatformDir() {
  const osName = {
    darwin: 'darwin',
    linux: 'linux',
    win32: 'win32',
  }[process.platform]
  const arch = {
    arm64: 'arm64',
    x64: 'x64',
  }[process.arch]
  if (!osName || !arch) {
    throw new Error(`Unsupported Python runtime target: ${process.platform} ${process.arch}`)
  }
  return `${osName}-${arch}`
}

function parseArgs() {
  const args = process.argv.slice(2)
  let target = runtimePlatformDir()
  let force = false
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--force') {
      force = true
    } else if (args[index] === '--target' && args[index + 1]) {
      target = args[index + 1]
      index += 1
    } else {
      throw new Error(`Unknown argument: ${args[index]}`)
    }
  }
  return { target, force }
}

function sha256(content) {
  return createHash('sha256').update(content).digest('hex')
}

function runtimePythonPath(runtimePath) {
  return process.platform === 'win32'
    ? path.join(runtimePath, 'python.exe')
    : path.join(runtimePath, 'bin', 'python3')
}

function hasUsablePython(runtimePath) {
  const result = spawnSync(runtimePythonPath(runtimePath), ['--version'], { stdio: 'ignore' })
  return !result.error && result.status === 0
}

async function download(url, destination) {
  const response = await fetch(url)
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: ${response.status} ${response.statusText}`)
  }
  await fs.writeFile(destination, Buffer.from(await response.arrayBuffer()))
}

async function main() {
  const { target, force } = parseArgs()
  const manifestContent = await fs.readFile(manifestPath)
  const manifest = JSON.parse(manifestContent.toString('utf8'))
  const artifact = manifest.artifacts[target]
  if (!artifact) {
    throw new Error(`No standalone Python artifact configured for ${target}`)
  }

  const expectedStamp = sha256(Buffer.concat([
    manifestContent,
    Buffer.from(`\ntarget:${target}\nsha256:${artifact.sha256}\n`),
  ]))
  const runtimePath = path.join(projectRoot, 'vendor', 'runtime', 'python', target)
  const stampPath = path.join(runtimePath, stampName)
  if (!force) {
    try {
      if ((await fs.readFile(stampPath, 'utf8')).trim() === expectedStamp && hasUsablePython(runtimePath)) {
        console.log(`Standalone Python already matches manifest: ${runtimePath}`)
        return
      }
    } catch {
      // Missing or stale stamp: refresh the extracted runtime.
    }
  }

  const tempRoot = path.join(projectRoot, '.doiy', 'runtime', 'tmp')
  await fs.mkdir(tempRoot, { recursive: true })
  const temp = await fs.mkdtemp(path.join(tempRoot, 'doiy-python-'))
  try {
    const archive = path.join(temp, 'python.tar.gz')
    const extracted = path.join(temp, 'extracted')
    await fs.mkdir(extracted)

    console.log(`Downloading standalone Python for ${target}...`)
    await download(artifact.url, archive)
    const actualSha256 = sha256(await fs.readFile(archive))
    if (actualSha256 !== artifact.sha256) {
      throw new Error(`SHA-256 mismatch: expected ${artifact.sha256}, got ${actualSha256}`)
    }

    await extract({ file: archive, cwd: extracted, strict: true })
    const extractedPython = path.join(extracted, 'python')
    const extractedStat = await fs.stat(extractedPython).catch(() => null)
    if (!extractedStat?.isDirectory()) {
      throw new Error('Standalone archive does not contain the expected python/ directory')
    }
    if (!hasUsablePython(extractedPython)) {
      throw new Error('Standalone archive contains an unusable Python executable')
    }

    await fs.rm(runtimePath, { recursive: true, force: true })
    await fs.mkdir(path.dirname(runtimePath), { recursive: true })
    await fs.rename(extractedPython, runtimePath)
    await fs.writeFile(stampPath, `${expectedStamp}\n`, 'utf8')
  } finally {
    await fs.rm(temp, { recursive: true, force: true })
  }

  console.log(`Standalone Python ready: ${runtimePath}`)
}

await main()
