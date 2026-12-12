# ADR-0007: First-party analytics on Cloudflare Workers

- **Status:** Accepted
- **Date:** 2026-12-12
- **Decision maker:** Drix (owner)
- **Amends:** CLAUDE.md §2 "Edge" (adds Cloudflare Workers, Workers Analytics
  Engine and D1 alongside Cloudflare DNS and R2); §9 roadmap (adds
  Increment 8)
- **Relates to:** ADR-0006 (Vercel Hobby + Neon)

## Context

The owner's goal is **400,000 page views a month**. The site has no way to
measure progress toward it:

- No analytics of any kind. Vercel Web Analytics was considered (#29) and
  declined: on Hobby it records page views only (no click events, no UTM),
  keeps 1 month, and its 50,000 events/month are shared with the owner's
  other projects.
- `articles.view_count` increments on every server render, including bots
  and link-preview fetchers, and has no dates. In Dec 2026 every one of 400
  articles sat between 12 and 174 "views", which is crawler traffic rather
  than readership.
- Google Search Console shows search only: 3 clicks and 283 impressions
  between 11 Nov and 10 Dec 2026.

Hosting limits make the "where" decisive. 400k views ≈ 13,000 a day.
Article pages currently render on every request, so each view is a Vercel
function run plus a database write. Hobby allows 4 hours of Active CPU a
month (the team had already used ~75% before media moved to R2). At an
estimated ~50 ms per render, 400k renders is ~5.5 hours. Analytics written
through Vercel functions would add another run per event on top.

The owner also set the strategy on 2026-12-12: **Vercel is a growth-phase
host.** Its job is to build traffic and visibility cheaply; the ultimate
goal is income from the site, and the site leaves Vercel once traffic
justifies it, and in any case before the first ad (Hobby forbids
commercial use, ADR-0006). Analytics must therefore outlive the Vercel
period, and is what tells the owner when the traffic is there.

## Decision

Build first-party, cookieless analytics outside Vercel, and cache article
pages:

1. **Collector:** a Cloudflare Worker on `stats.karaktermedia.com`, in the
   same Cloudflare account as DNS and R2. It accepts beacons only from the
   site's origin, drops known bots, derives country from Cloudflare and
   device class from the User-Agent, and computes a daily visitor hash from
   a secret daily salt + IP + User-Agent. **The IP is never stored**; the
   hash cannot be linked across days.
2. **Storage:** Workers Analytics Engine for event detail (3-month
   retention); a nightly Cron Trigger rolls daily totals into Cloudflare D1
   for permanent history.
3. **Tracker:** an inline script (target < 1 KB) on reader routes only:
   a page view on load, and one combined beacon when the page is hidden
   (scroll depth, engaged time, clicks on share buttons, homepage slots and
   outbound links). About two requests per view.
4. **Metrics (v1):** views and unique visitors with progress toward 400k a
   month; traffic sources (WhatsApp, Facebook, X, Google, direct, UTM);
   article performance by article, section, author, country and device;
   read depth, engaged time and tracked clicks.
5. **Dashboard:** a custom view inside Payload `/admin`, reading from the
   Worker's authenticated stats API on the server.
6. **Portable by design:** nothing runs on Vercel. The tracker posts to a
   configurable endpoint (`NEXT_PUBLIC_STATS_URL`), so the site can move
   hosts without touching analytics, and the collector can later be swapped
   for a self-hosted one without touching the site. Daily totals are plain
   SQL rows that can be exported at any time.
7. **Article pages cached:** ISR with a short revalidate (60 s) plus the
   existing on-publish revalidation, so a view no longer costs a Vercel
   function run. The per-render `incrementViewCount` is removed; Trending is
   fed from analytics instead.

## Consequences

- ₦0 at the target. Free-plan limits (Cloudflare docs, checked 2026-12-12):
  Workers 100,000 requests/day (resets 00:00 UTC; over the limit Cloudflare
  returns error 1027) and 10 ms CPU per request; Analytics Engine 100,000
  data points written and 10,000 read queries per day, data kept 3 months;
  D1 100,000 rows written and 5 million read per day, 5 GB storage. At ~2
  requests per view the free tier covers ~50,000 views/day, about 3.7× the
  target's daily average. A viral day beyond that loses analytics events
  (never page views) until midnight UTC. Workers Paid ($5/month) lifts the
  cap, which is a decision for when it happens.
- No cookies, no IP storage, no cross-day identity, so no consent banner is
  required for this tracking. "Unique visitors" are daily uniques, not
  people.
- Ad blockers will block some beacons, so counts are a floor.
- Cloudflare Workers joins the stack. It is deployed from the repo by a
  GitHub Actions workflow with a scoped Cloudflare API token held as a
  secret, keeping §3.3 portability: the Worker is small, and its storage
  contract is plain SQL over daily rows.
- Cached article pages show edits within ~60 s instead of instantly (on
  publish, revalidation is immediate).
- Before any ads go live the site must leave Vercel Hobby, either for its
  own VPS (the `infra/` Docker stack is kept for this) or for Vercel Pro.
  That choice is the owner's at the time. The analytics carries over
  unchanged either way, and caching keeps the site inside Hobby's CPU limit
  until then.

## Alternatives considered

- **Vercel Web Analytics (#29):** page views only on Hobby, 1-month window,
  50k events/month shared across projects. Declined by the owner.
- **Vercel route + Neon:** every event becomes a function run plus a write.
  Not viable near the target on Hobby, and Neon's free 0.5 GB fills within
  months.
- **Self-hosted Umami or Plausible:** needs a server, which the site no
  longer has (ADR-0006).
- **Cloudflare Web Analytics (free):** no click or scroll events, no API
  for a custom dashboard, and not first-party data.
