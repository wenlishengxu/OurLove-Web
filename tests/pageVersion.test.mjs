import test from 'node:test'
import assert from 'node:assert/strict'
import { freshPageUrl, readPageVersion } from '../src/utils/pageVersion.ts'

test('page metadata accepts a public version and ignores malformed responses', () => {
  assert.equal(readPageVersion({ version: 'd399145-abc123' }), 'd399145-abc123')
  for (const value of [
    null,
    '',
    [],
    {},
    { version: 123 },
    { version: '' },
    { version: '<html>' },
    { version: 'a'.repeat(81) },
  ]) {
    assert.equal(readPageVersion(value), '')
  }
})

test('refresh changes the document URL and preserves the current route and parameters', () => {
  const href = 'https://example.com/OurLove-Web/?theme=rose&v=old#/travels?city=shanghai'
  const next = new URL(freshPageUrl(href, 'new-build', 1000))
  assert.equal(next.origin, 'https://example.com')
  assert.equal(next.pathname, '/OurLove-Web/')
  assert.equal(next.hash, '#/travels?city=shanghai')
  assert.equal(next.searchParams.get('theme'), 'rose')
  assert.deepEqual(next.searchParams.getAll('v'), ['new-build-rs'])
  assert.notEqual(freshPageUrl(href, 'new-build', 1001), next.href)
  assert.equal(new URL(freshPageUrl(href, '', 1000)).searchParams.get('v'), 'refresh-rs')
})
