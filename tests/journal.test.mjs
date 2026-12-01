import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { loveDays, nextAnniversary } from '../src/utils/dates.ts'

const dom = new JSDOM()
globalThis.window = dom.window
const { renderJournal, journalBlocks } = await import('../src/utils/journal.ts')
const photo = '6f830481-a921-4222-b2ba-98de841c5479'

test('date computation uses local calendar days and handles recurring leap-day events', () => {
  assert.equal(loveDays(null, '2026-12-01'), null)
  assert.equal(loveDays('2026-12-01', '2026-12-01'), 1)
  assert.equal(loveDays('2026-12-02', '2026-12-01'), 0)
  assert.deepEqual(nextAnniversary('2024-02-29', true, '2027-02-15'), {
    date: '2027-02-28',
    days: 13,
  })
  assert.deepEqual(nextAnniversary('2024-02-29', true, '2027-03-01'), {
    date: '2028-02-29',
    days: 365,
  })
})

test('display keeps Markdown formatting but excludes embedded HTML, remote images, and links', () => {
  const html = renderJournal(
    '## 小记\n\n**加粗**\n\n<a href="https://example.test">标签</a>\n\n[网页](https://example.test)\n\n![远程图](https://example.test/image.png)',
  )
  const doc = JSDOM.fragment(html)
  assert.equal(doc.querySelector('h2').textContent, '小记')
  assert.equal(doc.querySelector('strong').textContent, '加粗')
  assert.equal(doc.querySelector('a,img,style,script'), null)
  assert.equal(html.includes('example.test'), false)
})

test('only selected photo IDs become private attachments', () => {
  const ids = ['00000000-0000-4000-a000-000000000001', photo]
  const blocks = journalBlocks('上文\n[[photo:' + photo + ']]\n下文', ids)
  assert.deepEqual(
    blocks.map((b) => b.kind),
    ['text', 'photo', 'text', 'photo'],
  )
  assert.equal(blocks[1].value, photo)
  assert.equal(journalBlocks('[[photo:' + photo + ']]', []).length, 0)
})
