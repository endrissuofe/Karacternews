// Pure helpers for the analytics collector (ADR-0007). No Worker globals at
// import time, so `node --test` can exercise them.

/** Event types the tracker sends. */
export const EVENT_TYPES = new Set(['pv', 'leave'])

const MAX_BODY_BYTES = 4096
const MAX_CLICKS = 10
const MAX_FIELD = 200

// Crawlers, link-preview fetchers (WhatsApp/Facebook/X/Telegram/Slack
// unfurlers), headless browsers and HTTP libraries. Real readers' browsers
// match none of these.
const BOT_UA =
  /bot\b|bot\/|crawl|spider|slurp|mediapartners|facebookexternalhit|facebookcatalog|whatsapp\/|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|embedly|quora link preview|vkshare|pinterest|bingpreview|headlesschrome|phantomjs|lighthouse|pagespeed|gtmetrix|python-|python\/|curl\/|wget\/|go-http-client|okhttp|java\/|axios|node-fetch|undici|httpclient|scrapy|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|perplexity|amazonbot|applebot|yandex|baidu|duckduckbot|sogou|exabot|seznambot|uptimerobot|pingdom|statuscake|monitor/i

/** True for crawlers, preview fetchers, headless browsers and scripts. */
export function isBot(userAgent) {
  if (!userAgent || userAgent.length < 20) return true
  return BOT_UA.test(userAgent)
}

const clip = (v, n = MAX_FIELD) => (typeof v === 'string' ? v.slice(0, n) : '')

/**
 * Parse and validate a beacon body. Returns null for anything malformed,
 * oversized, off-site or aimed at /admin.
 */
export function parseBeacon(text, siteHost) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_BODY_BYTES) return null
  let b
  try {
    b = JSON.parse(text)
  } catch {
    return null
  }
  if (!b || typeof b !== 'object' || b.v !== 1 || !EVENT_TYPES.has(b.t)) return null

  let url
  try {
    url = new URL(clip(b.u, 1000), `https://${siteHost}`)
  } catch {
    return null
  }
  if (url.host !== siteHost) return null
  const path = normalizePath(url.pathname)
  if (!path || path.startsWith('/admin') || path.startsWith('/api/') || path.startsWith('/next/'))
    return null

  const utm = {
    source: clip(url.searchParams.get('utm_source') || '', 80).toLowerCase(),
    medium: clip(url.searchParams.get('utm_medium') || '', 80).toLowerCase(),
    campaign: clip(url.searchParams.get('utm_campaign') || '', 120),
  }

  const m = b.m && typeof b.m === 'object' ? b.m : {}
  const meta = { slug: clip(m.s, 160), section: clip(m.c, 80), author: clip(m.a, 80) }

  const out = { type: b.t, path, referrer: clip(b.r, 500), utm, meta }

  if (b.t === 'leave') {
    out.scroll = clampNumber(b.sd, 0, 100)
    out.engaged = clampNumber(b.et, 0, 3600)
    out.clicks = Array.isArray(b.c)
      ? b.c
          .filter((x) => typeof x === 'string' && /^[a-z0-9:_\-./]{1,80}$/i.test(x))
          .slice(0, MAX_CLICKS)
      : []
  }
  return out
}

function clampNumber(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** Lower-case, no trailing slash (except root), no repeated slashes. */
export function normalizePath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return ''
  let p = pathname.replace(/\/{2,}/g, '/')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p.slice(0, 300).toLowerCase()
}

const SEARCH = [
  [/(^|\.)google\./, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)yahoo\./, 'yahoo'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)yandex\./, 'yandex'],
  [/(^|\.)ecosia\.org$/, 'ecosia'],
  [/(^|\.)opera\.com$/, 'opera-news'],
]
const SOCIAL = [
  [/(^|\.)whatsapp\.(com|net)$|^wa\.me$/, 'whatsapp'],
  [/(^|\.)facebook\.com$|^fb\.me$|(^|\.)fb\.com$/, 'facebook'],
  [/^t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, 'x'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'linkedin'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube'],
  [/^t\.me$|(^|\.)telegram\.(org|me)$/, 'telegram'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)threads\.net$/, 'threads'],
  [/(^|\.)snapchat\.com$/, 'snapchat'],
]
const UTM_ALIASES = {
  wa: 'whatsapp',
  whatsapp: 'whatsapp',
  fb: 'facebook',
  facebook: 'facebook',
  ig: 'instagram',
  instagram: 'instagram',
  twitter: 'x',
  x: 'x',
  tiktok: 'tiktok',
  telegram: 'telegram',
  google: 'google',
  newsletter: 'newsletter',
  brevo: 'newsletter',
  email: 'newsletter',
}

/**
 * Classify where a visit came from.
 * Returns { source, channel, referrerHost } where channel is one of
 * social | search | referral | internal | email | direct.
 * Order: UTM tag, then referrer host, then in-app browser hints (Facebook
 * and Instagram set FBAN/FBAV/Instagram in the UA but often send no
 * referrer), else direct. WhatsApp usually sends no referrer, so untagged
 * WhatsApp shares land in "direct"; tag shared links with
 * ?utm_source=whatsapp to see them.
 */
export function classifySource({ referrer, utmSource, userAgent, siteHost }) {
  let referrerHost = ''
  try {
    if (referrer) referrerHost = new URL(referrer).host.toLowerCase().replace(/^www\./, '')
  } catch {
    referrerHost = ''
  }
  const site = siteHost.replace(/^www\./, '')

  if (utmSource) {
    const s = UTM_ALIASES[utmSource] || utmSource
    const channel =
      s === 'newsletter'
        ? 'email'
        : SOCIAL.some(([, n]) => n === s)
          ? 'social'
          : SEARCH.some(([, n]) => n === s)
            ? 'search'
            : 'referral'
    return { source: s, channel, referrerHost }
  }
  if (referrerHost) {
    if (referrerHost === site || referrerHost.endsWith(`.${site}`))
      return { source: 'internal', channel: 'internal', referrerHost }
    for (const [re, name] of SEARCH)
      if (re.test(referrerHost)) return { source: name, channel: 'search', referrerHost }
    for (const [re, name] of SOCIAL)
      if (re.test(referrerHost)) return { source: name, channel: 'social', referrerHost }
    return { source: referrerHost, channel: 'referral', referrerHost }
  }
  const ua = userAgent || ''
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return { source: 'facebook', channel: 'social', referrerHost }
  if (/Instagram/.test(ua)) return { source: 'instagram', channel: 'social', referrerHost }
  return { source: 'direct', channel: 'direct', referrerHost }
}

/** mobile | tablet | desktop */
export function deviceType(userAgent) {
  const ua = userAgent || ''
  if (/iPad|Tablet|Nexus (7|9|10)|SM-T|Kindle|Silk/i.test(ua)) return 'tablet'
  if (/Mobi|iPhone|iPod|Android.*Mobile|Opera Mini|Windows Phone/i.test(ua)) return 'mobile'
  if (/Android/i.test(ua)) return 'tablet'
  return 'desktop'
}

/** Coarse browser family. */
export function browserName(userAgent) {
  const ua = userAgent || ''
  const rules = [
    [/FBAN|FBAV|FB_IAB/, 'facebook-app'],
    [/Instagram/, 'instagram-app'],
    [/Opera Mini|OPiOS.*Mini/, 'opera-mini'],
    [/OPR\/|Opera/, 'opera'],
    [/SamsungBrowser/, 'samsung'],
    [/UCBrowser|UCWEB/, 'uc'],
    [/Edg\//, 'edge'],
    [/Firefox\/|FxiOS/, 'firefox'],
    [/CriOS|Chrome\//, 'chrome'],
    [/Safari\//, 'safari'],
  ]
  for (const [re, name] of rules) if (re.test(ua)) return name
  return 'other'
}

const enc = new TextEncoder()

/**
 * Cookieless daily visitor id: HMAC-SHA256(secret, day | ip | ua), first 16
 * hex chars. The IP is used only here and never stored; the id changes
 * every day, so visitors cannot be followed across days.
 */
export async function visitorHash(secret, day, ip, userAgent) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${day}|${ip}|${userAgent}`))
  return [...new Uint8Array(sig)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** YYYY-MM-DD in UTC. */
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10)

/**
 * Analytics Engine data point layout. Index = daily visitor id, so
 * count(DISTINCT index1) stays accurate under sampling. Keep in sync with
 * the queries in stats.js.
 */
export const BLOB = {
  type: 1, // pv | leave | click
  path: 2,
  slug: 3,
  section: 4,
  author: 5,
  source: 6,
  channel: 7,
  referrerHost: 8,
  utmSource: 9,
  utmMedium: 10,
  utmCampaign: 11,
  country: 12,
  device: 13,
  browser: 14,
  target: 15, // click target, e.g. share:whatsapp
}
export const DOUBLE = { scroll: 1, engaged: 2 }

/** Build Analytics Engine data points for one parsed beacon. */
export function dataPoints(beacon, ctx) {
  const blobs = (type, target = '') => {
    const b = new Array(15).fill('')
    b[BLOB.type - 1] = type
    b[BLOB.path - 1] = beacon.path
    b[BLOB.slug - 1] = beacon.meta.slug
    b[BLOB.section - 1] = beacon.meta.section
    b[BLOB.author - 1] = beacon.meta.author
    b[BLOB.source - 1] = ctx.source.source
    b[BLOB.channel - 1] = ctx.source.channel
    b[BLOB.referrerHost - 1] = ctx.source.referrerHost
    b[BLOB.utmSource - 1] = beacon.utm.source
    b[BLOB.utmMedium - 1] = beacon.utm.medium
    b[BLOB.utmCampaign - 1] = beacon.utm.campaign
    b[BLOB.country - 1] = ctx.country
    b[BLOB.device - 1] = ctx.device
    b[BLOB.browser - 1] = ctx.browser
    b[BLOB.target - 1] = target
    return b
  }
  if (beacon.type === 'pv') {
    return [{ indexes: [ctx.visitor], blobs: blobs('pv'), doubles: [0, 0] }]
  }
  const points = [
    { indexes: [ctx.visitor], blobs: blobs('leave'), doubles: [beacon.scroll, beacon.engaged] },
  ]
  for (const target of beacon.clicks)
    points.push({ indexes: [ctx.visitor], blobs: blobs('click', target), doubles: [0, 0] })
  return points
}
