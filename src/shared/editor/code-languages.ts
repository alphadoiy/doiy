const LANGUAGE_ALIASES: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  py: 'python',
  shell: 'bash',
  sh: 'bash',
  tsx: 'tsx',
  jsx: 'jsx',
}

export const CODE_LANGUAGE_OPTIONS = [
  { value: '', label: 'Plain Text' },
  { value: 'bash', label: 'Bash' },
  { value: 'css', label: 'CSS' },
  { value: 'html', label: 'HTML' },
  { value: 'java', label: 'Java' },
  { value: 'js', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'md', label: 'Markdown' },
  { value: 'php', label: 'PHP' },
  { value: 'python', label: 'Python' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'toml', label: 'TOML' },
  { value: 'tsx', label: 'TSX' },
  { value: 'ts', label: 'TypeScript' },
  { value: 'xml', label: 'XML' },
  { value: 'yaml', label: 'YAML' },
]

const LABEL_BY_VALUE = new Map(CODE_LANGUAGE_OPTIONS.map((option) => [option.value, option.label]))

export function normalizeCodeLanguage(value: string | null | undefined): string {
  if (!value) {
    return ''
  }

  const normalized = value.trim().toLowerCase()
  if (!normalized) {
    return ''
  }

  return LANGUAGE_ALIASES[normalized] ?? normalized
}

export function getCodeLanguageLabel(value: string | null | undefined): string {
  const normalized = normalizeCodeLanguage(value)
  return LABEL_BY_VALUE.get(normalized) ?? (normalized || 'Plain Text')
}
