import { db } from './client.js'
import { logger } from '../logger.js'

export type Bucket = 'people' | 'photos'

/** Everything a request stages lives under this prefix in its final bucket. */
export const stagingPrefix = (requestId: string): string => `_ribo/${requestId}`

export function publicUrl(bucket: Bucket, path: string): string {
  return db.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

/** Same options the admin editors use. */
export async function uploadWebp(bucket: Bucket, path: string, data: Buffer): Promise<string> {
  const { error } = await db.storage.from(bucket).upload(path, data, {
    contentType: 'image/webp',
    upsert: true,
    cacheControl: '31536000',
  })
  if (error) throw new Error(`upload ${bucket}/${path}: ${error.message}`)
  return publicUrl(bucket, path)
}

/** Within-bucket move (staging → final). Returns the final public URL. */
export async function moveObject(bucket: Bucket, from: string, to: string): Promise<string> {
  const { error } = await db.storage.from(bucket).move(from, to)
  if (error) {
    // Re-publishing after a half-finished attempt: the file may already be at `to`.
    const already = await db.storage.from(bucket).exists(to)
    if (!already.data) throw new Error(`move ${bucket}/${from} → ${to}: ${error.message}`)
  }
  return publicUrl(bucket, to)
}

export async function removeObjects(bucket: Bucket, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await db.storage.from(bucket).remove(paths)
  if (error) logger.warn({ bucket, paths, error: error.message }, 'storage remove failed')
}

/** All files under a request's staging folder. */
export async function listStaging(bucket: Bucket, requestId: string): Promise<string[]> {
  const prefix = stagingPrefix(requestId)
  const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 100 })
  if (error) {
    logger.warn({ bucket, prefix, error: error.message }, 'staging list failed')
    return []
  }
  return (data ?? []).filter((f) => f.name).map((f) => `${prefix}/${f.name}`)
}
