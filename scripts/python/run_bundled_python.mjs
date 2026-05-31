import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const [, , script, ...args] = process.argv
if (!script) {
  throw new Error('Usage: node scripts/python/run_bundled_python.mjs <script.py> [...args]')
}

const runtimeState = path.resolve('.doiy', 'runtime')
for (const directory of ['cache/pip', 'cache/pycache', 'tmp', 'userbase']) {
  fs.mkdirSync(path.join(runtimeState, directory), { recursive: true })
}
const env = {
  ...process.env,
  PIP_CACHE_DIR: path.join(runtimeState, 'cache', 'pip'),
  PIP_CONFIG_FILE: process.platform === 'win32' ? 'NUL' : '/dev/null',
  PIP_DISABLE_PIP_VERSION_CHECK: '1',
  PIP_NO_INPUT: '1',
  PYTHONNOUSERSITE: '1',
  PYTHONHOME: '',
  PYTHONPATH: '',
  PYTHONPYCACHEPREFIX: path.join(runtimeState, 'cache', 'pycache'),
  PYTHONUSERBASE: path.join(runtimeState, 'userbase'),
  TMPDIR: path.join(runtimeState, 'tmp'),
  TEMP: path.join(runtimeState, 'tmp'),
  TMP: path.join(runtimeState, 'tmp'),
  XDG_CACHE_HOME: path.join(runtimeState, 'cache'),
}
const platformDir = `${process.platform}-${process.arch}`
const bundledPython = process.platform === 'win32'
  ? path.resolve('vendor', 'runtime', 'python', platformDir, 'python.exe')
  : path.resolve('vendor', 'runtime', 'python', platformDir, 'bin', 'python3')
const result = spawnSync(bundledPython, ['-B', '-I', script, ...args], { env, stdio: 'inherit' })
if (result.error) {
  throw result.error
}
process.exit(result.status ?? 1)
