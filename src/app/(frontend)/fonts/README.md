# Self-hosted fonts (CLAUDE.md §11)

Latin subsets, downloaded from Google Fonts on 2026-12-12 and loaded with
`next/font/local` in `../layout.tsx`. Builds no longer fetch fonts from
Google: Vercel's build network started failing those requests, which
blocked every deploy.

| File | Family | Weights |
|---|---|---|
| `oswald-latin-500-700.woff2` | Oswald (variable) | 500–700 |
| `source-serif-4-latin-400-600.woff2` | Source Serif 4 (variable) | 400–600 |
| `ibm-plex-mono-500-latin.woff2` | IBM Plex Mono | 500 |
| `ibm-plex-mono-600-latin.woff2` | IBM Plex Mono | 600 |

All three families are licensed under the SIL Open Font License 1.1
(https://openfontlicense.org), which permits bundling and redistribution.
Copyright: Oswald, The Oswald Project Authors; Source Serif 4, Adobe;
IBM Plex Mono, IBM Corp.
