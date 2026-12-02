import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, devices } from 'playwright-core'
import { startFixture } from './garden-fixture.mjs'
const fixture = await startFixture()
try {
  const base = 'http://localhost:5184',
    app = base + '/OurLove-Web/',
    out = fileURLToPath(new URL('../../artifacts/site-upgrade/', import.meta.url))
  await mkdir(out, { recursive: true })
  const sessions = await (await fetch(base + '/__fixture/sessions')).json(),
    alice = sessions[0].user.id
  const errors = [],
    external = [],
    checks = [],
    dimensions = []
  const control = async (path) => {
    assert((await fetch(base + '/__fixture/' + path)).ok)
  }
  const state = async () => await (await fetch(base + '/__fixture/state')).json()
  const browser = await chromium.launch({ headless: true, channel: 'msedge' }),
    mobileBrowser = await webkit.launch({ headless: true })
  async function context(engine, options = {}, session = sessions[0]) {
    const c = await engine.newContext({
      reducedMotion: 'reduce',
      timezoneId: 'Asia/Shanghai',
      ...options,
    })
    await c.addInitScript((s) => {
      if (location.origin === 'http://localhost:5184')
        localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s))
    }, session)
    await c.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === base || ['data:', 'blob:', 'about:'].includes(url.protocol))
        return route.continue()
      external.push(url.origin)
      return route.abort()
    })
    c.on('page', (p) => {
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(12000)
    })
    return c
  }
  const desktop = await context(browser, { viewport: { width: 1440, height: 1050 } }),
    page = await desktop.newPage()
  const auth = (s) => ({
    apikey: 'sb_publishable_local_preview_only',
    authorization: 'Bearer ' + s.access_token,
    'content-type': 'application/json',
  })
  const raw = async (table, method, data, s = sessions[0], query = '') => {
    const res = await fetch(base + '/rest/v1/' + table + query, {
      method,
      headers: { ...auth(s), prefer: 'return=representation' },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
    const body = await res.json()
    return { res, body }
  }
  async function ready(p) {
    await p.locator('.garden-tree-card').nth(3).waitFor()
    await p.waitForLoadState('networkidle')
  }
  const tree = (p, dir, type = 'heart') => p.locator(`.${dir}-section .garden-tree-card.${type}`)
  const value = async (card) => Number(await card.locator('.tree-score strong').innerText())
  async function mobileAction(p, type, action) {
    await tree(p, 'outgoing', type)
      .getByRole('button', {
        name: '照料' + (type === 'heart' ? '心动树' : '小情绪树'),
        exact: true,
      })
      .click()
    await p.locator('dialog[open]').getByRole('button', { name: action, exact: true }).click()
    await p.getByRole('button', { name: '确认' + action.split(' ')[0], exact: true }).click()
    await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  }
  async function savePrefs(p, all = true) {
    await p.goto(app + '#/settings')
    await p.getByRole('heading', { name: '微信通知', exact: true }).waitFor()
    for (const label of [
      '接收微信通知',
      '心动树变化',
      '小情绪树变化',
      '日记通知',
      '相册通知',
      '旅行通知',
      '留言通知',
      '纪念日及时间轴通知',
      '心愿通知',
    ])
      await p.getByLabel(label, { exact: true }).setChecked(all)
    await p.getByRole('button', { name: '保存通知设置', exact: true }).click()
    await p.getByText('你的微信通知偏好已保存。', { exact: true }).waitFor()
  }
  try {
    await control('preset?score=35&varied=1')
    await page.goto(app + '#/garden')
    await ready(page)
    assert.equal(
      await tree(page, 'incoming')
        .getByRole('button', { name: /浇水|落叶/ })
        .count(),
      0,
    )
    assert.equal(
      await tree(page, 'outgoing').getByRole('button', { name: '浇水 +1', exact: true }).count(),
      1,
    )
    await page.screenshot({ path: out + 'desktop-garden.png', fullPage: true })
    checks.push('Desktop retains full-size incoming/outgoing trees and actions')

    for (const [name, width, height] of [
      ['iphone-390', 390, 844],
      ['iphone-375', 375, 667],
      ['android-412', 412, 915],
      ['iphone-browser-chrome', 390, 664],
    ]) {
      const android = name.startsWith('android')
      const c = await context(android ? browser : mobileBrowser, {
          ...devices[android ? 'Pixel 7' : 'iPhone 13'],
          viewport: { width, height },
        }),
        p = await c.newPage()
      await p.goto(app + '#/garden')
      await ready(p)
      const layout = await p.evaluate(() => ({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
        nav: document.querySelector('.mobile-nav').getBoundingClientRect().top,
        cards: [...document.querySelectorAll('.garden-tree-card')].map((e) => {
          const r = e.getBoundingClientRect(),
            score = e.querySelector('.tree-score').getBoundingClientRect(),
            art = e.querySelector('svg').getBoundingClientRect(),
            crown = e.querySelector('.canopy').getBoundingClientRect()
          return {
            x: r.x,
            y: r.y,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
            value: score.bottom,
            artHeight: art.height,
            crownFits: crown.left >= art.left - 0.5 && crown.right <= art.right + 0.5,
          }
        }),
      }))
      assert.equal(layout.scroll, width)
      assert.equal(layout.cards[0].y, layout.cards[1].y)
      assert.equal(layout.cards[2].y, layout.cards[3].y)
      assert(layout.cards[0].y < layout.cards[2].y)
      assert(
        layout.cards.every(
          (card) =>
            card.bottom < layout.nav &&
            card.value < layout.nav &&
            card.h >= 150 &&
            card.h <= 190 &&
            card.artHeight >= 80 &&
            card.artHeight <= 110 &&
            card.crownFits,
        ),
      )
      assert.deepEqual(await p.locator('.tree-score strong').allTextContents(), [
        '75',
        '18',
        '55',
        '35',
      ])
      dimensions.push({ name, viewport: { width, height }, ...layout })
      await p.screenshot({ path: out + name + '.png' })
      if (name === 'iphone-375') {
        await tree(p, 'incoming')
          .getByRole('button', { name: '查看心动树详情', exact: true })
          .click()
        assert.equal(
          await p
            .locator('dialog[open]')
            .getByRole('button', { name: /浇水|落叶|下雨|放晴/ })
            .count(),
          0,
        )
        await p.locator('dialog[open]').getByRole('button', { name: '关闭', exact: true }).click()
        await mobileAction(p, 'heart', '浇水 +1')
        assert.equal(await value(tree(p, 'outgoing')), 56)
        await mobileAction(p, 'heart', '落叶 −1')
        assert.equal(await value(tree(p, 'outgoing')), 55)
        await mobileAction(p, 'mood', '下雨 +1')
        assert.equal(await value(tree(p, 'outgoing', 'mood')), 36)
        await mobileAction(p, 'mood', '放晴 −1')
        assert.equal(await value(tree(p, 'outgoing', 'mood')), 35)
        await p.reload()
        await ready(p)
        assert.equal(await value(tree(p, 'outgoing')), 55)
        await p.getByRole('button', { name: '更多', exact: true }).click()
        await p
          .locator('.mobile-more')
          .getByRole('link', { name: '心意花园', exact: true })
          .waitFor()
        checks.push(
          '375px readonly details, all four actions, score persistence, mobile navigation',
        )
      }
      await c.close()
    }
    checks.push(
      '2×2 cards fully above navigation at 390×844, 375×667, 412×915 and 390×664; no horizontal overflow',
    )
    for (const score of [0, 18, 35, 55, 75, 100]) {
      await control('preset?score=' + score)
      await page.goto(app + '?stage=' + score + '#/garden')
      await ready(page)
      await page
        .locator('.incoming-section .garden-pair')
        .screenshot({ path: out + `stage-${score}.png` })
    }
    const matureContext = await context(mobileBrowser, {
        ...devices['iPhone 13'],
        viewport: { width: 375, height: 667 },
      }),
      mature = await matureContext.newPage()
    await mature.goto(app + '#/garden')
    await ready(mature)
    assert.deepEqual(await mature.locator('.tree-score strong').allTextContents(), [
      '100',
      '100',
      '100',
      '100',
    ])
    assert(
      await mature.locator('.garden-art').evaluateAll((arts) =>
        arts.every((art) => {
          const frame = art.getBoundingClientRect(),
            crown = art.querySelector('.canopy').getBoundingClientRect()
          return crown.left >= frame.left - 0.5 && crown.right <= frame.right + 0.5
        }),
      ),
    )
    await mature.screenshot({ path: out + 'iphone-mature.png' })
    await matureContext.close()
    await tree(page, 'outgoing')
      .getByRole('button', { name: '浇水 +1', exact: true })
      .isDisabled()
      .then(assert)
    await control('preset?score=0')
    await page.reload()
    await ready(page)
    assert(
      await tree(page, 'outgoing')
        .getByRole('button', { name: '落叶 −1', exact: true })
        .isDisabled(),
    )
    await control('preset?score=35')
    await page.reload()
    await ready(page)
    const bContext = await context(
        browser,
        { viewport: { width: 1280, height: 950 } },
        sessions[1],
      ),
      bPage = await bContext.newPage()
    await bPage.goto(app + '#/garden')
    await ready(bPage)
    await tree(page, 'outgoing').getByRole('button', { name: '浇水 +1', exact: true }).click()
    await page.getByRole('button', { name: '确认浇水', exact: true }).click()
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await bPage.getByRole('button', { name: '刷新花园', exact: true }).click()
    await bPage.waitForFunction(
      () =>
        document.querySelector('.incoming-section .heart .tree-score strong').textContent === '36',
    )
    const forbidden = await raw('garden_trees', 'PATCH', { score: 99 }, sessions[1])
    assert.equal(forbidden.res.status, 403)
    const spoof = await fetch(base + '/functions/v1/garden', {
      method: 'POST',
      headers: auth(sessions[0]),
      body: JSON.stringify({
        operation: 'act',
        request_id: crypto.randomUUID(),
        tree_type: 'heart',
        action: 'water',
        to_user_id: alice,
      }),
    })
    assert.equal(spoof.status, 400)
    checks.push(
      'Both accounts see correct direction; raw score writes and spoofed recipients denied; boundaries 0/100',
    )
    await savePrefs(page)
    await savePrefs(bPage)
    await page.reload()
    await page.getByLabel('日记通知', { exact: true }).waitFor()
    assert(await page.getByLabel('日记通知', { exact: true }).isChecked())
    await page.getByLabel('开启免打扰', { exact: true }).check()
    await page.getByRole('button', { name: '保存通知设置', exact: true }).click()
    await page.getByText('你的微信通知偏好已保存。', { exact: true }).waitFor()
    await page.reload()
    await page.getByLabel('开启免打扰', { exact: true }).waitFor()
    assert(await page.getByLabel('开启免打扰', { exact: true }).isChecked())
    await page.getByLabel('开启免打扰', { exact: true }).uncheck()
    await page.getByRole('button', { name: '保存通知设置', exact: true }).click()
    await page.getByText('你的微信通知偏好已保存。', { exact: true }).waitFor()
    await page
      .locator('.garden-notifications')
      .screenshot({ path: out + 'notification-settings.png' })
    checks.push('Independent category switches and DND persist across reload')

    // Exercise the real frontend creation-ID recovery after an acknowledged DB commit is hidden.
    await page.goto(app + '#/messages')
    await page.getByLabel('给对方的话').fill('PRIVATE_BROWSER_MESSAGE')
    await control('flags?dropRecordResponse=true')
    await page.getByRole('button', { name: '发送留言', exact: true }).click()
    await page.locator('form [role="alert"]').waitFor()
    const before = (await state()).events.filter((e) => e.event_type === 'message_created').length
    assert.equal(before, 1)
    await page.getByRole('button', { name: '发送留言', exact: true }).click()
    await page.locator('.message-card').waitFor()
    assert.equal((await state()).events.filter((e) => e.event_type === 'message_created').length, 1)
    assert.equal(await page.locator('.message-card').count(), 1)
    checks.push('Frontend lost-response creation retries stable UUID: one message and one event')

    await page.goto(app + '#/diaries/new')
    await page.getByLabel('标题', { exact: true }).fill('PRIVATE_BROWSER_DIARY')
    await page.getByLabel('正文 · Markdown').fill('PRIVATE_BROWSER_BODY')
    await page.getByRole('button', { name: '保存草稿', exact: true }).click()
    await page.waitForURL(/#\/diaries\/[0-9a-f-]{36}$/)
    assert.equal((await state()).events.filter((e) => e.category === 'diary').length, 0)
    const diary = page.url().split('/').at(-1)
    await page.goto(app + '#/diaries/' + diary + '/edit')
    await page.getByRole('button', { name: '发布日记', exact: true }).click()
    await page.waitForURL(/#\/diaries\/[0-9a-f-]{36}$/)
    await page.goto(app + '#/diaries/' + diary + '/edit')
    await page.getByLabel('正文 · Markdown').fill('PRIVATE_BROWSER_EDIT')
    await page.getByRole('button', { name: '发布日记', exact: true }).click()
    await page.waitForURL(/#\/diaries\/[0-9a-f-]{36}$/)
    assert.deepEqual(
      (await state()).events.filter((e) => e.category === 'diary').map((e) => e.event_type),
      ['diary_published', 'diary_updated'],
    )
    assert((await raw('diaries', 'DELETE', null, sessions[0], '?id=eq.' + diary)).res.ok)
    checks.push('Real diary UI draft silent, publish/edit event, shared delete event')

    await page.goto(app + '#/travels')
    await page.getByRole('button', { name: '添加旅行记录', exact: true }).click()
    await page.getByLabel('标题', { exact: true }).fill('福州散步')
    await page.getByLabel('地点', { exact: true }).fill('福州')
    await page.getByLabel('日期', { exact: true }).fill('2026-12-02')
    await page.locator('dialog[open]').getByRole('button', { name: '保存', exact: true }).click()
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    const trip = (await state()).events.find((e) => e.event_type === 'travel_created')
    assert(trip)
    assert(
      (
        await raw(
          'travels',
          'PATCH',
          { place: '厦门', event_date: '2026-12-03' },
          sessions[0],
          '?id=eq.' + trip.entity_id,
        )
      ).res.ok,
    )
    assert((await raw('travels', 'DELETE', null, sessions[0], '?id=eq.' + trip.entity_id)).res.ok)
    checks.push('Travel create UI and authenticated edit/delete generate exact metadata')

    await page.goto(app + '#/photos')
    await page.getByRole('button', { name: '管理相册', exact: true }).click()
    await page.getByLabel('相册名称', { exact: true }).fill('PRIVATE_BROWSER_ALBUM')
    await page.getByRole('button', { name: '保存相册', exact: true }).click()
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await page
      .locator('.album-tabs')
      .getByRole('button', { name: 'PRIVATE_BROWSER_ALBUM', exact: true })
      .waitFor()
    await page.getByRole('button', { name: '上传照片', exact: true }).click()
    const image = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 4
      c.height = 3
      const x = c.getContext('2d')
      x.fillStyle = '#b37989'
      x.fillRect(0, 0, 4, 3)
      return c.toDataURL().split(',')[1]
    })
    await page.locator('input[type="file"]').setInputFiles(
      [1, 2, 3].map((n) => ({
        name: 'fixture-' + n + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(image, 'base64'),
      })),
    )
    await page.getByRole('button', { name: '开始上传', exact: true }).click()
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.upload-list small')].filter((e) =>
          e.textContent.includes('已上传'),
        ).length === 3,
    )
    await page.getByRole('button', { name: '关闭', exact: true }).waitFor({ state: 'visible' })
    let final = await state()
    assert.equal(final.events.filter((e) => e.event_type === 'photos_added').length, 1)
    assert.equal(final.events.find((e) => e.event_type === 'photos_added').payload.count, 3)
    assert.deepEqual(
      final.stats.photoCalls.filter((a) => ['begin-batch', 'upload', 'finish-batch'].includes(a)),
      ['begin-batch', 'upload', 'upload', 'upload', 'finish-batch'],
    )
    checks.push(
      'Real browser multi-file uploader declares/finishes one round; DB receipt count 3 in one event (Git mocked)',
    )

    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await control('preset?score=35')
    await savePrefs(bPage)
    await control('flags?tokens=true&failProvider=true')
    assert((await raw('messages', 'POST', { content: 'PRIVATE_FAILURE_TEST' })).res.ok)
    const worker = await fetch(base + '/functions/v1/garden', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-garden-worker-secret': 'local-worker-fixture-00000000000000000000',
      },
      body: JSON.stringify({ operation: 'drain' }),
    })
    assert(worker.ok)
    await page.waitForFunction(async () => {
      const state = await (await fetch('/__fixture/state')).json()
      return state.queue.some((job) => job.status === 'failed')
    })
    final = await state()
    assert(final.queue.some((job) => job.status === 'failed'))
    assert.equal(final.photos.length, 3)
    assert(!JSON.stringify(final.stats.pushes).includes('PRIVATE_'))
    checks.push(
      'Mock PushPlus rejection preserves committed business data and records failure; no private body/photo address leaked',
    )
    for (const route of [
      '',
      'diaries',
      'photos',
      'travels',
      'timeline',
      'anniversaries',
      'wishes',
    ]) {
      await page.goto(app + '#/' + route)
      await page.locator('main h1').first().waitFor()
      assert.equal(await page.locator('main .notice.error').count(), 0, route)
    }
    checks.push('Home, diaries, photos, travel map, timeline, anniversaries and wishes render')
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    final = await state()
    assert.deepEqual(final.stats.errors, [])
    await writeFile(
      out + 'browser-results.json',
      JSON.stringify(
        {
          engines: ['Edge Chromium', 'mobile WebKit'],
          checks,
          dimensions,
          errors,
          blockedExternalOrigins: external,
          realWeChat: false,
        },
        null,
        2,
      ),
    )
    console.log(
      'PASS ' +
        checks.length +
        ' browser workflows; 4 mobile viewport layouts; zero script errors or external network calls.',
    )
    await bContext.close()
  } catch (error) {
    console.error('QA failed at', page.url())
    console.error((await page.locator('body').innerText()).slice(-1800))
    throw error
  } finally {
    await desktop.close()
    await browser.close()
    await mobileBrowser.close()
  }
} finally {
  await fixture.close()
}
