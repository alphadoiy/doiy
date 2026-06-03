import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`FFmpeg native assets are supported only on Apple silicon Macs, got ${platformDir}.`)
}

const projectRoot = path.resolve('.')
const runtimeState = path.join(projectRoot, '.doiy', 'runtime', 'build', 'media-processing')
const downloadRoot = path.join(projectRoot, '.doiy', 'runtime', 'downloads')
const descriptor = JSON.parse(fs.readFileSync(path.join(projectRoot, 'scripts', 'python', 'capability-packs', 'media-processing', 'native-source.json'), 'utf8'))
const archive = path.join(downloadRoot, `ffmpeg-${descriptor.version}.tar.xz`)
const sourceRoot = path.join(runtimeState, `ffmpeg-${descriptor.version}`)
const ffmpeg = path.join(sourceRoot, 'ffmpeg')
const configStamp = path.join(sourceRoot, '.doiy-config-sha256')
const configureArgs = [
  '--disable-autodetect',
  '--disable-debug',
  '--disable-doc',
  '--disable-ffplay',
  '--disable-ffprobe',
  '--disable-shared',
  '--enable-static',
  '--enable-audiotoolbox',
  '--enable-videotoolbox',
  '--enable-zlib',
]
const configureSha256 = createHash('sha256').update(JSON.stringify(configureArgs)).digest('hex')

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`)
}

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

async function download(url, destination) {
  await new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume()
        void download(new URL(response.headers.location, url).toString(), destination).then(resolve, reject)
        return
      }
      if (response.statusCode !== 200) {
        reject(new Error(`FFmpeg source download failed with status ${response.statusCode ?? 'unknown'}.`))
        return
      }
      const file = fs.createWriteStream(destination)
      response.pipe(file)
      file.on('finish', () => file.close(resolve))
      file.on('error', reject)
    })
    request.on('error', reject)
  })
}

fs.mkdirSync(downloadRoot, { recursive: true })
fs.mkdirSync(runtimeState, { recursive: true })
if (!fs.existsSync(archive) || sha256(archive) !== descriptor.sha256) {
  fs.rmSync(archive, { force: true })
  await download(descriptor.url, archive)
}
if (sha256(archive) !== descriptor.sha256) {
  throw new Error(`FFmpeg source SHA-256 mismatch: ${archive}`)
}

if (!fs.existsSync(ffmpeg) || !fs.existsSync(configStamp) || fs.readFileSync(configStamp, 'utf8').trim() !== configureSha256) {
  fs.rmSync(sourceRoot, { recursive: true, force: true })
  run('/usr/bin/tar', ['-xf', archive, '-C', runtimeState])
  run('./configure', configureArgs, { cwd: sourceRoot })
  run('/usr/bin/make', ['-j', String(Math.max(1, Number(process.env.DOIY_BUILD_JOBS ?? 4)))], { cwd: sourceRoot })
  fs.writeFileSync(configStamp, `${configureSha256}\n`)
}

run(process.execPath, [
  path.join(projectRoot, 'scripts', 'python', 'build_media_native.mjs'),
], {
  env: {
    ...process.env,
    DOIY_FFMPEG_BINARY: ffmpeg,
    DOIY_FFMPEG_LICENSE_DIR: sourceRoot,
  },
})
