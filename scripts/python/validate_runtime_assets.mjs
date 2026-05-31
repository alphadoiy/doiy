import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const platformDir = `${process.platform}-${process.arch}`
const runtimeRoot = path.resolve('vendor', 'runtime')
const pythonExecutable = process.platform === 'win32'
  ? path.join(runtimeRoot, 'python', platformDir, 'python.exe')
  : path.join(runtimeRoot, 'python', platformDir, 'bin', 'python3')
const wheelhouse = path.join(runtimeRoot, 'wheels', platformDir)
const runtimeStamp = path.join(runtimeRoot, 'python', platformDir, '.runtime-manifest-sha256')
const wheelhouseManifest = path.join(wheelhouse, '.wheelhouse-manifest.json')

if (!fs.existsSync(pythonExecutable)) {
  throw new Error(`Bundled Python executable is missing: ${pythonExecutable}`)
}
if (!fs.existsSync(runtimeStamp)) {
  throw new Error(`Bundled Python stamp is missing: ${runtimeStamp}`)
}
const version = spawnSync(pythonExecutable, ['--version'], { encoding: 'utf8' })
if (version.status !== 0) {
  throw new Error(`Bundled Python executable failed validation: ${version.stderr || version.error}`)
}
const wheels = fs.readdirSync(wheelhouse).filter((name) => name.endsWith('.whl'))
if (wheels.length === 0) {
  throw new Error(`Bundled Python wheelhouse is empty: ${wheelhouse}`)
}
const manifest = JSON.parse(fs.readFileSync(wheelhouseManifest, 'utf8'))
const actualWheels = Object.fromEntries(wheels.map((name) => [
  name,
  createHash('sha256').update(fs.readFileSync(path.join(wheelhouse, name))).digest('hex'),
]).sort(([left], [right]) => left.localeCompare(right)))
const expectedWheels = Object.fromEntries((manifest.wheels ?? []).map((wheel) => [wheel.name, wheel.sha256]))
const sortedExpectedWheels = Object.fromEntries(Object.entries(expectedWheels).sort(([left], [right]) => left.localeCompare(right)))
if (!manifest.wheels?.length || JSON.stringify(sortedExpectedWheels) !== JSON.stringify(actualWheels)) {
  throw new Error(`Bundled Python wheelhouse manifest is incomplete: ${wheelhouseManifest}`)
}

console.log(`Runtime assets ready for ${platformDir}: ${wheels.length} wheels`)
