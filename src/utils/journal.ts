import { Marked } from 'marked'
import DOMPurify from 'dompurify'
// Markdown supplies typography only. Photos come from our authenticated component.
const parser = new Marked({
  breaks: true,
  gfm: true,
  renderer: {
    html() {
      return ''
    },
    image() {
      return ''
    },
    link(token) {
      return this.parser.parseInline(token.tokens)
    },
  },
})
export function renderJournal(markdown: string) {
  return DOMPurify.sanitize(parser.parse(markdown, { async: false }), {
    ALLOWED_TAGS: [
      'p',
      'br',
      'em',
      'strong',
      'del',
      'blockquote',
      'pre',
      'code',
      'ul',
      'ol',
      'li',
      'hr',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'table',
      'thead',
      'tbody',
      'th',
      'tr',
      'td',
    ],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
  })
}
export type JournalBlock = { kind: 'text' | 'photo'; value: string }
export function journalBlocks(content: string, photos: string[]) {
  const authorized = new Set(photos)
  const blocks: JournalBlock[] = []
  const inserted = new Set<string>()
  let lines: string[] = []
  const flush = () => {
    if (lines.length) {
      blocks.push({ kind: 'text', value: lines.join('\n') })
      lines = []
    }
  }
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*\[\[photo:([0-9a-f-]{36})\]\]\s*$/i.exec(line)
    if (!match) {
      lines.push(line)
      continue
    }
    const id = match[1]!
    if (authorized.has(id)) {
      flush()
      blocks.push({ kind: 'photo', value: id })
      inserted.add(id)
    }
  }
  flush()
  for (const id of photos) if (!inserted.has(id)) blocks.push({ kind: 'photo', value: id })
  return blocks
}
export function excerpt(content: string) {
  return content
    .replace(/\[\[photo:[a-f0-9-]+\]\]/gi, '')
    .replace(/[#*_`>]/g, '')
    .trim()
    .slice(0, 140)
}
