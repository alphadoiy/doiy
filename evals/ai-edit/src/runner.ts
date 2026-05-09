import fs from 'node:fs'
import path from 'node:path'
import type { AiEditCandidate, AiEditEvalCase, EvalSummary } from './types'
import { evaluateCase } from './rules'

const DEFAULT_CASES_PATH = path.resolve('evals/ai-edit/cases/core.json')
const DEFAULT_CANDIDATES_PATH = path.resolve('evals/ai-edit/cases/baseline-candidates.json')

interface CliOptions {
  casesPath: string
  candidatesPath: string
  json: boolean
}

function readJsonFile<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, 'utf8')
  return JSON.parse(raw) as T
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    casesPath: DEFAULT_CASES_PATH,
    candidatesPath: DEFAULT_CANDIDATES_PATH,
    json: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--cases') {
      options.casesPath = path.resolve(argv[++i] ?? '')
    } else if (arg === '--candidates') {
      options.candidatesPath = path.resolve(argv[++i] ?? '')
    } else if (arg === '--json') {
      options.json = true
    } else if (arg === '--help' || arg === '-h') {
      printHelp()
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  return options
}

function printHelp(): void {
  console.log(`AI edit eval runner

Usage:
  pnpm ai-edit:eval
  pnpm ai-edit:eval -- --candidates evals/ai-edit/results/run.json
  pnpm ai-edit:eval -- --json

Options:
  --cases <path>       Evaluation cases JSON file.
  --candidates <path>  Candidate outputs JSON file.
  --json               Print machine-readable JSON.
`)
}

function buildSummary(cases: AiEditEvalCase[], candidates: AiEditCandidate[]): EvalSummary {
  const byCaseId = new Map(candidates.map((candidate) => [candidate.caseId, candidate]))
  const results = cases.map((testCase) => {
    const candidate = byCaseId.get(testCase.id) ?? { caseId: testCase.id }
    return evaluateCase(testCase, candidate)
  })

  const passed = results.filter((result) => result.passed).length
  const averageScore = results.length === 0
    ? 0
    : results.reduce((sum, result) => sum + result.score, 0) / results.length

  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    averageScore,
    results,
  }
}

function printTextSummary(summary: EvalSummary): void {
  console.log(`AI edit evals: ${summary.passed}/${summary.total} passed, average score ${(summary.averageScore * 100).toFixed(1)}%`)

  for (const result of summary.results) {
    const status = result.passed ? 'PASS' : 'FAIL'
    console.log(`\n${status} ${result.caseId} - ${result.title} (${(result.score * 100).toFixed(1)}%)`)
    for (const rule of result.rules) {
      const marker = rule.passed ? '  OK ' : '  ERR'
      const details = rule.details ? ` - ${rule.details}` : ''
      console.log(`${marker} ${rule.label}${details}`)
    }
  }
}

function main(): void {
  const options = parseArgs(process.argv.slice(2))
  const cases = readJsonFile<AiEditEvalCase[]>(options.casesPath)
  const candidates = readJsonFile<AiEditCandidate[]>(options.candidatesPath)
  const summary = buildSummary(cases, candidates)

  if (options.json) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    printTextSummary(summary)
  }

  if (summary.failed > 0) {
    process.exitCode = 1
  }
}

main()
