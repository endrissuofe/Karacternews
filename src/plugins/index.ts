import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { s3Storage } from '@payloadcms/storage-s3'
import { nestedDocsPlugin } from '@payloadcms/plugin-nested-docs'
import { redirectsPlugin } from '@payloadcms/plugin-redirects'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { Plugin } from 'payload'
import { revalidateRedirects } from '@/hooks/revalidateRedirects'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'

import { Article, Page } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'

// Note: the search plugin (from the original template) has been removed
// for Increment 1 — full-text search is explicitly Increment 3 scope per
// CLAUDE.md's roadmap. Re-add it there.

// The admin's "Auto-generate" button fills the search headline with the
// article title. No " | Karacter News" here: generateArticleMeta appends it,
// so including it showed the brand twice.
const generateTitle: GenerateTitle<Article | Page> = ({ doc }) => {
  return doc?.title || ''
}

const generateURL: GenerateURL<Article | Page> = ({ doc }) => {
  const url = getServerSideURL()

  if (!doc?.slug) return url

  // Articles have a `category` field, Pages don't — cheap way to tell
  // the two document shapes apart without extra context plumbing.
  const isArticle = 'category' in doc

  return isArticle ? `${url}/article/${doc.slug}` : `${url}/${doc.slug}`
}

// Cloudflare R2 via the S3 adapter (CLAUDE.md §2 locked decision — code
// only against the S3 API, portable to MinIO/B2). Covers podcast audio
// (Increment 5) AND images (Increment 5.5/ADR-0003 — Render's disk is
// ephemeral, so local media storage is no longer viable in deployment).
// Only enabled when the R2 env vars exist, so dev machines and CI without
// credentials fall back to local file storage transparently.
// NOTE: enabling R2 on a machine with pre-existing local media files means
// those old files 404 (Payload serves via the adapter) — re-run the seed.
const r2Configured = Boolean(process.env.R2_BUCKET && process.env.R2_ENDPOINT)

// The fallback above is deliberate for dev and CI, but on a real deployment
// it is a silent data-loss path: uploads land on container-local disk and
// disappear with the container, with nothing logged. Set REQUIRE_R2=true in
// the server's .env so a missing/typo'd R2 var fails the boot loudly instead.
// (Keyed on its own flag rather than NODE_ENV because CI builds in
// production mode without R2 credentials.)
if (!r2Configured && process.env.REQUIRE_R2 === 'true') {
  throw new Error(
    'REQUIRE_R2=true but R2_BUCKET/R2_ENDPOINT are unset — refusing to start ' +
      'with local media storage, which would lose uploads on the next deploy.',
  )
}

// Public address of the R2 bucket (a Cloudflare custom domain, e.g.
// https://media.karaktermedia.com). When set, media and audio links point
// straight at R2, so browsers fetch files from Cloudflare and no Vercel
// function runs per image. Serving them through /api/media/file/* used most
// of the Hobby plan's 4 hours of function CPU. Unset (dev, CI) keeps the
// Payload-served route.
const mediaPublicUrl = process.env.MEDIA_PUBLIC_URL?.replace(/\/+$/, '')

// Object keys are `<prefix>/<filename>`, matching how the adapter stores
// them (doc prefix, falling back to the collection prefix).
const publicFileURL =
  (collectionPrefix: string) =>
  ({ filename, prefix }: { filename: string; prefix?: string }): string =>
    `${mediaPublicUrl}/${prefix || collectionPrefix}/${encodeURIComponent(filename)}`

const publicAccess = (collectionPrefix: string) =>
  mediaPublicUrl
    ? {
        disablePayloadAccessControl: true as const,
        generateFileURL: publicFileURL(collectionPrefix),
      }
    : {}

const storagePlugins: Plugin[] = r2Configured
  ? [
      s3Storage({
        // Browser uploads straight to R2 via presigned URLs. Required on
        // Vercel, whose functions reject request bodies over 4.5 MB (podcast
        // audio, large photos). Needs a CORS rule on the bucket (ADR-0006).
        clientUploads: true,
        collections: {
          media: {
            prefix: 'media',
            ...publicAccess('media'),
          },
          'podcast-audio': {
            prefix: 'podcast-audio',
            ...publicAccess('podcast-audio'),
          },
        },
        bucket: process.env.R2_BUCKET || '',
        config: {
          endpoint: process.env.R2_ENDPOINT,
          region: 'auto',
          credentials: {
            accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
            secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
          },
          forcePathStyle: true,
        },
      }),
    ]
  : []

export const plugins: Plugin[] = [
  ...storagePlugins,
  redirectsPlugin({
    collections: ['pages', 'articles'],
    overrides: {
      // @ts-expect-error - This is a valid override, mapped fields don't resolve to the same type
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'from') {
            return {
              ...field,
              admin: {
                description: 'You will need to rebuild the website when changing this field.',
              },
            }
          }
          return field
        })
      },
      hooks: {
        afterChange: [revalidateRedirects],
      },
    },
  }),
  nestedDocsPlugin({
    collections: ['categories'],
    generateURL: (docs) => docs.reduce((url, doc) => `${url}/${doc.slug}`, ''),
  }),
  seoPlugin({
    generateTitle,
    generateURL,
  }),
  formBuilderPlugin({
    fields: {
      payment: false,
    },
    formOverrides: {
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'confirmationMessage') {
            return {
              ...field,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    FixedToolbarFeature(),
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                  ]
                },
              }),
            }
          }
          return field
        })
      },
    },
  }),
]
