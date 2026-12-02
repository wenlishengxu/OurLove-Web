import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { webkit, chromium, devices } from 'playwright-core'
const { pushContent } = await import('../../supabase/functions/garden/notifications.ts')
const out = fileURLToPath(new URL('../../artifacts/site-upgrade/cards/', import.meta.url))
await mkdir(out, { recursive: true })
const a = '00000000-0000-4000-a000-000000000001',
  b = '00000000-0000-4000-a000-000000000002'
const seed = {
  id: a,
  lease_token: b,
  recipient_user_id: b,
  kind: 'event',
  tree_type: 'heart',
  action: 'water',
  score_before: 35,
  score_after: 36,
  event_time: '2026-12-02T12:30:00Z',
  retry_count: 1,
}
const records = {
  diary: ['diary_published', 'diary_updated', 'diary_removed'],
  album: ['album_created', 'album_removed', 'photos_added', 'photo_removed'],
  travel: ['travel_created', 'travel_updated', 'travel_removed'],
  message: ['message_created', 'message_removed'],
  milestone: ['milestone_created', 'milestone_updated', 'milestone_removed'],
  wish: ['wish_created', 'wish_updated', 'wish_completed', 'wish_reopened', 'wish_removed'],
}
const variants = [
  ...['water', 'leaf', 'rain', 'sun'].map((action) => ({
    name: action,
    job: {
      ...seed,
      action,
      tree_type: ['rain', 'sun'].includes(action) ? 'mood' : 'heart',
      score_before: ['leaf', 'sun'].includes(action) ? 36 : 35,
      score_after: ['leaf', 'sun'].includes(action) ? 35 : 36,
    },
  })),
  { name: 'test', job: { ...seed, kind: 'test' } },
]
for (const [category, events] of Object.entries(records))
  for (const event of events)
    variants.push({
      name: event,
      job: {
        ...seed,
        kind: 'record',
        category,
        event_type: event,
        entity_id: a,
        payload: {
          count: 3,
          album_id: a,
          title: '海边的一次散步',
          place: '厦门 · 鼓浪屿',
          event_date: '2026-12-02',
          kind: 'anniversary',
        },
      },
    })
variants.push({
  name: 'timeline',
  job: {
    ...seed,
    kind: 'record',
    category: 'milestone',
    event_type: 'milestone_created',
    entity_id: a,
    payload: { kind: 'memory' },
  },
})
const wrap = (content) =>
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:16px;background:#f7f3f0;">' +
  content +
  '</body></html>'
const browser = await webkit.launch(),
  context = await browser.newContext({
    ...devices['iPhone 13'],
    viewport: { width: 390, height: 844 },
  }),
  page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await context.route('**/*', (route) =>
  new URL(route.request().url()).origin === 'https://wenlishengxu.github.io'
    ? route.fulfill({ contentType: 'text/html', body: '<h1>Intercepted local link check</h1>' })
    : route.abort(),
)
const cards = []
try {
  for (const { name, job } of variants) {
    const result = pushContent(job),
      html = wrap(result.content)
    await writeFile(out + name + '.html', html)
    await page.goto('about:blank')
    await page.setContent(html)
    assert.equal(await page.locator('a').count(), 2)
    const target = await page.locator('a').first().getAttribute('href')
    assert(target.startsWith('https://wenlishengxu.github.io/OurLove-Web/#/'))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    if (
      [
        'water',
        'rain',
        'diary_published',
        'photos_added',
        'travel_created',
        'message_created',
      ].includes(name)
    )
      await page.screenshot({ path: out + name + '.png', fullPage: true })
    await page.locator('a').first().click()
    await page.waitForURL(target)
    await page.goto('about:blank')
    await page.setContent(wrap(result.content.replace(/\sstyle="[^"]*"/gi, '')))
    assert.equal(await page.locator('a').nth(1).getAttribute('href'), target)
    await page.locator('a').nth(1).click()
    await page.waitForURL(target)
    cards.push({ name, html: result.content })
  }
  const intro =
    '<div style="max-width:1160px;margin:20px auto 28px;color:#684b56;font-family:Arial,sans-serif;"><p style="font-size:12px;letter-spacing:3px;">OUR LOVE / WECHAT NOTES</p><h1 style="font-size:28px;font-weight:500;">每一份心意，都有回应</h1><p style="font-size:14px;line-height:1.8;">全站通知卡片预览 · 模拟数据，未发送真实微信消息。按钮和备用文字均为标准超链接；微信实际效果待部署后由网站所有者验证。</p></div>'
  const gallery = (selected) =>
    '<div style="max-width:1160px;margin:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr));gap:24px;align-items:start;">' +
    selected.map((card) => '<section>' + card.html + '</section>').join('') +
    '</div>'
  await writeFile(out + 'preview.html', wrap(intro + gallery(cards)))
  const highlights = wrap(
    intro +
      gallery(
        cards.filter((card) =>
          [
            'water',
            'rain',
            'diary_published',
            'photos_added',
            'travel_created',
            'message_created',
          ].includes(card.name),
        ),
      ),
  )
  await writeFile(out + 'highlights.html', highlights)
  const edge = await chromium.launch({ channel: 'msedge', headless: true })
  const desktop = await edge.newPage({
    viewport: { width: 1220, height: 1100 },
    deviceScaleFactor: 1,
  })
  await desktop.setContent(highlights)
  await desktop.screenshot({ path: out + 'overview.png', fullPage: true })
  await edge.close()
  assert.deepEqual(errors, [])
  await writeFile(
    out + 'verification.json',
    JSON.stringify(
      {
        engine: 'mobile WebKit',
        variants: variants.length,
        viewport: '390×844',
        navigationChecks: variants.length * 2,
        styleStrippedFallback: 'passed',
        network: 'all target requests intercepted locally',
        realWeChat: false,
        errors,
      },
      null,
      2,
    ),
  )
  console.log(
    'PASS ' +
      variants.length +
      ' notification cards, ' +
      variants.length * 2 +
      ' actual anchor navigations, fallback styles stripped, no real network/push.',
  )
} finally {
  await context.close()
  await browser.close()
}
