import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`Document native assets are supported only on Apple silicon Macs, got ${platformDir}.`)
}
const projectRoot = path.resolve('.')
const homebrewPrefix = '/opt/homebrew'
const runtimeState = path.join(projectRoot, '.doiy', 'runtime', 'build', 'document-rendering')
const venv = path.join(runtimeState, 'venv')
const bundledPython = path.join(projectRoot, 'vendor', 'runtime', 'python', platformDir, 'bin', 'python3')
const venvPython = path.join(venv, 'bin', 'python3')
const nativeRoot = path.join(projectRoot, 'vendor', 'runtime', 'capability-packs', 'document-rendering', platformDir)
const wheelhouse = path.join(nativeRoot, 'wheels')
const requirements = path.join(projectRoot, 'scripts', 'python', 'capability-packs', 'document-rendering', 'requirements.txt')
const libRoot = path.join(nativeRoot, 'lib')
const configRoot = path.join(nativeRoot, 'etc', 'fonts')
const smokePdf = path.join(runtimeState, 'smoke.pdf')
const aliases = {
  'libcairo.dylib': 'libcairo.2.dylib',
  'libfontconfig.dylib': 'libfontconfig.1.dylib',
  'libgobject-2.0.dylib': 'libgobject-2.0.0.dylib',
  'libpango-1.0.dylib': 'libpango-1.0.0.dylib',
  'libpangocairo-1.0.dylib': 'libpangocairo-1.0.0.dylib',
  'libpangoft2-1.0.dylib': 'libpangoft2-1.0.0.dylib',
}
const initialLibraries = [
  ['glib', 'libgobject-2.0.0.dylib'],
  ['pango', 'libpango-1.0.0.dylib'],
  ['pango', 'libpangocairo-1.0.0.dylib'],
  ['cairo', 'libcairo.2.dylib'],
  ['fontconfig', 'libfontconfig.1.dylib'],
]

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}\n${result.stderr || result.stdout || ''}`)
  }
  return result.stdout ?? ''
}

function homebrewLibrary(formula, name) {
  const candidate = path.join(homebrewPrefix, 'opt', formula, 'lib', name)
  if (!fs.existsSync(candidate)) {
    throw new Error(`Required Homebrew library is missing: ${candidate}\nInstall the document native build prerequisites with: brew install pango cairo fontconfig`)
  }
  return candidate
}

function linkedLibraries(file) {
  return run('/usr/bin/otool', ['-L', file])
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(' ')[0])
    .filter(Boolean)
}

function isBundledDependency(file) {
  return file.startsWith(`${homebrewPrefix}/`)
}

function copyDependencyClosure(seedLibraries) {
  const queue = [...seedLibraries]
  const copied = new Map()
  while (queue.length > 0) {
    const source = queue.shift()
    if (!source) continue
    const name = path.basename(source)
    if (copied.has(name)) continue
    const resolved = fs.realpathSync(source)
    const destination = path.join(libRoot, name)
    fs.copyFileSync(resolved, destination)
    fs.chmodSync(destination, 0o755)
    copied.set(name, destination)
    for (const dependency of linkedLibraries(resolved)) {
      if (isBundledDependency(dependency)) queue.push(dependency)
    }
  }
  return copied
}

function rewriteLibraries(copied) {
  for (const [name, file] of copied) {
    run('/usr/bin/install_name_tool', ['-id', `@rpath/${name}`, file])
    for (const dependency of linkedLibraries(file)) {
      if (!isBundledDependency(dependency)) continue
      run('/usr/bin/install_name_tool', ['-change', dependency, `@loader_path/${path.basename(dependency)}`, file])
    }
  }
}

function signLibraries(copied) {
  for (const file of copied.values()) {
    run('/usr/bin/codesign', ['--force', '--sign', '-', file])
  }
}

function copyAliases() {
  for (const [alias, target] of Object.entries(aliases)) {
    const source = path.join(libRoot, target)
    if (!fs.existsSync(source)) continue
    fs.symlinkSync(target, path.join(libRoot, alias))
  }
}

function copyFontconfig() {
  const source = path.join(homebrewPrefix, 'etc', 'fonts')
  if (!fs.existsSync(source)) {
    throw new Error(`Homebrew fontconfig configuration is missing: ${source}`)
  }
  fs.cpSync(source, configRoot, { recursive: true })
}

function runtimeEnv() {
  return {
    ...process.env,
    PIP_CACHE_DIR: path.join(runtimeState, 'pip-cache'),
    DYLD_FALLBACK_LIBRARY_PATH: [libRoot, process.env.DYLD_FALLBACK_LIBRARY_PATH].filter(Boolean).join(path.delimiter),
    FONTCONFIG_PATH: configRoot,
  }
}

if (!fs.existsSync(bundledPython)) throw new Error(`Bundled Python is missing: ${bundledPython}`)
if (!fs.existsSync(wheelhouse)) throw new Error(`Document capability wheelhouse is missing: ${wheelhouse}`)

fs.rmSync(libRoot, { recursive: true, force: true })
fs.rmSync(configRoot, { recursive: true, force: true })
fs.mkdirSync(libRoot, { recursive: true })
const copied = copyDependencyClosure(initialLibraries.map(([formula, name]) => homebrewLibrary(formula, name)))
rewriteLibraries(copied)
signLibraries(copied)
copyAliases()
copyFontconfig()

fs.mkdirSync(runtimeState, { recursive: true })
if (!fs.existsSync(venvPython)) run(bundledPython, ['-m', 'venv', venv], { stdio: 'inherit' })
run(venvPython, [
  '-m', 'pip', 'install', '--upgrade',
  '--no-index', '--find-links', wheelhouse, '--only-binary', ':all:',
  '-r', requirements,
], { env: runtimeEnv(), stdio: 'inherit' })
run(venvPython, [
  '-c',
  [
    'from weasyprint import HTML',
    'from pathlib import Path',
    `target = Path(${JSON.stringify(smokePdf)})`,
    'HTML(string="<h1>Doiy document runtime</h1>").write_pdf(target)',
    'assert target.read_bytes().startswith(b"%PDF")',
    'print("document runtime smoke ok")',
  ].join('\n'),
], { env: runtimeEnv(), stdio: 'inherit' })
run(process.execPath, [
  path.join(projectRoot, 'scripts', 'python', 'build_native_assets_manifest.mjs'),
  '--pack', 'document-rendering',
], { stdio: 'inherit' })
