// Reporting side of the collector (ADR-0007): Analytics Engine SQL queries,
// the nightly roll-up into D1, and the token-protected stats API that the
// /admin dashboard reads.
//
// Counts are sample-weighted (SUM(_sample_interval)), as Cloudflare's
// sampling docs require. Visitors are count(DISTINCT index1); the index is
// the daily visitor id, so distinct counts stay accurate under sampling.

import { BLOB } from './lib.js'

export const DATASET = 'karacter_events'

const b = (name) => `blob${BLOB[name]}`

// Breakdowns rolled up per day into daily_dims.
export const DIMS = {
  country: b('country'),
  device: b('device'),
  browser: b('browser'),
  section: b('section'),
  author: b('author'),
  channel: b('channel'),
  source: b('source'),
  referrer: b('referrerHost'),
  utm_source: b('utmSource'),
  utm_medium: b('utmMedium'),
  utm_campaign: b('utmCampaign'),
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function dayWindow(day) {
  if (!DAY_RE.test(day)) throw new Error(`bad day: ${day}`)
  const start = new Date(`${day}T00:00:00Z`)
  const end = new Date(start.getTime() + 86400000)
  const f = (d) => d.toISOString().slice(0, 19).replace('T', ' ')
  return `timestamp >= toDateTime('${f(start)}') AND timestamp < toDateTime('${f(end)}')`
}

export function totalsSql(where) {
  return `SELECT
  sumIf(_sample_interval, ${b('type')} = 'pv') AS views,
  count(DISTINCT index1) AS visitors,
  sumIf(_sample_interval, ${b('type')} = 'leave') AS leaves,
  sumIf(_sample_interval * double1, ${b('type')} = 'leave') AS scroll_sum,
  sumIf(_sample_interval * double2, ${b('type')} = 'leave') AS engaged_sum,
  sumIf(_sample_interval, ${b('type')} = 'click') AS clicks
FROM ${DATASET} WHERE ${where} FORMAT JSON`
}

export function pagesSql(where, limit = 500) {
  return `SELECT ${b('path')} AS path, ${b('slug')} AS slug, ${b('section')} AS section, ${b('author')} AS author,
  sumIf(_sample_interval, ${b('type')} = 'pv') AS views,
  count(DISTINCT index1) AS visitors,
  sumIf(_sample_interval, ${b('type')} = 'leave') AS leaves,
  sumIf(_sample_interval * double1, ${b('type')} = 'leave') AS scroll_sum,
  sumIf(_sample_interval * double2, ${b('type')} = 'leave') AS engaged_sum
FROM ${DATASET} WHERE ${where}
GROUP BY path, slug, section, author ORDER BY views DESC LIMIT ${limit} FORMAT JSON`
}

export function dimSql(column, where, limit = 200) {
  return `SELECT ${column} AS value,
  sumIf(_sample_interval, ${b('type')} = 'pv') AS views,
  count(DISTINCT index1) AS visitors
FROM ${DATASET} WHERE ${where} AND ${b('type')} = 'pv'
GROUP BY value ORDER BY views DESC LIMIT ${limit} FORMAT JSON`
}

export function clicksSql(where, limit = 200) {
  return `SELECT ${b('target')} AS target, SUM(_sample_interval) AS clicks
FROM ${DATASET} WHERE ${where} AND ${b('type')} = 'click'
GROUP BY target ORDER BY clicks DESC LIMIT ${limit} FORMAT JSON`
}

/** Run an Analytics Engine SQL query; returns the `data` rows. */
export async function aeQuery(env, sql) {
  if (!env.AE_READ_TOKEN || !env.CF_ACCOUNT_ID) {
    const err = new Error('analytics read token not configured')
    err.status = 503
    throw err
  }
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
    { method: 'POST', headers: { Authorization: `Bearer ${env.AE_READ_TOKEN}` }, body: sql },
  )
  const text = await res.text()
  if (!res.ok) {
    const err = new Error(`AE SQL ${res.status}: ${text.slice(0, 300)}`)
    err.status = 502
    throw err
  }
  return JSON.parse(text).data || []
}

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v))
const avg = (sum, n) => (num(n) > 0 ? Math.round((num(sum) / num(n)) * 10) / 10 : null)

/**
 * Roll one UTC day up from Analytics Engine into D1. Idempotent: the day's
 * rows are replaced, so re-running (or back-filling within Analytics
 * Engine's 3-month retention) is safe.
 */
export async function rollupDay(env, day) {
  const where = dayWindow(day)
  const [totals] = await aeQuery(env, totalsSql(where))
  const pages = await aeQuery(env, pagesSql(where))
  const dims = {}
  for (const [dim, col] of Object.entries(DIMS)) dims[dim] = await aeQuery(env, dimSql(col, where))
  const clicks = await aeQuery(env, clicksSql(where))

  const now = new Date().toISOString()
  const stmts = [
    env.DB.prepare('DELETE FROM daily_totals WHERE day = ?').bind(day),
    env.DB.prepare('DELETE FROM daily_pages WHERE day = ?').bind(day),
    env.DB.prepare('DELETE FROM daily_dims WHERE day = ?').bind(day),
    env.DB.prepare('DELETE FROM daily_clicks WHERE day = ?').bind(day),
    env.DB.prepare(
      `INSERT INTO daily_totals (day, views, visitors, leaves, avg_scroll, avg_engaged, clicks, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      day,
      num(totals?.views),
      num(totals?.visitors),
      num(totals?.leaves),
      avg(totals?.scroll_sum, totals?.leaves),
      avg(totals?.engaged_sum, totals?.leaves),
      num(totals?.clicks),
      now,
    ),
  ]
  const pageStmt = env.DB.prepare(
    `INSERT INTO daily_pages (day, path, slug, section, author, views, visitors, avg_scroll, avg_engaged)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const p of pages) {
    if (!p.path || num(p.views) === 0) continue
    stmts.push(
      pageStmt.bind(
        day,
        p.path,
        p.slug || '',
        p.section || '',
        p.author || '',
        num(p.views),
        num(p.visitors),
        avg(p.scroll_sum, p.leaves),
        avg(p.engaged_sum, p.leaves),
      ),
    )
  }
  const dimStmt = env.DB.prepare(
    'INSERT INTO daily_dims (day, dim, value, views, visitors) VALUES (?, ?, ?, ?, ?)',
  )
  for (const [dim, rows] of Object.entries(dims))
    for (const r of rows)
      if (num(r.views) > 0) stmts.push(dimStmt.bind(day, dim, r.value || '', num(r.views), num(r.visitors)))
  const clickStmt = env.DB.prepare('INSERT INTO daily_clicks (day, target, clicks) VALUES (?, ?, ?)')
  for (const c of clicks) if (c.target) stmts.push(clickStmt.bind(day, c.target, num(c.clicks)))

  await env.DB.batch(stmts)
  return { day, views: num(totals?.views), pages: pages.length, statements: stmts.length }
}

// ---------- Stats API (dashboard) ----------

function range(url) {
  const today = new Date().toISOString().slice(0, 10)
  const from = url.searchParams.get('from') || `${today.slice(0, 7)}-01`
  const to = url.searchParams.get('to') || today
  if (!DAY_RE.test(from) || !DAY_RE.test(to)) throw Object.assign(new Error('bad range'), { status: 400 })
  return { from, to, today }
}

const limitParam = (url, def, max) =>
  Math.min(max, Math.max(1, Number(url.searchParams.get('limit')) || def))

/**
 * GET /v1/summary   daily totals in range (D1) + month to date + today live
 * GET /v1/pages     top pages in range (D1)
 * GET /v1/dims?dim= breakdown in range (D1); dim in DIMS
 * GET /v1/clicks    click targets in range (D1)
 * GET /v1/today     live totals + top pages for today (Analytics Engine)
 * POST /v1/rollup?day=YYYY-MM-DD   back-fill one day
 * Completed days come from D1; today comes live from Analytics Engine.
 */
export async function handleStats(request, env, url) {
  const auth = request.headers.get('Authorization') || ''
  if (!env.STATS_TOKEN || auth !== `Bearer ${env.STATS_TOKEN}`) return json({ error: 'unauthorized' }, 401)

  try {
    const route = url.pathname.replace(/^\/v1\//, '')

    if (route === 'rollup' && request.method === 'POST') {
      const day = url.searchParams.get('day') || ''
      return json(await rollupDay(env, day))
    }
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405)

    if (route === 'today') {
      const where = dayWindow(new Date().toISOString().slice(0, 10))
      const [totals] = await aeQuery(env, totalsSql(where))
      const pages = await aeQuery(env, pagesSql(where, limitParam(url, 20, 100)))
      return json({ totals: totals || {}, pages })
    }

    const { from, to, today } = range(url)

    if (route === 'summary') {
      const days = await env.DB.prepare(
        'SELECT * FROM daily_totals WHERE day BETWEEN ? AND ? ORDER BY day',
      )
        .bind(from, to)
        .all()
      const month = today.slice(0, 7)
      const mtd = await env.DB.prepare(
        "SELECT COALESCE(SUM(views),0) AS views, COUNT(*) AS days FROM daily_totals WHERE day >= ? AND day < ?",
      )
        .bind(`${month}-01`, today)
        .first()
      let live = null
      try {
        ;[live] = await aeQuery(env, totalsSql(dayWindow(today)))
      } catch (e) {
        live = { error: e.message }
      }
      return json({ from, to, days: days.results, monthToDate: mtd, today: live })
    }
    if (route === 'pages') {
      const rows = await env.DB.prepare(
        `SELECT path, MAX(slug) AS slug, MAX(section) AS section, MAX(author) AS author,
                SUM(views) AS views, SUM(visitors) AS visitor_days,
                ROUND(SUM(avg_scroll * views) / NULLIF(SUM(CASE WHEN avg_scroll IS NOT NULL THEN views END), 0), 1) AS avg_scroll,
                ROUND(SUM(avg_engaged * views) / NULLIF(SUM(CASE WHEN avg_engaged IS NOT NULL THEN views END), 0), 1) AS avg_engaged
         FROM daily_pages WHERE day BETWEEN ? AND ?
         GROUP BY path ORDER BY views DESC LIMIT ?`,
      )
        .bind(from, to, limitParam(url, 50, 500))
        .all()
      return json({ from, to, pages: rows.results })
    }
    if (route === 'dims') {
      const dim = url.searchParams.get('dim') || ''
      if (!(dim in DIMS)) return json({ error: `dim must be one of ${Object.keys(DIMS).join(', ')}` }, 400)
      const rows = await env.DB.prepare(
        `SELECT value, SUM(views) AS views, SUM(visitors) AS visitor_days FROM daily_dims
         WHERE dim = ? AND day BETWEEN ? AND ? GROUP BY value ORDER BY views DESC LIMIT ?`,
      )
        .bind(dim, from, to, limitParam(url, 50, 500))
        .all()
      return json({ from, to, dim, rows: rows.results })
    }
    if (route === 'clicks') {
      const rows = await env.DB.prepare(
        `SELECT target, SUM(clicks) AS clicks FROM daily_clicks
         WHERE day BETWEEN ? AND ? GROUP BY target ORDER BY clicks DESC LIMIT ?`,
      )
        .bind(from, to, limitParam(url, 50, 500))
        .all()
      return json({ from, to, clicks: rows.results })
    }
    return json({ error: 'not found' }, 404)
  } catch (e) {
    return json({ error: e.message }, e.status || 500)
  }
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
