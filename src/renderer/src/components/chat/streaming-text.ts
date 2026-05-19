type IntlSegmenter = {
  segment(input: string): Iterable<{ segment: string }>
}

let cachedSegmenter: IntlSegmenter | null | undefined

function getSegmenter(): IntlSegmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter

  const MaybeSegmenter = (Intl as typeof Intl & {
    Segmenter?: new (locales?: string | string[], options?: { granularity: 'grapheme' }) => IntlSegmenter
  }).Segmenter

  cachedSegmenter = MaybeSegmenter ? new MaybeSegmenter(undefined, { granularity: 'grapheme' }) : null
  return cachedSegmenter
}

export function segmentGraphemes(text: string): string[] {
  if (!text) return []

  const segmenter = getSegmenter()
  if (!segmenter) return Array.from(text)

  return Array.from(segmenter.segment(text), (item) => item.segment)
}
