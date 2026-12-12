import type { CollectionBeforeOperationHook } from 'payload'

import { readFile } from 'fs/promises'
import sharp from 'sharp'

// Formats some readers' browsers cannot display. AVIF fails on iOS 15 and
// older, Edge before 2024 and older Samsung Internet/Chrome/Firefox; WebP
// fails on iOS 13 and older. HEIC is what iPhones save photos as and almost
// no browser shows it. Since images are served as uploaded (no Vercel
// optimizer), every original must be in a format every browser can show.
const CONVERT = new Set(['image/webp', 'image/avif', 'image/heic', 'image/heif'])

const JPEG_QUALITY = 85

/**
 * Converts an incoming WebP/AVIF/HEIC upload to JPEG before Payload
 * processes it, so the stored original and every generated size come from
 * the JPEG.
 *
 * With clientUploads the browser has already put the original in R2 and
 * the server only holds a copy marked `clientUploadContext`, which the
 * storage plugin skips. Dropping that mark makes the plugin upload the
 * converted JPEG itself. The browser's original stays in R2 unused.
 */
export const convertImageToJpeg: CollectionBeforeOperationHook = async ({ operation, req }) => {
  if (operation !== 'create' && operation !== 'update') return

  const file = req.file as
    | (NonNullable<typeof req.file> & { clientUploadContext?: unknown })
    | undefined
  if (!file || !CONVERT.has(file.mimetype)) return

  try {
    const input =
      file.data && file.data.length > 0
        ? file.data
        : file.tempFilePath
          ? await readFile(file.tempFilePath)
          : null
    if (!input) return

    const jpeg = await sharp(input)
      .rotate() // apply EXIF orientation before it is dropped
      .flatten({ background: '#ffffff' }) // JPEG has no transparency
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer()

    const base = file.name.replace(/\.(webp|avif|heic|heif)$/i, '')

    file.data = jpeg
    file.size = jpeg.length
    file.mimetype = 'image/jpeg'
    file.name = `${base}.jpg`
    delete file.tempFilePath
    delete file.clientUploadContext
  } catch (err) {
    // e.g. HEIC, which the bundled sharp cannot decode. Keep the original
    // rather than failing the editor's upload.
    req.payload.logger.warn(
      `convertImageToJpeg: kept ${file.name} as ${file.mimetype}: ${String(err)}`,
    )
  }
}
