import type { CollectionConfig } from 'payload'

import {
  FixedToolbarFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '../access/anyone'
import { authenticated } from '../access/authenticated'
import { convertImageToJpeg } from '../hooks/convertImageToJpeg'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export const Media: CollectionConfig = {
  slug: 'media',
  folders: true,
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  hooks: {
    beforeOperation: [convertImageToJpeg],
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
    {
      name: 'caption',
      type: 'richText',
      editor: lexicalEditor({
        features: ({ rootFeatures }) => {
          return [...rootFeatures, FixedToolbarFeature(), InlineToolbarFeature()]
        },
      }),
    },
  ],
  upload: {
    // Upload to the public/media directory in Next.js making them publicly accessible even outside of Payload
    staticDir: path.resolve(dirname, '../../public/media'),
    // A function rather than 'thumbnail', so the admin uses the size's own
    // URL (R2 when MEDIA_PUBLIC_URL is set) instead of /api/media/file/*.
    adminThumbnail: ({ doc }) => {
      const sizes = doc.sizes as { thumbnail?: { url?: string | null } } | undefined
      return sizes?.thumbnail?.url || (doc.url as string | undefined) || null
    },
    focalPoint: true,
    imageSizes: [
      {
        name: 'thumbnail',
        width: 300,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'square',
        width: 500,
        height: 500,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'small',
        width: 600,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'medium',
        width: 900,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'large',
        width: 1400,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'xlarge',
        width: 1920,
        formatOptions: { format: 'webp' },
      },
      {
        name: 'og',
        width: 1200,
        height: 630,
        crop: 'center',
        // JPEG, not WebP: WhatsApp link previews handle WebP unreliably.
        formatOptions: { format: 'jpeg', options: { quality: 85 } },
      },
    ],
  },
}
