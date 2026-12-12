import type { NextConfig } from 'next'

export const redirects: NextConfig['redirects'] = async () => {
  const internetExplorerRedirect = {
    destination: '/ie-incompatible.html',
    has: [
      {
        type: 'header' as const,
        key: 'user-agent',
        value: '(.*Trident.*)', // all ie browsers
      },
    ],
    permanent: false,
    source: '/:path((?!ie-incompatible.html$).*)', // all pages except the incompatibility page
  }

  // Since files are served straight from R2 (MEDIA_PUBLIC_URL), Payload's
  // /api/<collection>/file/* routes are switched off and returned 500.
  // Old links (cached pages, Google Images, shared previews, podcast apps
  // holding old enclosure URLs) now redirect permanently to the same file
  // in R2. Object keys are <collection prefix>/<filename>.
  const mediaPublicUrl = process.env.MEDIA_PUBLIC_URL?.replace(/\/+$/, '')
  const mediaRedirects = mediaPublicUrl
    ? [
        {
          source: '/api/media/file/:filename*',
          destination: `${mediaPublicUrl}/media/:filename*`,
          permanent: true,
        },
        {
          source: '/api/podcast-audio/file/:filename*',
          destination: `${mediaPublicUrl}/podcast-audio/:filename*`,
          permanent: true,
        },
      ]
    : []

  return [...mediaRedirects, internetExplorerRedirect]
}
