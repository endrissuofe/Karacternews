import type { Metadata } from 'next'

import { cn } from '@/utilities/ui'
import localFont from 'next/font/local'
import { Analytics } from '@vercel/analytics/next'
import React from 'react'

import { AdminBar } from '@/components/AdminBar'
import { BreakingTickerServer } from '@/components/BreakingTicker/Server'
import { Footer } from '@/Footer/Component'
import { Header } from '@/Header/Component'
import { SectionNav } from '@/components/SectionNav'
import { Providers } from '@/providers'
import { InitTheme } from '@/providers/Theme/InitTheme'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { draftMode } from 'next/headers'

import './globals.css'
import { getServerSideURL } from '@/utilities/getURL'

// Self-hosted (CLAUDE.md §11): next/font/google downloaded these at build
// time, and Vercel's build network started failing those requests, which
// blocked every deploy. Latin subsets; see ./fonts/README.md.
const oswald = localFont({
  display: 'swap',
  src: [{ path: './fonts/oswald-latin-500-700.woff2', weight: '500 700', style: 'normal' }],
  variable: '--font-oswald',
})

const sourceSerif = localFont({
  display: 'swap',
  src: [{ path: './fonts/source-serif-4-latin-400-600.woff2', weight: '400 600', style: 'normal' }],
  variable: '--font-source-serif',
})

const plexMono = localFont({
  display: 'swap',
  src: [
    { path: './fonts/ibm-plex-mono-500-latin.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-mono-600-latin.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--font-plex-mono',
})

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { isEnabled } = await draftMode()

  return (
    <html
      className={cn(oswald.variable, sourceSerif.variable, plexMono.variable)}
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <InitTheme />
        <link href="/favicon.ico" rel="icon" sizes="32x32" />
        <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
        <link href="/apple-touch-icon.png" rel="apple-touch-icon" />
      </head>
      <body>
        <Providers>
          <AdminBar
            adminBarProps={{
              preview: isEnabled,
            }}
          />

          <Header />
          <SectionNav />
          <BreakingTickerServer />
          {children}
          <Footer />
        </Providers>
        {/* Vercel Web Analytics: cookieless page views, referrers, countries
            and devices. On Hobby it records page views only (custom click
            events need Pro). Reader routes only; /admin is not tracked. */}
        <Analytics />
      </body>
    </html>
  )
}

export const metadata: Metadata = {
  metadataBase: new URL(getServerSideURL()),
  openGraph: mergeOpenGraph(),
  twitter: {
    card: 'summary_large_image',
  },
  alternates: {
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
}
