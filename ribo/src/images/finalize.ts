import { db } from '../supabase/client.js'
import { logger } from '../logger.js'
import { registerStagingCleanup, registerUploadFinalizer, type FinalizeResult } from '../core/publish/service.js'
import type { PhotoInsert } from '../core/publish/ops.js'
import type { RequestRow } from '../types.js'
import { listStaging, moveObject, removeObjects, type Bucket } from '../supabase/storage.js'
import { finalGalleryPath, finalSinglePath, recordUpload, type SingleUpload, type StagedGalleryPhoto } from './intake.js'

/**
 * Publish-time half of the image pipeline: move staged files to their final,
 * site-convention paths and hand the resulting URLs to the write plan.
 * Deterministic paths (ts fixed at staging) make retries land on the same
 * final names, and moveObject tolerates an already-moved file.
 */
async function finalize(req: RequestRow): Promise<FinalizeResult> {
  const payload = req.payload
  const fields = (payload.fields as Record<string, unknown>) ?? {}
  const current = (payload.current as Record<string, unknown>) ?? {}

  const upload = payload.upload as SingleUpload | undefined
  if (upload) {
    const name = String(fields.name ?? current.name ?? 'upload')
    const finalPath = finalSinglePath(upload.kind, name, upload.ts)
    const url = await moveObject(upload.bucket, upload.staged, finalPath)
    await recordUpload(req.id, upload.sha256, upload.kind, upload.bucket, finalPath, url, false)
    const field = upload.kind === 'logo' ? 'logo_url' : 'photo_url'
    return { photos: [], fieldPatches: { [field]: url } }
  }

  const staged = (payload.photos as StagedGalleryPhoto[] | undefined) ?? []
  if (staged.length > 0) {
    let slug: string
    if (req.content_type === 'gallery_albums') {
      slug = String(fields.slug ?? '')
    } else {
      const { data, error } = await db.from('gallery_albums').select('slug').eq('id', req.target_id!).single()
      if (error) throw new Error(`album lookup: ${error.message}`)
      slug = data.slug as string
    }
    if (!slug) throw new Error('no album slug to publish photos under')

    const ts = Number(payload.photos_ts ?? Date.now())
    const photos: PhotoInsert[] = []
    for (let i = 0; i < staged.length; i++) {
      const p = staged[i]
      const lg = await moveObject('photos', p.staged.lg, finalGalleryPath(slug, ts, i, 'lg'))
      const md = await moveObject('photos', p.staged.md, finalGalleryPath(slug, ts, i, 'md'))
      const thumb = await moveObject('photos', p.staged.thumb, finalGalleryPath(slug, ts, i, 'thumb'))
      await recordUpload(req.id, p.sha256, 'lg', 'photos', finalGalleryPath(slug, ts, i, 'lg'), lg, false)
      photos.push({ lg_url: lg, md_url: md, thumb_url: thumb, alt: p.alt, ratio: p.ratio, width: p.width })
    }
    return { photos, fieldPatches: {} }
  }

  return { photos: [], fieldPatches: {} }
}

/** Reject/cancel: drop everything the request staged, in both buckets. */
async function cleanup(req: RequestRow): Promise<void> {
  for (const bucket of ['people', 'photos'] as Bucket[]) {
    const paths = await listStaging(bucket, req.id)
    await removeObjects(bucket, paths)
  }
  const { error } = await db.from('ribo_uploads').delete().eq('request_id', req.id).eq('staged', true)
  if (error) logger.warn({ request: req.id, error: error.message }, 'staged upload rows not deleted')
}

export function initImagePipeline(): void {
  registerUploadFinalizer(finalize)
  registerStagingCleanup(cleanup)
}
