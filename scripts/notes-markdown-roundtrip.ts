import assert from 'node:assert/strict'
import { plainTextOrMarkdownToPmJson, pmJsonToMarkdown } from '../src/shared/editor/config'

interface Case {
  name: string
  markdown: string
  expects: Array<string>
}

const cases: Case[] = [
  {
    name: 'headings h1-h6',
    markdown: '# h1\n\n## h2\n\n### h3\n\n#### h4\n\n##### h5\n\n###### h6\n',
    expects: ['# h1', '###### h6'],
  },
  {
    name: 'formatting and link',
    markdown: 'This has **bold**, *italic*, ~~strike~~, `code`, and [link](https://example.com).\n',
    expects: ['~~strike~~', '[link](https://example.com)'],
  },
  {
    name: 'task list',
    markdown: '- [x] done\n- [ ] todo\n',
    expects: ['- [x] done', '- [ ] todo'],
  },
  {
    name: 'table',
    markdown: '| name | age |\n| --- | --- |\n| ann | 20 |\n',
    expects: ['| name | age |', '| --- | --- |'],
  },
  {
    name: 'image and hr',
    markdown: '![alt](https://example.com/a.png)\n\n---\n',
    expects: ['![alt](https://example.com/a.png)', '---'],
  },
  {
    name: 'code fence language',
    markdown: '```ts\nconst a = 1\n```\n',
    expects: ['```ts', 'const a = 1'],
  },
]

for (const item of cases) {
  const pmJson = plainTextOrMarkdownToPmJson(item.markdown)
  const output = pmJsonToMarkdown(pmJson)
  for (const expected of item.expects) {
    assert.ok(output.includes(expected), `${item.name}: missing expected segment: ${expected}\nOutput:\n${output}`)
  }
}

console.log(`notes markdown roundtrip checks passed: ${cases.length}`)
