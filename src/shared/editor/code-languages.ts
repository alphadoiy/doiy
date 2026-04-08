import {
  getCodeLanguageOptions,
  normalizeCodeLanguage as normalizeLexicalCodeLanguage,
} from '@lexical/code'

export interface CodeLanguageOption {
  value: string
  label: string
}

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  md: 'markdown',
  yml: 'yaml',
  shell: 'bash',
  zsh: 'bash',
  sh: 'bash',
  csharp: 'csharp',
  cs: 'csharp',
  'c++': 'cpp',
  hpp: 'cpp',
  h: 'c',
  objectivec: 'objectivec',
  objc: 'objectivec',
}

const options = getCodeLanguageOptions().map(([value, label]) => ({
  value,
  label,
}))

const dedupedOptions = options.filter(
  (option, index) => options.findIndex((candidate) => candidate.value === option.value) === index,
)

export const CODE_LANGUAGE_OPTIONS: Array<CodeLanguageOption> = dedupedOptions.sort((a, b) =>
  a.label.localeCompare(b.label),
)

export function normalizeCodeLanguage(value: string | null | undefined): string {
  if (!value) {
    return ''
  }

  const lower = value.toLowerCase().trim()
  const aliased = LANGUAGE_ALIASES[lower] ?? lower
  return normalizeLexicalCodeLanguage(aliased)
}

export function getCodeLanguageLabel(value: string | null | undefined): string {
  if (!value) {
    return 'Auto'
  }

  const normalized = normalizeCodeLanguage(value)
  const matched = CODE_LANGUAGE_OPTIONS.find((option) => option.value === normalized)
  if (matched) {
    return matched.label
  }

  return value
}
