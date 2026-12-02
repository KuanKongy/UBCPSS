import { db } from '../../supabase/client.js'
import { logger } from '../../logger.js'
import type { RequestRow } from '../../types.js'
import { audit } from '../audit.js'
import { getRequest } from '../requests.js'
import { buildWritePlan, type PhotoInsert } from './ops.js'

export interface FinalizeResult {
  photos: PhotoInsert[]
  /** Columns only known after storage finalize (photo_url/logo_url). */
  fieldPatches: Record<string, unknown>
}
export type UploadFinalizer = (req: RequestRow) => Promise<FinalizeResult>

let uploadFinalizer: UploadFinalizer | null = null
/** images/finalize.ts registers the staging->final storage move at boot. */
export function registerUploadFinalizer(f: UploadFinalizer): void {
  uploadFinalizer = f
}

let stagingCleanup: ((req: RequestRow) => Promise<void>) | null = null
/** images/finalize.ts registers staged-file deletion for rejected/cancelled requests. */
export function registerStagingCleanup(f: (req: RequestRow) => Promise<void>): void {
  stagingCleanup = f
}

export async function runStagingCleanup(req: RequestRow): Promise<void> {
  if (!stagingCleanup) return
  try {
    await stagingCleanup(req)
  } catch (err) {
    logger.warn({ err, request: req.id }, 'staging cleanup failed (sweeper will catch it)')
  }
}

function needsFinalize(req: RequestRow): boolean {
  if (req.payload.upload) return true
  return Array.isArray(req.payload.photos) && (req.payload.photos as unknown[]).length > 0
}

export interface PublishResult {
  ok: boolean
  publishedId: string | null
  error: string | null
  /** The request as it stands after the attempt (published or failed). */
  request: RequestRow
}

/**
 * Publish an approved (or failed, on retry) request.
 * Storage first, DB second: photo variants are moved to their final paths
 * before the RPC, so a failure can only orphan files (tracked in
 * ribo_uploads and swept), never leave rows pointing at missing files.
 * The RPC itself is idempotent: a repeat call returns the recorded row id.
 */
export async function publishRequest(req: RequestRow, actor: string): Promise<PublishResult> {
  try {
    let photos: PhotoInsert[] = []
    if (needsFinalize(req)) {
      if (!uploadFinalizer) throw new Error('image pipeline not initialized')
      const finalized = await uploadFinalizer(req)
      photos = finalized.photos
      if (Object.keys(finalized.fieldPatches).length > 0) {
        req = {
          ...req,
          payload: {
            ...req.payload,
            fields: { ...((req.payload.fields as Record<string, unknown>) ?? {}), ...finalized.fieldPatches },
          },
        }
      }
    }
    const writes = buildWritePlan(req, photos)
    const { data, error } = await db.rpc('ribo_publish_request', {
      req_id: req.id,
      writes,
      actor,
    })
    if (error) throw new Error(error.message)
    const updated = (await getRequest(req.id)) ?? req
    logger.info({ request: req.id, publishedId: data }, 'published')
    return { ok: true, publishedId: (data as string | null) ?? null, error: null, request: updated }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logger.error({ request: req.id, err }, 'publish failed')
    // approved -> failed (or stays failed); never from any other status.
    const { error: updErr } = await db
      .from('ribo_requests')
      .update({ status: 'failed', publish_error: message })
      .eq('id', req.id)
      .in('status', ['approved', 'failed'])
    if (updErr) logger.error({ request: req.id, error: updErr.message }, 'could not mark request failed')
    await audit('publish.fail', { actor, requestId: req.id, details: { error: message } })
    const updated = (await getRequest(req.id)) ?? req
    return { ok: false, publishedId: null, error: message, request: updated }
  }
}
