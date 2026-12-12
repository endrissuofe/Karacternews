// node --test analytics/test
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  BLOB,
  browserName,
  classifySource,
  dataPoints,
  deviceType,
  isBot,
  normalizePath,
  parseBeacon,
  visitorHash,
} from '../src/lib.js'
import { clicksSql, dayWindow, dimSql, DIMS, pagesSql, totalsSql } from '../src/stats.js'

const SITE = 'karaktermedia.com'
const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  operaMini:
    'Opera/9.80 (Android; Opera Mini/7.6.40234/191.400; U; en) Presto/2.12.423 Version/12.16',
  fbApp:
    'Mozilla/5.0 (Linux; Android 13; TECNO KI5k) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.48.79;]',
  desktopEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  samsung:
    'Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
}

test('real browsers are not bots', () => {
  for (const [name, ua] of Object.entries(UA)) assert.equal(isBot(ua), false, name)
})

test('crawlers, preview fetchers and scripts are bots', () => {
  for (const ua of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.23.20.0 A',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    'curl/8.5.0',
    'python-requests/2.32.3',
    'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    '',
    'short',
  ])
    assert.equal(isBot(ua), true, ua)
})

test('parseBeacon accepts a page view and reads UTM tags', () => {
  const b = parseBeacon(
    JSON.stringify({
      v: 1,
      t: 'pv',
      u: '/article/un-hunger?utm_source=WhatsApp&utm_medium=share&utm_campaign=dec',
      r: 'https://l.facebook.com/',
      m: { s: 'un-hunger', c: 'Foreign', a: 'Ebi Oboko' },
    }),
    SITE,
  )
  assert.equal(b.type, 'pv')
  assert.equal(b.path, '/article/un-hunger')
  assert.deepEqual(b.utm, { source: 'whatsapp', medium: 'share', campaign: 'dec' })
  assert.deepEqual(b.meta, { slug: 'un-hunger', section: 'Foreign', author: 'Ebi Oboko' })
})

test('parseBeacon clamps leave metrics and filters click targets', () => {
  const b = parseBeacon(
    JSON.stringify({
      v: 1,
      t: 'leave',
      u: '/',
      sd: 140,
      et: -5,
      c: ['share:whatsapp', 'home:lead', '<script>', 42, 'out:bbc.com', ...Array(20).fill('x')],
    }),
    SITE,
  )
  assert.equal(b.scroll, 100)
  assert.equal(b.engaged, 0)
  assert.deepEqual(b.clicks.slice(0, 3), ['share:whatsapp', 'home:lead', 'out:bbc.com'])
  assert.equal(b.clicks.length, 10)
})

test('parseBeacon rejects malformed, off-site and admin beacons', () => {
  const ok = { v: 1, t: 'pv', u: '/' }
  assert.ok(parseBeacon(JSON.stringify(ok), SITE))
  for (const bad of [
    'not json',
    '',
    JSON.stringify({ ...ok, v: 2 }),
    JSON.stringify({ ...ok, t: 'hack' }),
    JSON.stringify({ ...ok, u: 'https://evil.example/' }),
    JSON.stringify({ ...ok, u: '/admin/collections/articles' }),
    JSON.stringify({ ...ok, u: '/api/media/file/x.jpg' }),
    JSON.stringify({ ...ok, u: '/next/seed' }),
    'x'.repeat(5000),
  ])
    assert.equal(parseBeacon(bad, SITE), null, bad.slice(0, 40))
})

test('normalizePath', () => {
  assert.equal(normalizePath('/Article/Foo/'), '/article/foo')
  assert.equal(normalizePath('/'), '/')
  assert.equal(normalizePath('//a//b'), '/a/b')
  assert.equal(normalizePath('nope'), '')
})

test('classifySource: UTM, referrers, in-app browsers, direct', () => {
  const c = (o) => classifySource({ siteHost: SITE, userAgent: UA.androidChrome, ...o })
  assert.deepEqual(c({ utmSource: 'wa' }).source, 'whatsapp')
  assert.equal(c({ utmSource: 'whatsapp' }).channel, 'social')
  assert.equal(c({ utmSource: 'brevo' }).channel, 'email')
  assert.deepEqual(
    [c({ referrer: 'https://www.google.com.ng/' }).source, c({ referrer: 'https://www.google.com.ng/' }).channel],
    ['google', 'search'],
  )
  assert.equal(c({ referrer: 'https://l.facebook.com/l.php?u=x' }).source, 'facebook')
  assert.equal(c({ referrer: 'https://t.co/abc' }).source, 'x')
  assert.equal(c({ referrer: 'https://karaktermedia.com/category/sports' }).channel, 'internal')
  assert.deepEqual(
    [c({ referrer: 'https://www.nairaland.com/x' }).source, c({ referrer: 'https://www.nairaland.com/x' }).channel],
    ['nairaland.com', 'referral'],
  )
  assert.equal(c({ userAgent: UA.fbApp }).source, 'facebook')
  assert.deepEqual([c({}).source, c({}).channel], ['direct', 'direct'])
  assert.equal(c({ referrer: 'not a url' }).source, 'direct')
})

test('deviceType and browserName', () => {
  assert.equal(deviceType(UA.androidChrome), 'mobile')
  assert.equal(deviceType(UA.iphoneSafari), 'mobile')
  assert.equal(deviceType(UA.operaMini), 'mobile')
  assert.equal(deviceType(UA.ipad), 'tablet')
  assert.equal(deviceType(UA.desktopEdge), 'desktop')
  assert.equal(browserName(UA.androidChrome), 'chrome')
  assert.equal(browserName(UA.iphoneSafari), 'safari')
  assert.equal(browserName(UA.operaMini), 'opera-mini')
  assert.equal(browserName(UA.fbApp), 'facebook-app')
  assert.equal(browserName(UA.desktopEdge), 'edge')
  assert.equal(browserName(UA.samsung), 'samsung')
})

test('visitorHash: stable within a day, different across days, no raw IP', async () => {
  const a = await visitorHash('secret', '2026-12-12', '102.89.1.2', UA.androidChrome)
  const b = await visitorHash('secret', '2026-12-12', '102.89.1.2', UA.androidChrome)
  const c = await visitorHash('secret', '2026-12-13', '102.89.1.2', UA.androidChrome)
  const d = await visitorHash('other', '2026-12-12', '102.89.1.2', UA.androidChrome)
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.notEqual(a, d)
  assert.match(a, /^[0-9a-f]{16}$/)
  assert.ok(!a.includes('102'))
})

test('dataPoints: one per view, leave + one per click, index is the visitor', () => {
  const ctx = {
    visitor: 'abcd1234abcd1234',
    country: 'NG',
    device: 'mobile',
    browser: 'chrome',
    source: { source: 'whatsapp', channel: 'social', referrerHost: '' },
  }
  const pv = parseBeacon(JSON.stringify({ v: 1, t: 'pv', u: '/article/x', m: { s: 'x' } }), SITE)
  const [p] = dataPoints(pv, ctx)
  assert.deepEqual(p.indexes, ['abcd1234abcd1234'])
  assert.equal(p.blobs.length, 15)
  assert.equal(p.blobs[BLOB.type - 1], 'pv')
  assert.equal(p.blobs[BLOB.path - 1], '/article/x')
  assert.equal(p.blobs[BLOB.country - 1], 'NG')
  assert.equal(p.blobs[BLOB.source - 1], 'whatsapp')

  const leave = parseBeacon(
    JSON.stringify({ v: 1, t: 'leave', u: '/article/x', sd: 75, et: 42, c: ['share:whatsapp', 'out:bbc.com'] }),
    SITE,
  )
  const pts = dataPoints(leave, ctx)
  assert.equal(pts.length, 3)
  assert.deepEqual(pts[0].doubles, [75, 42])
  assert.deepEqual(
    pts.slice(1).map((x) => [x.blobs[BLOB.type - 1], x.blobs[BLOB.target - 1]]),
    [
      ['click', 'share:whatsapp'],
      ['click', 'out:bbc.com'],
    ],
  )
})

test('SQL: day window, sample weighting, dims', () => {
  assert.equal(
    dayWindow('2026-12-12'),
    "timestamp >= toDateTime('2026-12-12 00:00:00') AND timestamp < toDateTime('2026-12-13 00:00:00')",
  )
  assert.throws(() => dayWindow("2026-12-12'; DROP"))
  const w = dayWindow('2026-12-12')
  for (const sql of [totalsSql(w), pagesSql(w), dimSql(DIMS.country, w), clicksSql(w)]) {
    assert.match(sql, /_sample_interval/)
    assert.match(sql, /FROM karacter_events/)
    assert.match(sql, /FORMAT JSON$/)
  }
  assert.match(totalsSql(w), /count\(DISTINCT index1\)/)
  assert.equal(DIMS.country, 'blob12')
})
