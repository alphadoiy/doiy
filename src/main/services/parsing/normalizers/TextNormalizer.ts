export function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\u0000').join(' ')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]{2,}/g, ' ')
    .trim()
}
