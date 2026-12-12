// Karacter first-party analytics collector (ADR-0007).
//
//   POST /e          beacon from the site's tracker (text/plain JSON)
//   GET  /health     liveness
//   *    /v1/...     stats API for the /admin dashboard (Bearer STATS_TOKEN)
//   cron 00:20 UTC   roll yesterday up from Analytics Engine into D1
//
// Bindings (wrangler.toml): EVENTS (Analytics Engine), DB (D1).
// Vars: SITE_HOST, ALLOWED_ORIGINS, CF_ACCOUNT_ID.
// Secrets: SALT, STATS_TOKEN, AE_READ_TOKEN (Account Analytics: Read).

import {
  browserName,
  classifySource,
  dataPoints,
  deviceType,
  isBot,
  parseBeacon,
  utcDay,
  visitorHash,
} from './lib.js'
import { handleStats, json, rollupDay } from './stats.js'

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || ''
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())
  return allowed.includes(origin) ? origin : null
}

function cors(origin) {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : {}
}

async function collect(request, env) {
  const origin = allowedOrigin(request, env)
  // Always answer 204 so a blocked beacon never shows an error in the
  // reader's console; nothing is recorded unless every check passes.
  const done = () => new Response(null, { status: 204, headers: cors(origin) })
  if (!origin) return done()

  const ua = request.headers.get('User-Agent') || ''
  if (isBot(ua)) return done()

  const beacon = parseBeacon(await request.text(), env.SITE_HOST)
  if (!beacon) return done()

  const ip = request.headers.get('CF-Connecting-IP') || ''
  const visitor = await visitorHash(env.SALT, utcDay(), ip, ua)
  const ctx = {
    visitor,
    country: (request.cf && request.cf.country) || 'XX',
    device: deviceType(ua),
    browser: browserName(ua),
    source: classifySource({
      referrer: beacon.referrer,
      utmSource: beacon.utm.source,
      userAgent: ua,
      siteHost: env.SITE_HOST,
    }),
  }
  for (const point of dataPoints(beacon, ctx)) {
    try {
      env.EVENTS.writeDataPoint(point)
    } catch {
      // Analytics Engine over quota or unavailable: drop silently.
    }
  }
  return done()
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/e') {
      if (request.method === 'OPTIONS')
        return new Response(null, { status: 204, headers: cors(allowedOrigin(request, env)) })
      if (request.method === 'POST') return collect(request, env)
      return json({ error: 'method not allowed' }, 405)
    }
    if (url.pathname === '/health') return json({ ok: true })
    if (url.pathname.startsWith('/v1/')) return handleStats(request, env, url)
    return json({ error: 'not found' }, 404)
  },

  async scheduled(event, env, ctx) {
    const yesterday = utcDay(new Date(event.scheduledTime - 86400000))
    ctx.waitUntil(rollupDay(env, yesterday))
  },
}
