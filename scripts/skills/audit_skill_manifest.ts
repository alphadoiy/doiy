import fs from 'node:fs'
import path from 'node:path'
import { resolveSkillRuntimeManifest } from '../../src/main/services/skills/SkillManifestResolver'

type Args = {
  skillDir: string
  slug: string
}

function parseArgs(): Args {
  const args = process.argv.slice(2)
  let skillDir = ''
  let slug = ''
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index + 1]
    if (args[index] === '--skill' && value) skillDir = value
    else if (args[index] === '--slug' && value) slug = value
    else throw new Error(`Unknown or incomplete argument: ${args[index]}`)
    index += 1
  }
  if (!skillDir || !slug) {
    throw new Error('Usage: tsx scripts/skills/audit_skill_manifest.ts --skill <directory> --slug <slug>')
  }
  return { skillDir: path.resolve(skillDir), slug }
}

const args = parseArgs()
if (!fs.existsSync(path.join(args.skillDir, 'SKILL.md'))) {
  throw new Error(`Skill directory does not contain SKILL.md: ${args.skillDir}`)
}

const manifest = resolveSkillRuntimeManifest(args.slug, args.skillDir)

console.log(JSON.stringify({
  slug: manifest.slug,
  status: manifest.status,
  runtimes: manifest.runtimes,
  actions: manifest.actions.map((action) => ({
    id: action.id,
    runtime: action.runtime,
    entrypoint: action.entrypoint,
    source: action.source,
  })),
  permissions: manifest.permissions,
  python: manifest.python,
  outputs: manifest.outputs,
  diagnostics: manifest.diagnostics,
}, null, 2))
