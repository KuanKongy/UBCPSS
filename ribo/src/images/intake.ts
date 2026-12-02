import { db } from '../supabase/client.js'
import { stagingPrefix, uploadWebp, type Bucket } from '../supabase/storage.js'
import { slugify } from '../core/validation/helpers.js'
import type { ContentTable } from '../types.js'
import { downloadImage, ImageError } from './download.js'
import { sha256Hex } from './hash.js'
import { avatarWebp, galleryVariants, logoWebp } from './process.js'

export interface AttachmentRef {
  url: string
  size: number
  name: string
}

/** payload.upload — one processed image waiting in staging. */
export interface SingleUpload {
  bucket: Bucket
  staged: string
  kind: 'avatar' | 'logo'
  sha256: string
  /** Fixed at staging so publish retries compute the same final path. */
  ts: number
}

/** payload.photos[i] — one gallery photo (three variants) in staging. */
export interface StagedGalleryPhoto {
  staged: { lg: string; md: string; thumb: string }
  alt: string
  ratio: number
  width: number
  sha256: string
}

async function recordUpload(
  requestId: string,
  sha256: string,
  variant: string,
  bucket: Bucket,
  path: string,
  url: string,
  staged: boolean,
): Promise<void> {
  const { error } = await db
    .from('ribo_uploads')
    .upsert({ request_id: requestId, sha256, variant, bucket, path, url, staged }, { onConflict: 'bucket,path' })
  if (error) throw new Error(`record upload: ${error.message}`)
}

export { recordUpload }

/** Avatar (team/testimonials) or logo (partners): process + stage one image. */
export async function stageSingleImage(
  requestId: string,
  table: ContentTable,
  att: AttachmentRef,
  maxMb: number,
): Promise<SingleUpload> {
  const kind: SingleUpload['kind'] = table === 'partners' ? 'logo' : 'avatar'
  const bucket: Bucket = kind === 'logo' ? 'photos' : 'people'
  const original = await downloadImage(att.url, att.size, maxMb)
  const processed = kind === 'logo' ? await logoWebp(original) : await avatarWebp(original)
  const sha256 = sha256Hex(original)
  const path = `${stagingPrefix(requestId)}/${kind}.webp`
  const url = await uploadWebp(bucket, path, processed)
  await recordUpload(requestId, sha256, kind, bucket, path, url, true)
  return { bucket, staged: path, kind, sha256, ts: Date.now() }
}

/**
 * Gallery intake: each attachment becomes lg/md/thumb WebP variants in
 * staging. Bad images are reported per-photo, the good ones still stage.
 */
export async function stageGalleryPhotos(
  requestId: string,
  atts: AttachmentRef[],
  maxMb: number,
  startIndex = 0,
): Promise<{ photos: StagedGalleryPhoto[]; problems: string[] }> {
  const photos: StagedGalleryPhoto[] = []
  const problems: string[] = []
  const prefix = stagingPrefix(requestId)

  for (let n = 0; n < atts.length; n++) {
    const att = atts[n]
    const i = startIndex + n
    try {
      const original = await downloadImage(att.url, att.size, maxMb)
      const sha256 = sha256Hex(original)
      if (photos.some((p) => p.sha256 === sha256)) {
        problems.push(`photo ${n + 1} (${att.name}) is a duplicate of another in this request — skipped`)
        continue
      }
      const v = await galleryVariants(original)
      const staged = {
        lg: `${prefix}/${i}-lg.webp`,
        md: `${prefix}/${i}-md.webp`,
        thumb: `${prefix}/${i}-thumb.webp`,
      }
      const [lgUrl, mdUrl, thumbUrl] = [
        await uploadWebp('photos', staged.lg, v.lg),
        await uploadWebp('photos', staged.md, v.md),
        await uploadWebp('photos', staged.thumb, v.thumb),
      ]
      await recordUpload(requestId, sha256, 'lg', 'photos', staged.lg, lgUrl, true)
      await recordUpload(requestId, sha256, 'md', 'photos', staged.md, mdUrl, true)
      await recordUpload(requestId, sha256, 'thumb', 'photos', staged.thumb, thumbUrl, true)
      photos.push({ staged, alt: '', ratio: v.ratio, width: v.width, sha256 })
    } catch (err) {
      const why = err instanceof ImageError ? err.message : 'processing failed'
      problems.push(`photo ${n + 1} (${att.name}): ${why}`)
    }
  }
  return { photos, problems }
}

/** The final gallery filename convention the site already uses. */
export function finalGalleryPath(slug: string, ts: number, index: number, variant: 'lg' | 'md' | 'thumb'): string {
  return `${slug}/${ts}-${index}-${variant}.webp`
}

/** The final people/logo filename convention the site already uses. */
export function finalSinglePath(kind: 'avatar' | 'logo', name: string, ts: number): string {
  const base = `${slugify(name) || 'upload'}-${ts}.webp`
  return kind === 'logo' ? `logos/${base}` : base
}
