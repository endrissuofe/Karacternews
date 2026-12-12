import canUseDOM from './canUseDOM'

export const getServerSideURL = () => {
  return (
    process.env.NEXT_PUBLIC_SERVER_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:3000')
  )
}

export const getClientSideURL = () => {
  if (canUseDOM) {
    const protocol = window.location.protocol
    const domain = window.location.hostname
    const port = window.location.port

    return `${protocol}//${domain}${port ? `:${port}` : ''}`
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  }

  return process.env.NEXT_PUBLIC_SERVER_URL || ''
}

/**
 * Make a URL absolute for feeds, Open Graph and JSON-LD. Media URLs are
 * already absolute when MEDIA_PUBLIC_URL serves files straight from R2
 * (https://media.karaktermedia.com/...), and only relative (/api/media/...)
 * in dev and CI. Prefixing an absolute URL with the site URL produced
 * "https://karaktermedia.comhttps://media..." in share previews, JSON-LD
 * and the podcast RSS enclosures.
 */
export const absoluteUrl = (url: string | null | undefined): string => {
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url
  return `${getServerSideURL()}${url.startsWith('/') ? '' : '/'}${url}`
}
