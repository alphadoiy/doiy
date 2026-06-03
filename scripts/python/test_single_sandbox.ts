import { assertAllowedPackageSpec } from '../../src/main/services/runtime/PythonSandboxService'
import { resolveSkillRuntimeManifest } from '../../src/main/services/skills/SkillManifestResolver'
import fs from 'node:fs/promises'
import path from 'node:path'

async function main(): Promise<void> {
  const fixture = path.resolve('.doiy', 'runtime', 'test-fixtures', 'single-sandbox-manifest')
  await fs.mkdir(fixture, { recursive: true })
  await fs.writeFile(path.join(fixture, 'SKILL.md'), '# PDF fixture\n')
  await fs.writeFile(path.join(fixture, 'render.py'), [
    'import weasyprint',
    'from pypdf import PdfReader',
    'if __name__ == "__main__":',
    '    print("ok")',
  ].join('\n'))

  for (const accepted of ['requests', 'requests>=2.32', 'pydantic>=2,<3', 'pillow[docs]==12.2.0']) {
    assertAllowedPackageSpec(accepted)
  }
  for (const rejected of ['https://example.com/a.whl', '../local', '-e package', 'requests --index-url https://example.com']) {
    let failed = false
    try {
      assertAllowedPackageSpec(rejected)
    } catch {
      failed = true
    }
    if (!failed) throw new Error(`Unsafe package spec was accepted: ${rejected}`)
  }

  const manifest = resolveSkillRuntimeManifest('single-sandbox-manifest', fixture)
  if (!manifest.capabilityPacks.includes('document-rendering')) {
    throw new Error(`PDF capability pack was not detected: ${JSON.stringify(manifest.capabilityPacks)}`)
  }
  if (!manifest.python.packages.includes('weasyprint') || !manifest.python.packages.includes('pypdf')) {
    throw new Error(`Python dependencies were not detected: ${JSON.stringify(manifest.python.packages)}`)
  }
  if (manifest.status !== 'ready') {
    throw new Error(`Executable Skill should be shell-ready: ${manifest.status}`)
  }
  console.log(JSON.stringify({ packages: manifest.python.packages, capabilityPacks: manifest.capabilityPacks, status: manifest.status }, null, 2))
}

void main()
