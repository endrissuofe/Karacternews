# Karacter analytics collector

First-party, cookieless analytics for karaktermedia.com (ADR-0007). A
Cloudflare Worker at **https://stats.karaktermedia.com**. It is deliberately
**not** part of the Next.js app, so it carries on unchanged when the site
leaves Vercel.

| Route | What |
|---|---|
| `POST /e` | Beacon from the site's tracker (text/plain JSON). Always answers 204; records only when the origin is the site, the browser isn't a bot, and the beacon parses. |
| `GET /health` | Liveness |
| `/v1/summary`, `/v1/pages`, `/v1/dims?dim=`, `/v1/clicks`, `/v1/today` | Stats API for the `/admin` dashboard. `Authorization: Bearer <STATS_TOKEN>`. `from`/`to` = `YYYY-MM-DD` (default: this month). |
| `POST /v1/rollup?day=YYYY-MM-DD` | Re-roll one day (back-fill), same auth |
| cron 00:20 UTC | Roll yesterday up from Analytics Engine into D1 |

## Data

- **Analytics Engine** dataset `karacter_events`, one data point per event,
  kept 3 months. `index1` = daily visitor id. Blob layout is `BLOB` in
  `src/lib.js`: 1 type (`pv`/`leave`/`click`), 2 path, 3 slug, 4 section,
  5 author, 6 source, 7 channel, 8 referrer host, 9–11 UTM source/medium/
  campaign, 12 country, 13 device, 14 browser, 15 click target. Doubles:
  1 scroll %, 2 engaged seconds.
- **D1** `karacter-analytics` (`migrations/`): `daily_totals`,
  `daily_pages`, `daily_dims`, `daily_clicks`. Permanent daily history in
  plain SQL. Export with
  `npx wrangler@4.168.0 d1 export karacter-analytics --remote --output=analytics.sql`.

## Privacy

No cookies and no client storage. The visitor id is
HMAC-SHA256(`SALT`, day | IP | User-Agent), truncated. The IP is used only
to compute it and is never stored, and the id changes every day.
Workers Logs (observability) is deliberately off, because invocation logs
can contain the IP.

## Deploy

`.github/workflows/deploy-analytics.yml` runs on pushes to `main` that touch
`analytics/`, or by hand. It applies D1 migrations, deploys, then sets the
secrets `SALT`, `STATS_TOKEN` and optional `AE_READ_TOKEN` (a Cloudflare
token with **Account Analytics: Read** only; without it, collection still
works but the roll-up and live stats return 503).

## Local

```sh
cd analytics
printf "SALT=x\nSTATS_TOKEN=y\nCF_ACCOUNT_ID=0\n" > .dev.vars   # gitignored
npx --yes wrangler@4.168.0 d1 migrations apply karacter-analytics --local
npx --yes wrangler@4.168.0 dev --local
node --test test/*.test.mjs
```

## Limits (free plan, checked 2026-12-12)

Workers 100k requests/day and 10 ms CPU per request; Analytics Engine 100k
data points written and 10k queries per day; D1 100k rows written and 5M
read per day. The tracker sends about 2 requests per page view, so the
free plan covers about 50k page views a day.
