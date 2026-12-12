#!/usr/bin/env node
// One-off data fix (Dec 2026): convert WebP/AVIF media originals to JPEG.
//
// Images are served as uploaded since PR #22/#23 (no Vercel optimizer), so
// originals in formats older browsers cannot show (AVIF: iOS <=15, Edge
// before 2024, older Samsung/Chrome/Firefox; WebP: iOS <=13) appear blank
// on those devices. New uploads are converted by the media collection's
// convertImageToJpeg hook; this script fixes the files uploaded before it.
//
// For each media row whose mime type is image/webp or image/avif:
//   1. read media/<filename> from R2
//   2. convert to JPEG with sharp (EXIF rotation applied, transparency on white)
//   3. write media/<new name>.jpg to R2 (the old object is KEPT, so old
//      links and redirects to it keep working)
//   4. point the row at the JPEG: filename, mime_type, filesize, url
// Generated sizes (WebP) are left alone: every browser from iOS 14 on shows
// them.
//
// Second task, --og: regenerate the 1200x630 share-image size ("og") as
// JPEG for rows whose og size is still WebP (made before the og size was
// switched to JPEG in #24). WhatsApp link previews handle WebP unreliably.
// Built from the row's current original (JPEG/PNG after the conversion
// above), centre-cropped like Payload's `crop: 'center'` (enlarging small
// originals, as Payload did). Only the sizes_og_* columns change; the old
// WebP og files are kept.
//
// Dry run by default. Writes a JSON log of every change for rollback.
//
// Usage (from the repo root):
//   DATABASE_URL=<direct, non-pooled URL> R2_ACCESS_KEY_ID=.. R2_SECRET_ACCESS_KEY=.. \
//   R2_ENDPOINT=.. R2_BUCKET=.. MEDIA_PUBLIC_URL=https://media.karaktermedia.com \
//   node scripts/convert-legacy-media.mjs [--og] [--apply] [--limit N] [--log path.json]
//
// Rollback: for each entry in the log, set the columns back to the `from`
// values (filename/mime_type/filesize/url, or sizes_og_* with --og). No
// object is ever deleted.

import { createRequire } from 'module'
import { writeFileSync } from 'fs'

const require = createRequire(import.meta.url)
const pg = createRequire(require.resolve('@payloadcms/db-postgres'))('pg')
const { S3Client, GetObjectCommand, PutObjectCommand } = createRequire(
  require.resolve('@payloadcms/storage-s3'),
)('@aws-sdk/client-s3')
const sharp = require('sharp')

const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const OG = args.includes('--og')
const limitArg = args.indexOf('--limit')
const LIMIT = limitArg >= 0 ? Number(args[limitArg + 1]) : Infinity
const logArg = args.indexOf('--log')
const LOG = logArg >= 0 ? args[logArg + 1] : `convert-legacy-media-${Date.now()}.json`

const need = ['DATABASE_URL', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT', 'R2_BUCKET', 'MEDIA_PUBLIC_URL']
const missing = need.filter((k) => !process.env[k])
if (missing.length) {
  console.error(`Missing env: ${missing.join(', ')}`)
  process.exit(2)
}
if (/-pooler\./.test(process.env.DATABASE_URL)) {
  console.error('Use the DIRECT (non-pooled) connection string.')
  process.exit(2)
}

const BUCKET = process.env.R2_BUCKET
const PUBLIC = process.env.MEDIA_PUBLIC_URL.replace(/\/+$/, '')
const PREFIX = 'media'

const s3 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
})
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })

const sizeCols = ['thumbnail', 'square', 'small', 'medium', 'large', 'xlarge', 'og']

const OG_W = 1200
const OG_H = 630

async function main() {
  await db.connect()
  if (OG) return regenerateOg()

  // Every filename in use (originals and sizes), lower-cased, so a new name
  // never collides with another row's file.
  const all = await db.query(
    `select filename, ${sizeCols.map((s) => `sizes_${s}_filename`).join(', ')} from media`,
  )
  const used = new Set()
  for (const row of all.rows) for (const v of Object.values(row)) if (v) used.add(String(v).toLowerCase())

  const { rows } = await db.query(
    `select id, filename, mime_type, filesize, url, prefix from media
      where mime_type in ('image/webp', 'image/avif') order by id`,
  )
  const todo = rows.slice(0, LIMIT)
  console.log(`${rows.length} WebP/AVIF originals; processing ${todo.length}${APPLY ? '' : ' (DRY RUN)'}`)

  const log = []
  let failed = 0
  for (const row of todo) {
    if ((row.prefix || PREFIX) !== PREFIX) {
      console.warn(`skip #${row.id} ${row.filename}: prefix ${row.prefix}`)
      continue
    }
    const base = row.filename.replace(/\.(webp|avif)$/i, '')
    let name = `${base}.jpg`
    for (let i = 1; used.has(name.toLowerCase()); i++) name = `${base}-${i}.jpg`
    used.add(name.toLowerCase())

    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `${PREFIX}/${row.filename}` }))
      const input = Buffer.from(await obj.Body.transformToByteArray())
      const jpeg = await sharp(input)
        .rotate()
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer()
      const url = `${PUBLIC}/${PREFIX}/${encodeURIComponent(name)}`
      const entry = {
        id: row.id,
        from: { filename: row.filename, mime_type: row.mime_type, filesize: Number(row.filesize), url: row.url },
        to: { filename: name, mime_type: 'image/jpeg', filesize: jpeg.length, url },
      }
      console.log(`#${row.id} ${row.filename} (${input.length} B) -> ${name} (${jpeg.length} B)`)

      if (APPLY) {
        await s3.send(
          new PutObjectCommand({
            Bucket: BUCKET,
            Key: `${PREFIX}/${name}`,
            Body: jpeg,
            ContentType: 'image/jpeg',
          }),
        )
        await db.query(
          `update media set filename = $1, mime_type = $2, filesize = $3, url = $4, updated_at = now() where id = $5`,
          [name, 'image/jpeg', jpeg.length, url, row.id],
        )
      }
      log.push(entry)
    } catch (err) {
      failed++
      console.error(`FAILED #${row.id} ${row.filename}: ${err.message}`)
    }
  }

  writeFileSync(LOG, JSON.stringify({ applied: APPLY, at: new Date().toISOString(), entries: log }, null, 2))
  console.log(`${APPLY ? 'Converted' : 'Would convert'} ${log.length}, failed ${failed}. Log: ${LOG}`)
  await db.end()
  if (failed) process.exitCode = 1
}

// Every filename in use (originals and sizes), lower-cased.
async function usedNames() {
  const all = await db.query(
    `select filename, ${sizeCols.map((c) => `sizes_${c}_filename`).join(', ')} from media`,
  )
  const used = new Set()
  for (const row of all.rows) for (const v of Object.values(row)) if (v) used.add(String(v).toLowerCase())
  return used
}

async function regenerateOg() {
  const used = await usedNames()
  const { rows } = await db.query(
    `select id, filename, prefix, sizes_og_filename, sizes_og_mime_type, sizes_og_filesize,
            sizes_og_url, sizes_og_width, sizes_og_height
       from media where sizes_og_mime_type = 'image/webp' order by id`,
  )
  const todo = rows.slice(0, LIMIT)
  console.log(`${rows.length} WebP og sizes; processing ${todo.length}${APPLY ? '' : ' (DRY RUN)'}`)

  const log = []
  let failed = 0
  for (const row of todo) {
    if ((row.prefix || PREFIX) !== PREFIX) {
      console.warn(`skip #${row.id} ${row.filename}: prefix ${row.prefix}`)
      continue
    }
    const base = row.filename.replace(/\.[a-z0-9]+$/i, '')
    let name = `${base}-${OG_W}x${OG_H}.jpg`
    for (let i = 1; used.has(name.toLowerCase()); i++) name = `${base}-${OG_W}x${OG_H}-${i}.jpg`
    used.add(name.toLowerCase())

    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `${PREFIX}/${row.filename}` }))
      const input = Buffer.from(await obj.Body.transformToByteArray())
      const jpeg = await sharp(input)
        .rotate()
        .resize(OG_W, OG_H, { fit: 'cover', position: 'centre' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer()
      const url = `${PUBLIC}/${PREFIX}/${encodeURIComponent(name)}`
      const entry = {
        id: row.id,
        from: {
          sizes_og_filename: row.sizes_og_filename,
          sizes_og_mime_type: row.sizes_og_mime_type,
          sizes_og_filesize: Number(row.sizes_og_filesize),
          sizes_og_url: row.sizes_og_url,
          sizes_og_width: Number(row.sizes_og_width),
          sizes_og_height: Number(row.sizes_og_height),
        },
        to: {
          sizes_og_filename: name,
          sizes_og_mime_type: 'image/jpeg',
          sizes_og_filesize: jpeg.length,
          sizes_og_url: url,
          sizes_og_width: OG_W,
          sizes_og_height: OG_H,
        },
      }
      console.log(`#${row.id} ${row.sizes_og_filename} -> ${name} (${jpeg.length} B, from ${row.filename})`)

      if (APPLY) {
        await s3.send(
          new PutObjectCommand({ Bucket: BUCKET, Key: `${PREFIX}/${name}`, Body: jpeg, ContentType: 'image/jpeg' }),
        )
        await db.query(
          `update media set sizes_og_filename = $1, sizes_og_mime_type = $2, sizes_og_filesize = $3,
                  sizes_og_url = $4, sizes_og_width = $5, sizes_og_height = $6, updated_at = now()
            where id = $7`,
          [name, 'image/jpeg', jpeg.length, url, OG_W, OG_H, row.id],
        )
      }
      log.push(entry)
    } catch (err) {
      failed++
      console.error(`FAILED #${row.id} ${row.filename}: ${err.message}`)
    }
  }

  writeFileSync(LOG, JSON.stringify({ task: 'og', applied: APPLY, at: new Date().toISOString(), entries: log }, null, 2))
  console.log(`${APPLY ? 'Regenerated' : 'Would regenerate'} ${log.length}, failed ${failed}. Log: ${LOG}`)
  await db.end()
  if (failed) process.exitCode = 1
}

main().catch(async (err) => {
  console.error(err)
  await db.end().catch(() => {})
  process.exit(1)
})
