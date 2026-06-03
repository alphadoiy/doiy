import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`Media native assets are supported only on Apple silicon Macs, got ${platformDir}.`)
}
const projectRoot = path.resolve('.')
const source = process.env.DOIY_FFMPEG_BINARY ? path.resolve(process.env.DOIY_FFMPEG_BINARY) : null
const licenseSource = process.env.DOIY_FFMPEG_LICENSE_DIR ? path.resolve(process.env.DOIY_FFMPEG_LICENSE_DIR) : null
const nativeRoot = path.join(projectRoot, 'vendor', 'runtime', 'capability-packs', 'media-processing', platformDir)
const binRoot = path.join(nativeRoot, 'bin')
const licenseRoot = path.join(nativeRoot, 'licenses')
const destination = path.join(binRoot, 'ffmpeg')
const smokeRoot = path.join(projectRoot, '.doiy', 'runtime', 'build', 'media-processing')
const smokePng = path.join(smokeRoot, 'smoke.png')

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}\n${result.stderr || result.stdout || ''}`)
  return result.stdout ?? ''
}

function assertDistributableMacBinary(binary) {
  const disallowed = run('/usr/bin/otool', ['-L', binary])
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(' ')[0])
    .filter((dependency) => dependency && !dependency.startsWith('/usr/lib/') && !dependency.startsWith('/System/Library/'))
  if (disallowed.length > 0) {
    throw new Error([
      'FFmpeg binary has non-system dynamic dependencies and is not a self-contained distributable payload.',
      ...disallowed.map((dependency) => `- ${dependency}`),
      'Provide a reviewed static or otherwise self-contained build with DOIY_FFMPEG_BINARY.',
    ].join('\n'))
  }
}

if (!source || !fs.existsSync(source)) {
  throw new Error('Set DOIY_FFMPEG_BINARY to a reviewed, distributable FFmpeg binary before building media native assets.')
}
assertDistributableMacBinary(source)
fs.rmSync(binRoot, { recursive: true, force: true })
fs.rmSync(licenseRoot, { recursive: true, force: true })
fs.mkdirSync(binRoot, { recursive: true })
fs.copyFileSync(source, destination)
fs.chmodSync(destination, 0o755)
run(destination, ['-version'])
fs.mkdirSync(smokeRoot, { recursive: true })
run(destination, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=0.1', '-frames:v', '1', '-y', smokePng])
if (!fs.existsSync(smokePng) || fs.statSync(smokePng).size === 0) {
  throw new Error('FFmpeg smoke test did not create an image artifact.')
}
if (licenseSource) {
  fs.mkdirSync(licenseRoot, { recursive: true })
  for (const name of ['COPYING.LGPLv2.1', 'COPYING.LGPLv3']) {
    const file = path.join(licenseSource, name)
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(licenseRoot, name))
  }
}
run(process.execPath, [
  path.join(projectRoot, 'scripts', 'python', 'build_native_assets_manifest.mjs'),
  '--pack', 'media-processing',
])
console.log(`Media native assets ready: ${nativeRoot}`)
