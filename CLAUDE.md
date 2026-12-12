# CLAUDE.md — Karacter News Online

> **This file is the source of truth for building Karacter News Online.**
> Any agent (Fable via Cowork or Claude Code) or human contributor must read this file **before writing any code** and must **not build outside what it defines**. If a task seems to require going beyond this file, **stop and ask** instead of guessing or expanding scope.

> **Local reference:** the Payload CMS scaffold also bundled implementation reference docs at `.claude/skills/payload/` (start with `SKILL.md`, details in `reference/`). Use it for Payload API/config specifics — it does not override this file; this file remains the source of truth for scope and decisions.

---

## 0. How to use this file (agent instructions)

- Read this file fully before starting any task.
- Build **one increment at a time** (see §9 Roadmap). Do not start the next increment until the current one meets its Definition of Done (§8).
- **Never add scope.** Deferred features (§5) are OUT until explicitly moved in.
- **Never add a new paid service, dependency, or piece of infrastructure without asking first.** Cost is the primary constraint.
- **Keep the site usable at all times.** New work is additive or sits behind a feature flag. A reader must never hit a dead end because something is half-built.
- When something is ambiguous or conflicts with this file, ask one concise question rather than guessing.
- Prefer the smallest change that satisfies the task. Do not refactor unrelated code.

---

## 1. What we're building (one paragraph)

Karacter News Online is a mobile-first multimedia news platform for Nigerian readers, engineered to scale globally without a rewrite. It publishes fast, SEO-strong articles, plus podcasts, with live radio as a later feature. It runs cheaply (target ≤ ₦50,000/month, launching well under ₦10,000) on a single VPS, fully containerised, self-hosted, and free-and-open-source wherever possible.

---

## 2. Locked decisions (change only via an ADR in `/docs/adr`)

| Area | Decision |
|------|----------|
| Framework | **Next.js (App Router) + Payload CMS 3 in the same app.** TypeScript everywhere. |
| CMS / API / Auth | **Payload** provides the admin UI at `/admin`, authentication, access control (RBAC), and data APIs (Local API in Server Components, plus REST/GraphQL). **Do NOT build a custom CMS or a separate backend service.** |
| Database | **PostgreSQL** (Payload Postgres adapter). |
| Media storage | **Cloudflare R2** via Payload's S3 storage adapter. Code only against the **S3 API** (portable to MinIO/B2). |
| Edge | **Cloudflare DNS** (free tier). Records pointing at Vercel are DNS only (grey cloud) — Vercel provides CDN + TLS (ADR-0006). **Cloudflare Workers + Workers Analytics Engine + D1** (free tier) run first-party analytics at `stats.karaktermedia.com` (ADR-0007). |
| Host | **Vercel (Hobby now; Pro before any revenue) + Neon free Postgres** (ADR-0006, 2026-11-11 — supersedes the Oracle ADR-0004/0005 and Hetzner after the Oct 2026 billing suspension). Scheduled publishing and nightly backups run as GitHub Actions; media uploads go browser → R2. The Docker stack in `infra/` is kept as the route back to a VPS. Kubernetes is a later phase, not now. |
| Email | **Brevo** free tier (transactional + early newsletter). |
| Search | **PostgreSQL full-text search** first. Meilisearch only when explicitly triggered. |
| Package manager | **pnpm**. |
| Brand & design | **Voice** direction locked. Tagline "News with character." Tokens + logos in §11. Visual design via Claude Design → Claude Code handoff (§12). |

If a change to any of the above seems necessary, write an ADR and get sign-off first.

---

## 3. Non-negotiable rules (guardrails)

1. **Always usable.** Never ship a change that leaves a reader at a dead end.
2. **Cost discipline.** No new paid service, dependency, or infra without approval. Prefer free/OSS.
3. **Self-host + portable.** S3 API only for storage. Avoid lock-in-heavy SDKs.
4. **Security.** RBAC enforced server-side via Payload access control. Secrets in env vars, never committed. Least-privilege DB user. Validate all input. Sanitise rich-text HTML server-side.
5. **Data safety.** Migrations are code and reviewed. **Set the migration strategy at the start and never mix Payload dev-mode auto-push with prod migrations** (this causes schema drift). Nightly `pg_dump` to R2 + a monthly restore test.
6. **SEO is a feature, not an afterthought.** Article content is server-rendered (SSR/SSG), never client-only. Every article ships metadata, `NewsArticle` JSON-LD, Open Graph/Twitter cards. Sitemap + news sitemap + robots.txt exist.
7. **Performance budget.** Mobile LCP < 2.5s, CLS < 0.1, INP < 200ms. Ship minimal JavaScript. Images served from R2/Cloudflare as WebP/AVIF with width/height set.
8. **Accessibility.** WCAG 2.1 AA on reading surfaces. Visible keyboard focus. Respect reduced-motion.
9. **No secrets, tokens, or PII in logs.**
10. **Git hygiene.** Conventional Commits. Protected `main`. PR + green CI before merge.

---

## 4. Scope — CURRENT INCREMENT

> **Active increment:** `Increment 8 — First-party analytics` (approved by the owner 2026-12-12, ADR-0007). Goal: measure progress toward **400k page views a month**. Phases, one PR each: **(0)** ADR + scope; **(1)** collector — Cloudflare Worker at `stats.karaktermedia.com` (origin check, bot filter, daily visitor hash with no IP stored, Analytics Engine, nightly daily totals to D1); **(2)** tracker — inline script on reader routes, ~2 requests per view (page view on load; one beacon on page hide with scroll depth, engaged time and tracked clicks); **(3)** article pages cached (ISR 60 s + on-publish revalidation), per-render `incrementViewCount` removed, Trending fed from analytics; **(4)** `/admin` dashboard — progress to 400k, views/visitors, sources incl. UTM, top articles/sections/authors, countries/devices, read depth, clicks. Cookieless; free tiers only (limits in ADR-0007). Out of scope: A/B testing, heatmaps, per-reader profiles, ad analytics.
>
> **Strategy (owner, 2026-12-12):** Vercel is a **growth-phase host**: its job is to build traffic and visibility cheaply. The ultimate goal is income from the site, and the site moves off Vercel once traffic justifies it. **Hard rule: off Vercel Hobby before the first ad or sponsorship goes live** (Hobby forbids commercial use, ADR-0006); the destination is the owner's call at the time (own VPS via the kept `infra/` Docker stack, or Vercel Pro). So everything built now must survive that move: analytics lives on Cloudflare, not Vercel; the tracker's endpoint is configurable; history is plain exportable SQL rows; nothing new may depend on Vercel-only features. The analytics dashboard is what tells the owner when the traffic is there.
>
> **Previous:** `Increment 7 — Editorial UI refresh` **closed 2026-11-12** (all five phases merged and live, PRs #10–#14; Lighthouse was not re-run on the phase 5 pages). Approved by the owner 2026-11-12; Increment 6 observability stays parked. Five phases, one PR each, every phase inside the §11 tokens and the §3.7/§3.8 budgets: **(1) navigation + footer** — section bar under the header built from top-level Categories, footer with sections/listen/editor links; **(2) homepage hierarchy** — lead + secondaries with summaries, dense Latest list, section blocks, Listen strip; **(3) cards + images** — lead/standard/compact variants, one-column mobile list, flat styling, fixed ratio + fallback image; **(4) article page** — standfirst, author block, more-from-section; **(5) polish** — category headers, search, 404, dark mode. §12 deviation agreed for this increment: the owner works from a phone, so phases are built in code and approved from screenshots of a local build instead of going through the Claude Design canvas; the token-compliance review in §12.4 still applies.
>
> **Earlier:** `Increment 5.5 — Go-live + YouTube embeds` **closed 2026-07-15**. The site is LIVE at **https://karaktermedia.com**: Hetzner CPX12 (Falkenstein, 167.233.213.136, firewall 22/80/443, 3G swap), Docker stack (app+postgres+caddy), Cloudflare proxied + Full (strict), migrations consolidated into a bootstrappable initial schema, nightly 02:15 pg_dump→R2 (manually tested, object confirmed in bucket), first admin created, client handbook in `docs/Karacter-Website-Handbook.docx`. Next per §9: Increment 6 (observability) when the box has room; live radio stays deferred.
>
> **INCIDENT + HOST MIGRATION (2026-11-11):** the Hetzner VPS was suspended for non-payment ~2026-10-23; the site served Cloudflare 522 for ~19 days before anyone noticed. No data lost — DB dump `backups/karacter-20261023-021501.sql.gz` and all media are in R2, code in GitHub. Oracle (ADR-0004/0005) was abandoned; moving to **Vercel Hobby + Neon** per **ADR-0006**. Upgrade to Vercel Pro before any ads or sponsorships go live (Hobby forbids commercial use). Shipped alongside: sitemap revalidation fix (Google had only ever indexed the 4 seed articles), **homepage ISR**, `backup.sh` alerting + prune guard, `REQUIRE_R2` boot guard. None of uptime monitoring, a backup healthcheck or a restore test was in place, which is why the outage ran 19 days. **All three are now done (2026-11-12):** uptime monitoring is set up outside the repo (confirmed by the owner); the backup healthcheck is `BACKUP_HEALTHCHECK_URL`, which `backup.sh` pings on healthchecks.io. **§3.5 restore test done 2026-11-12:** `bash infra/scripts/restore-test.sh` restored `karacter-20261112-094733.sql.gz` into a throwaway Postgres 17 with no SQL errors, 212 articles (matches live). Needs the R2 keys in `.env`. Repeat monthly; next due ~2026-12-12 — **blocked as of 2026-12-12:** the R2 keys were rotated 2026-11-26 and the current pair is only in GitHub Actions secrets and Vercel; the copies in local `.env` / `.env.vercel.local` are revoked. Either the owner puts the current keys in `.env`, or the test runs as a manual Actions workflow like `convert-legacy-media.yml`.
>
> **MEDIA FIXES (2026-12-12):** context — #22 (12-10) serves original images because Vercel's free image transformations ran out; #23 (12-11) serves media and podcast audio straight from R2's custom domain **`https://media.karaktermedia.com`** (`MEDIA_PUBLIC_URL`) to save Vercel function CPU (Hobby's 4 h Fluid Active CPU was ~75% used). The fallout, all fixed and verified on production:
> - **#24** — 132 originals were WebP (124) or AVIF (8), blank on older browsers (AVIF: iOS ≤15, Edge before 2024, older Samsung/Chrome/Firefox; WebP: iOS ≤13). The Media collection's `beforeOperation` hook `src/hooks/convertImageToJpeg.ts` now converts WebP/AVIF/HEIC uploads to JPEG (q85). `absoluteUrl()` (`src/utilities/getURL.ts`) fixes og/twitter/NewsArticle JSON-LD and podcast RSS cover + enclosure URLs, which had read `https://karaktermedia.comhttps://media…`. The `og` size is JPEG. `adminThumbnail` uses the size's R2 URL. `/api/media/file/*` and `/api/podcast-audio/file/*` (500 since #23) now 308-redirect to `MEDIA_PUBLIC_URL` (`redirects.ts`).
> - **#25** — fonts self-hosted (`next/font/local`, `src/app/(frontend)/fonts/`, OFL): Vercel builds had started failing to fetch Google Fonts, blocking every deploy.
> - **#26 / #27** — manual workflow `.github/workflows/convert-legacy-media.yml` runs `scripts/convert-legacy-media.mjs` with the Actions secrets. Inputs: task `convert-originals` | `regenerate-og`; mode `dry-run` (default, read-only) | `apply` (needs confirm `APPLY`). Run 48951509504 converted the 132 originals; run 48953420713 regenerated 114 WebP og sizes as JPEG. Verified: 0 WebP/AVIF originals or og sizes left; all 400 articles' `og:image` are JPEG/PNG and load. Superseded files are **kept** in R2; rollback logs are run artifacts (90 days).
> - **Rules from here:** images are served exactly as uploaded, so every original must be a format all browsers show (the hook enforces it). Media URLs are absolute — build feed/meta/JSON-LD URLs with `absoluteUrl()`, never `siteUrl + media.url`.
> - **Open:** the upload hook has not yet been seen on a live editor upload (the next WebP/AVIF upload should appear in Media as `.jpg`). A browser upload of WebP/AVIF leaves the browser's original in R2 unused, beside the JPEG (client uploads write before the server converts). Podcast show `atiku-tells-tinubu-to-prepare-handover-note` has an MP4 as its cover and no episode audio, so its feed is invalid for podcast apps (editor fix).
>
> **Known small issues (2026-07-15):** Users slug doesn't auto-generate from `name` (workaround: Unlock + type manually); admin Articles list shows `<No Author>` despite bylines working.
>
> **Decision (2026-07-15):** client approved the **Hetzner VPS** (original §2 plan) and sourced the domain **karaktermedia.com** — ADR-0003's Render detour is superseded before adoption. All media stays in R2 (kept from ADR-0003). Deploy via the `infra/` Docker stack; in-process jobs autoRun handles scheduled publishing (always-on box, no external cron needed).
> Update this line as we progress. Only build what the active increment lists in §9. Everything else is OUT.
>
> **Decision (2026-07-10):** the persistent on-air audio bar (§11 signature element) is **deferred to Increment 5 (Podcasts)** — there is no audio to play before then. Not required to close Increment 1.

---

## 5. Explicitly OUT of scope (until moved in via a decision)

- **Live radio** (has its own Feature Plan; do not build until greenlit)
- Comments
- Reader accounts / personalisation
- Full newsletter *sending* at scale (capture only, for now)
- AI features (summaries, semantic search, recommendations, auto-tagging)
- Native mobile app
- Video / VOD (self-hosted video and VOD infrastructure stay OUT. **Exception, approved 2026-07-12:** embedding the client's YouTube content — a `youtubeUrl` field on PodcastEpisodes rendering the YouTube player on episode pages, and a SiteSettings group for the channel link + live-stream embed. Embeds only; we never host or proxy video.)
- Internationalisation / multi-language
- Paywall / subscriptions

If a task touches any of these, stop and ask.

---

## 6. Data model (build Payload collections exactly like this)

Access rules are expressed per role: **admin, editor, author, contributor**. Public = unauthenticated reader.

**`Users`** (Payload auth collection)
- Fields: `email`, `password` (auth), `name`, `bio` (textarea), `avatar` (rel → Media), `role` (select: admin/editor/author/contributor), `socials` (group: x, instagram, linkedin).
- Access: admins manage all users; any user reads/updates **own** profile; public cannot read admin-only fields.

**`Articles`**
- Fields: `title`, `slug` (unique, indexed), `excerpt`, `body` (rich text / Lexical), `coverImage` (rel → Media), `category` (rel → Categories), `tags` (rel → Tags, many), `author` (rel → Users), `status` (select: draft/in_review/scheduled/published/archived), `isBreaking` (checkbox), `viewCount` (number, system-managed), `publishedAt` (date), `seo` (group: title, description, ogImage).
- Access: authors/contributors CRUD **own** drafts and submit for review; editors/admins CRUD all; **public reads only `status = published`**.
- Hooks: on publish → sync to search index (Increment 3), regenerate feeds/sitemaps as needed.

**`Categories`**: `name`, `slug` (unique), `parent` (self-rel, optional).

**`Tags`**: `name`, `slug` (unique).

**`Media`** (upload collection → R2): `alt` (required), auto-generated responsive sizes, WebP/AVIF.

**`PodcastShows`** *(Increment 5)*: `title`, `slug`, `description`, `coverImage`.

**`PodcastEpisodes`** *(Increment 5)*: `show` (rel), `title`, `showNotes`, `audio` (upload → R2), `duration` (system), `publishedAt`.

**Globals**
- `SiteSettings`: site name, logo (Media), primary nav, social links, homepage featured slots (breaking, hero, featured categories).

---

## 7. Routes & folder structure

**Reader routes (Next.js App Router):**
```
/                         home
/article/[slug]           article
/category/[slug]          category listing (paginated)
/author/[slug]            author profile + their articles
/search                   search results
/podcasts                 podcast index            (Increment 5)
/podcasts/[show]/[ep]     episode page             (Increment 5)
/admin                    Payload admin (auto)
/sitemap.xml /news-sitemap.xml /robots.txt         SEO
/feed.xml                 site RSS
/podcasts/[show]/rss.xml  podcast RSS              (Increment 5)
```

**Folder layout (Payload-in-Next.js):**
```
app/
  (frontend)/            reader pages (Server Components, Payload Local API)
    page.tsx
    article/[slug]/page.tsx
    category/[slug]/page.tsx
    author/[slug]/page.tsx
    search/page.tsx
  (payload)/
    admin/[[...segments]]/page.tsx   Payload admin (auto-generated)
    api/                              Payload REST/GraphQL (auto)
collections/             Articles.ts, Categories.ts, Tags.ts, Users.ts, Media.ts, ...
globals/                 SiteSettings.ts
access/                  reusable access-control fns (isAdmin, isEditor, isOwner, ...)
lib/                     seo.ts (JSON-LD/metadata), payload helpers, feeds, sitemaps
components/              shared UI (built to the design from Claude Design)
payload.config.ts        wires DB, collections, globals, plugins, storage adapter
payload-types.ts         auto-generated types (do not edit by hand)
infra/                   Dockerfile, docker-compose.yml, Caddyfile, scripts/
docs/adr/                Architecture Decision Records
.env.example             documents every env var
```

---

## 8. Definition of Done (applies to every increment)

- [ ] Meets the active increment's scope exactly, nothing extra.
- [ ] Deployed (or cleanly deployable) to production; the live site is still usable.
- [ ] SEO intact where relevant (metadata, JSON-LD, sitemap).
- [ ] Lighthouse mobile ≥ 90 Performance and ≥ 95 SEO on affected pages.
- [ ] Backups + a tested restore still work (once infra exists).
- [ ] `.env.example` and README updated; an ADR written if a locked decision changed.
- [ ] Commits follow Conventional Commits; CI green.

---

## 9. Roadmap — build in this order

| # | Increment | Scope (build only this) | Result |
|---|-----------|--------------------------|--------|
| 0 | **Walking Skeleton** | Scaffold Next.js + Payload + local Postgres (Docker); one real SSR page; Git + CI to prod; nightly backup wired. | Pipeline proven, site live but quiet |
| 1 | **Usable Read Site** | Article/Category/Author/Media collections + reader pages (home, article, category, author) + SEO baseline. Minimal authoring is fine. | **PUBLIC SOFT-LAUNCH — site is usable** |
| 2 | **Self-Serve CMS** | Full editorial workflow (draft→review→scheduled→published) + RBAC access rules. (Mostly free via Payload.) | Editors publish without a developer |
| 3 | **Search** | Postgres full-text search + results UI + filters. (Meilisearch only if triggered.) | Readers can find stories |
| 4 | **Breaking / Trending / Newsletter capture** | Breaking flag surfacing; simple view-count Trending; email capture via Brevo. | Feels like a live newsroom |
| 5 | **Podcasts** | Show/episode collections + audio→R2 + valid RSS + player. | Multimedia, still ₦0 |
| 5.5 | **Go-live + YouTube embeds** | Production deploy (host per §2/ADR) + CI + nightly backups + domain; YouTube embed fields (episode `youtubeUrl`, SiteSettings channel/live embed). | Client can test everything on a real URL |
| 6 | **Observability upgrade** | Prometheus/Grafana/Loki + alerts (when the box has room). | See problems before readers do |
| 7 | **Editorial UI refresh** | Section navigation + footer; homepage hierarchy; card variants; article page; polish (see §4 for the phases). No new collections or paid services. | Reads like a newsroom, not a blog template |
| 8 | **First-party analytics** | Cloudflare Worker collector + Analytics Engine/D1; tracker script; cached article pages; `/admin` dashboard (see §4 and ADR-0007). Free tiers only. | Know progress toward 400k views a month |
| — | **Feature: Live Radio** | Only when earned (editorial commitment + audience + budget for its own box). See Feature Plan. | Deferred |

---

## 10. When to STOP and ask

- A task needs a new paid service, dependency, or piece of infrastructure.
- A task needs a feature that is currently OUT of scope (§5).
- A schema change that is not a clean, reviewed migration.
- Anything that would leave the site unusable, even briefly, for readers.
- Anything ambiguous or in conflict with this file.

---

## 11. Brand & design system (locked)

**Name meaning:** "Karacter" (with a K) = *character* — personality and boldness (news with a voice) and integrity (a publication of character). Direction: **Voice** (audio-forward identity). **Tagline: "News with character."**

**Logo assets** (in `/public` or `/brand`):
- `karacter-wordmark.svg` — primary horizontal wordmark (ink, for light backgrounds).
- `karacter-monogram.svg` — app icon / favicon / avatar (ink tile, white K, amber on-air dot).
- Reversed (paper-on-ink) wordmark for dark surfaces — generate from the primary as needed.

**Signature element — the on-air motif:** the amber dot from the logo also lives in the **persistent audio bar**. It **pulses amber** when live radio is on-air (later) and shows **scarlet** when a podcast is playing. Logo and product breathe together. Build the audio bar to survive navigation.

**Color tokens** (define once as CSS variables + Tailwind theme; use by role, never hardcode hex in components):

| Token | Hex | Role |
|-------|-----|------|
| `--ink` | `#16130E` | Text, trust, dark surfaces |
| `--paper` | `#F6F7F5` | Page background |
| `--surface` | `#ECEEEA` | Cards, dividers, quiet fills |
| `--scarlet-brand` | `#E23140` | Brand scarlet: logo, large display text (≥24px / 19px bold), non-text accents only (ADR-0001) |
| `--scarlet` | `#CC2130` light / `#F2606B` dark | Text accent: breaking news labels, links, podcast-playing accent (use sparingly). Theme-aware for WCAG AA (ADR-0001) |
| `--scarlet-fill` | `#CC2130` | Scarlet backgrounds carrying paper text (ticker, breaking badge) (ADR-0001) |
| `--amber` | `#F2A93B` | On-air / audio / now-playing |

**Type roles:** Display = a condensed grotesque used with restraint (headlines). Body = a readable serif for long-form. Utility = a mono/tight sans for bylines, timestamps, data. Set a clear scale with real weight contrast. Self-host fonts, `font-display: swap`, subset.

**Rules:** headline hierarchy is unmistakable; Scarlet is the one loud color, used sparingly; Amber is reserved for audio/on-air; WCAG AA contrast on all text.

---

## 12. Design → code workflow (Claude Design)

Visual design is done in **Claude Design**, then handed to the coding agent. Do not hand-rebuild designs from screenshots.

1. Once a repo exists (Increment 0–1) with the Tailwind theme + brand tokens above, **import this repo's design system into Claude Design** (or upload the brand sheet + logo assets so it designs in-brand from the first prompt).
2. Design/iterate screens on the Claude Design canvas (chat for structure, canvas drag/comments for small tweaks — small tweaks on-canvas avoid burning a full model turn).
3. **Hand off to Claude Code** via the handoff bundle (or `/design` round-trip). Claude Code implements into the real Next.js + Payload components using the tokens above.
4. **Review for token compliance** before merge — Claude Design reads hex values but does not enforce semantic token *roles*, so confirm the output uses `--scarlet`/`--amber` by role, not by accident. This review is part of Definition of Done.

---

*Keep this file updated as the single source of truth. If reality and this file disagree, fix one of them on purpose, not by accident.*
