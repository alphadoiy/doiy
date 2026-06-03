import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const platformDir = `${process.platform}-${process.arch}`
if (platformDir !== 'darwin-arm64') {
  throw new Error(`Browser native assets are supported only on Apple silicon Macs, got ${platformDir}.`)
}
const projectRoot = path.resolve('.')
const runtimeState = path.join(projectRoot, '.doiy', 'runtime', 'build', 'browser-automation')
const venv = path.join(runtimeState, 'venv')
const bundledPython = path.join(projectRoot, 'vendor', 'runtime', 'python', platformDir, 'bin', 'python3')
const venvPython = path.join(venv, 'bin', 'python3')
const nativeRoot = path.join(projectRoot, 'vendor', 'runtime', 'capability-packs', 'browser-automation', platformDir)
const wheelhouse = path.join(nativeRoot, 'wheels')
const requirements = path.join(projectRoot, 'scripts', 'python', 'capability-packs', 'browser-automation', 'requirements.txt')
const browsers = path.join(nativeRoot, 'browsers')

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`)
}

if (!fs.existsSync(bundledPython)) throw new Error(`Bundled Python is missing: ${bundledPython}`)
if (!fs.existsSync(wheelhouse)) throw new Error(`Browser capability wheelhouse is missing: ${wheelhouse}`)

fs.mkdirSync(runtimeState, { recursive: true })
if (!fs.existsSync(venvPython)) run(bundledPython, ['-m', 'venv', venv])
run(venvPython, [
  '-m', 'pip', 'install', '--upgrade',
  '--no-index', '--find-links', wheelhouse, '--only-binary', ':all:',
  '-r', requirements,
])

fs.rmSync(browsers, { recursive: true, force: true })
fs.mkdirSync(browsers, { recursive: true })
run(venvPython, ['-m', 'playwright', 'install', 'chromium'], {
  ...process.env,
  PLAYWRIGHT_BROWSERS_PATH: browsers,
  PLAYWRIGHT_SKIP_BROWSER_GC: '1',
})
run(venvPython, [
  '-c',
  [
    'from playwright.sync_api import sync_playwright',
    'with sync_playwright() as p:',
    '    browser = p.chromium.launch(headless=True)',
    '    page = browser.new_page()',
    '    page.set_content("<title>doiy-browser-runtime</title>")',
    '    assert page.title() == "doiy-browser-runtime"',
    '    browser.close()',
  ].join('\n'),
], {
  ...process.env,
  PLAYWRIGHT_BROWSERS_PATH: browsers,
})
run(process.execPath, [
  path.join(projectRoot, 'scripts', 'python', 'build_native_assets_manifest.mjs'),
  '--pack', 'browser-automation',
])
