import type {
  MarkdownBlock,
  MarkdownBlockKind,
  MarkdownRuntimeMetrics,
  MarkdownRuntimeState,
  MarkdownParserStrategy,
  OpenMarkdownBlock,
} from './types'
import { measureSync } from './telemetry'

const LIST_ITEM_RE = /^\s{0,3}(?:[-+*]|\d+[.)])\s+/
const HEADING_RE = /^\s{0,3}#{1,6}\s+/
const THEMATIC_BREAK_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/
const BLOCKQUOTE_RE = /^\s{0,3}>\s?/
const TABLE_SEPARATOR_RE = /^\s{0,3}\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/

type LineToken = {
  raw: string
  body: string
  hasNewline: boolean
}

type BlockAccumulator = {
  kind: MarkdownBlockKind
  markdown: string
  fenceMarker?: string
  maybeTable?: boolean
}

type ExtractionResult = {
  sealed: Array<{ kind: MarkdownBlockKind; markdown: string }>
  open: OpenMarkdownBlock | null
}

function emptyMetrics(rawLength = 0): MarkdownRuntimeMetrics {
  return {
    rawLength,
    sealedChars: 0,
    openBlockChars: rawLength,
    sealedBlockCount: 0,
    lastDeltaChars: 0,
    lastFlushedChars: 0,
    lastParseMs: 0,
  }
}

function makeInitialState(text = ''): MarkdownRuntimeState {
  const extraction = extractBlocks(text, true)
  const sealedBlocks = extraction.sealed.map((block, index) => makeBlock(block.kind, block.markdown, index + 1))
  const sealedChars = sealedBlocks.reduce((total, block) => total + block.markdown.length, 0)
  const openBlockChars = extraction.open?.markdown.length ?? 0

  return {
    sealedBlocks,
    openBlock: extraction.open,
    metrics: {
      ...emptyMetrics(text.length),
      sealedChars,
      openBlockChars,
      sealedBlockCount: sealedBlocks.length,
      lastFlushedChars: text.length,
    },
    mode: 'streaming',
    version: 0,
  }
}

function makeBlock(kind: MarkdownBlockKind, markdown: string, sequence: number): MarkdownBlock {
  return {
    id: `md-block-${sequence}`,
    kind,
    markdown,
    sealed: true,
    sequence,
  }
}

function splitLines(input: string, force: boolean): { lines: LineToken[]; remainder: string } {
  const lines: LineToken[] = []
  let cursor = 0

  while (cursor < input.length) {
    const newlineIndex = input.indexOf('\n', cursor)
    if (newlineIndex === -1) break

    const raw = input.slice(cursor, newlineIndex + 1)
    lines.push({ raw, body: raw.slice(0, -1), hasNewline: true })
    cursor = newlineIndex + 1
  }

  const remainder = input.slice(cursor)
  if (force && remainder) {
    lines.push({ raw: remainder, body: remainder, hasNewline: false })
    return { lines, remainder: '' }
  }

  return { lines, remainder }
}

function classifyOpeningLine(line: string, nextLine?: string): MarkdownBlockKind {
  const trimmed = line.trim()
  if (FENCE_RE.test(line)) return 'code'
  if (LIST_ITEM_RE.test(line)) return 'list'
  if (HEADING_RE.test(line)) return 'heading'
  if (THEMATIC_BREAK_RE.test(trimmed)) return 'thematic-break'
  if (BLOCKQUOTE_RE.test(line)) return 'blockquote'
  if (line.includes('|') && nextLine && TABLE_SEPARATOR_RE.test(nextLine)) return 'table'
  return 'paragraph'
}

function classifyMarkdown(markdown: string): MarkdownBlockKind {
  const firstLine = markdown.split('\n').find((line) => line.trim().length > 0) ?? ''
  return classifyOpeningLine(firstLine)
}

function getFenceMarker(line: string): string | undefined {
  const match = line.match(FENCE_RE)
  return match?.[1]?.[0]
}

function isFenceClose(line: string, marker?: string): boolean {
  if (!marker) return false
  const trimmed = line.trimStart()
  return trimmed.startsWith(marker.repeat(3))
}

function isIndentedContinuation(line: string): boolean {
  return /^\s{2,}\S/.test(line)
}

function isBlank(line: string): boolean {
  return line.trim().length === 0
}

function shouldInterruptParagraph(line: string): boolean {
  const trimmed = line.trim()
  return HEADING_RE.test(line) || THEMATIC_BREAK_RE.test(trimmed) || FENCE_RE.test(line)
}

function createAccumulator(line: LineToken, nextLine?: LineToken): BlockAccumulator {
  const kind = classifyOpeningLine(line.body, nextLine?.body)
  return {
    kind,
    markdown: line.raw,
    fenceMarker: kind === 'code' ? getFenceMarker(line.body) : undefined,
    maybeTable: kind === 'paragraph' && line.body.includes('|'),
  }
}

function extractBlocks(input: string, force: boolean): ExtractionResult {
  const { lines, remainder } = splitLines(input, force)
  const sealed: Array<{ kind: MarkdownBlockKind; markdown: string }> = []
  let current: BlockAccumulator | null = null
  let cursor = 0

  const sealBlock = (block: BlockAccumulator) => {
    const markdown = block.markdown
    if (markdown.trim().length > 0) {
      sealed.push({ kind: block.kind, markdown })
    }
  }

  const sealCurrent = () => {
    if (!current) return
    sealBlock(current)
    current = null
  }

  while (cursor < lines.length) {
    const line = lines[cursor]

    if (!current) {
      if (!isBlank(line.body)) {
        const nextBlock = createAccumulator(line, lines[cursor + 1])
        if (nextBlock.kind === 'heading' || nextBlock.kind === 'thematic-break') {
          sealBlock(nextBlock)
        } else {
          current = nextBlock
        }
      }
      cursor += 1
      continue
    }

    const block = current

    if (block.kind === 'code') {
      block.markdown += line.raw
      if (isFenceClose(line.body, block.fenceMarker)) {
        sealCurrent()
      }
      cursor += 1
      continue
    }

    if (block.kind === 'list') {
      if (isBlank(line.body) || LIST_ITEM_RE.test(line.body) || isIndentedContinuation(line.body)) {
        block.markdown += line.raw
        cursor += 1
        continue
      }

      sealCurrent()
      continue
    }

    if (block.kind === 'blockquote') {
      if (isBlank(line.body) || BLOCKQUOTE_RE.test(line.body)) {
        block.markdown += line.raw
        if (isBlank(line.body)) sealCurrent()
        cursor += 1
        continue
      }

      sealCurrent()
      continue
    }

    if (block.kind === 'table') {
      if (isBlank(line.body)) {
        block.markdown += line.raw
        sealCurrent()
        cursor += 1
        continue
      }
      block.markdown += line.raw
      cursor += 1
      continue
    }

    if (isBlank(line.body)) {
      block.markdown += line.raw
      sealCurrent()
      cursor += 1
      continue
    }

    if (block.maybeTable && TABLE_SEPARATOR_RE.test(line.body)) {
      block.kind = 'table'
      block.markdown += line.raw
      cursor += 1
      continue
    }

    if (shouldInterruptParagraph(line.body)) {
      sealCurrent()
      continue
    }

    block.markdown += line.raw
    cursor += 1
  }

  const openMarkdown = `${current?.markdown ?? ''}${remainder}`
  return {
    sealed,
    open: openMarkdown.trim().length > 0
      ? { kind: current?.kind ?? classifyMarkdown(openMarkdown), markdown: openMarkdown, sealed: false }
      : null,
  }
}

export function createBlockMarkdownParserStrategy(): MarkdownParserStrategy {
  return {
    reset(text = '') {
      const { result: state, duration } = measureSync('chat.markdown.parser', () => makeInitialState(text))
      return {
        ...state,
        metrics: {
          ...state.metrics,
          lastParseMs: duration,
        },
      }
    },

    append(state, delta) {
      if (!delta) return state

      const previousOpen = state.openBlock?.markdown ?? ''
      const { result: extraction, duration: parseMs } = measureSync(
        'chat.markdown.parser',
        () => extractBlocks(previousOpen + delta, false),
      )
      let nextBlocks = state.sealedBlocks
      let nextSequence = nextBlocks.length > 0 ? nextBlocks[nextBlocks.length - 1].sequence + 1 : 1
      let nextSealedChars = state.metrics.sealedChars

      if (extraction.sealed.length > 0) {
        const newBlocks = extraction.sealed.map((block) => {
          const made = makeBlock(block.kind, block.markdown, nextSequence)
          nextSealedChars += block.markdown.length
          nextSequence += 1
          return made
        })
        nextBlocks = state.sealedBlocks.concat(newBlocks)
      }

      const rawLength = state.metrics.rawLength + delta.length
      const openBlockChars = extraction.open?.markdown.length ?? 0

      return {
        sealedBlocks: nextBlocks,
        openBlock: extraction.open,
        metrics: {
          rawLength,
          sealedChars: nextSealedChars,
          openBlockChars,
          sealedBlockCount: nextBlocks.length,
          lastDeltaChars: delta.length,
          lastFlushedChars: delta.length,
          lastParseMs: parseMs,
        },
        mode: 'streaming',
        version: state.version + 1,
      }
    },

    complete(state) {
      if (state.mode === 'final') return state

      const { result: extraction, duration: parseMs } = measureSync(
        'chat.markdown.parser',
        () => extractBlocks(state.openBlock?.markdown ?? '', true),
      )
      const nextBlocks = state.sealedBlocks.concat()
      let nextSequence = nextBlocks.length > 0 ? nextBlocks[nextBlocks.length - 1].sequence + 1 : 1

      for (const block of extraction.sealed) {
        nextBlocks.push(makeBlock(block.kind, block.markdown, nextSequence))
        nextSequence += 1
      }

      const sealedChars = nextBlocks.reduce((total, block) => total + block.markdown.length, 0)

      return {
        sealedBlocks: nextBlocks,
        openBlock: extraction.open,
        metrics: {
          rawLength: state.metrics.rawLength,
          sealedChars,
          openBlockChars: extraction.open?.markdown.length ?? 0,
          sealedBlockCount: nextBlocks.length,
          lastDeltaChars: 0,
          lastFlushedChars: 0,
          lastParseMs: parseMs,
        },
        mode: 'final',
        version: state.version + 1,
      }
    },

    reconcile(text) {
      const { result: state, duration } = measureSync('chat.markdown.parser', () => makeInitialState(text))
      return {
        ...state,
        metrics: {
          ...state.metrics,
          lastParseMs: duration,
        },
        mode: 'final',
        version: state.version + 1,
      }
    },
  }
}
