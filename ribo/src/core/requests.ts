import { db, must } from '../supabase/client.js'
import type { ContentType, RequestKind, RequestRow, RevisionRow, Status } from '../types.js'
import { assertTransition } from './transitions.js'
import { OPEN_STATUSES } from './transitions.js'

export class StatusConflictError extends Error {
  constructor(public requestId: string) {
    super('the request changed under you — someone else acted on it first')
    this.name = 'StatusConflictError'
  }
}

export interface CreateDraftArgs {
  kind: RequestKind
  contentType: ContentType
  targetId?: string | null
  payload: Record<string, unknown>
  requesterId: string
  requesterTag: string
  guildId: string
  /** Skip 'draft': reorder/toggle/delete-style requests born submittable. */
  status?: Extract<Status, 'draft' | 'pending'>
}

export async function createRequest(args: CreateDraftArgs): Promise<RequestRow> {
  const res = await db
    .from('ribo_requests')
    .insert({
      kind: args.kind,
      content_type: args.contentType,
      target_id: args.targetId ?? null,
      payload: args.payload,
      status: args.status ?? 'draft',
      requester_discord_id: args.requesterId,
      requester_tag: args.requesterTag,
      guild_id: args.guildId,
    })
    .select()
    .single()
  return must(res, 'create request') as RequestRow
}

export async function getRequest(id: string): Promise<RequestRow | null> {
  const { data, error } = await db.from('ribo_requests').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`load request: ${error.message}`)
  return (data as RequestRow) ?? null
}

export async function getRequestBySeq(seq: number): Promise<RequestRow | null> {
  const { data, error } = await db.from('ribo_requests').select('*').eq('seq', seq).maybeSingle()
  if (error) throw new Error(`load request: ${error.message}`)
  return (data as RequestRow) ?? null
}

export async function updatePayload(id: string, payload: Record<string, unknown>): Promise<RequestRow> {
  const res = await db.from('ribo_requests').update({ payload }).eq('id', id).select().single()
  return must(res, 'update payload') as RequestRow
}

/**
 * Compare-and-set status change: only applies if the row still has `from`,
 * so two admins acting at once cannot double-apply. Throws StatusConflictError
 * when someone else got there first.
 */
export async function setStatus(
  id: string,
  from: Status,
  to: Status,
  patch: Partial<RequestRow> = {},
): Promise<RequestRow> {
  assertTransition(from, to)
  const { data, error } = await db
    .from('ribo_requests')
    .update({ ...patch, status: to })
    .eq('id', id)
    .eq('status', from)
    .select()
    .maybeSingle()
  if (error) throw new Error(`set status: ${error.message}`)
  if (!data) throw new StatusConflictError(id)
  return data as RequestRow
}

export async function setReviewMessage(id: string, channelId: string, messageId: string): Promise<void> {
  const { error } = await db
    .from('ribo_requests')
    .update({ review_channel_id: channelId, review_message_id: messageId })
    .eq('id', id)
  if (error) throw new Error(`store review message: ${error.message}`)
}

/** Archive the current payload before a resubmission replaces it. */
export async function snapshotRevision(req: RequestRow, note: string | null): Promise<void> {
  const { error } = await db.from('ribo_request_revisions').insert({
    request_id: req.id,
    revision: req.revision,
    payload: req.payload,
    change_note: note,
  })
  if (error) throw new Error(`snapshot revision: ${error.message}`)
}

export async function listRevisions(requestId: string): Promise<RevisionRow[]> {
  const { data, error } = await db
    .from('ribo_request_revisions')
    .select('*')
    .eq('request_id', requestId)
    .order('revision', { ascending: true })
  if (error) throw new Error(`list revisions: ${error.message}`)
  return (data as RevisionRow[]) ?? []
}

export interface ListFilter {
  requesterId?: string
  status?: Status | null
  /** Several at once (e.g. "needs admin attention"); ignored when status is set. */
  statuses?: readonly Status[]
  contentType?: ContentType | null
  seq?: number
  offset?: number
  limit?: number
  /** Oldest first (review queues); default newest first. */
  oldestFirst?: boolean
}

export async function listRequests(filter: ListFilter): Promise<{ rows: RequestRow[]; total: number }> {
  const limit = filter.limit ?? 10
  const offset = filter.offset ?? 0
  let q = db.from('ribo_requests').select('*', { count: 'exact' })
  if (filter.requesterId) q = q.eq('requester_discord_id', filter.requesterId)
  if (filter.status) q = q.eq('status', filter.status)
  else if (filter.statuses?.length) q = q.in('status', [...filter.statuses])
  if (filter.contentType) q = q.eq('content_type', filter.contentType)
  if (filter.seq !== undefined) q = q.eq('seq', filter.seq)
  const { data, error, count } = await q
    .order('created_at', { ascending: filter.oldestFirst ?? false })
    .range(offset, offset + limit - 1)
  if (error) throw new Error(`list requests: ${error.message}`)
  return { rows: (data as RequestRow[]) ?? [], total: count ?? 0 }
}

/** The user's current batch cart, if one is still in draft. */
export async function getOpenBatchFor(userId: string): Promise<RequestRow | null> {
  const { data, error } = await db
    .from('ribo_requests')
    .select('*')
    .eq('requester_discord_id', userId)
    .eq('kind', 'batch')
    .eq('status', 'draft')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`find open batch: ${error.message}`)
  return (data as RequestRow) ?? null
}

/** Open (non-terminal, non-draft) requests a user currently has. */
export async function countOpenFor(userId: string): Promise<number> {
  const { count, error } = await db
    .from('ribo_requests')
    .select('id', { count: 'exact', head: true })
    .eq('requester_discord_id', userId)
    .in('status', [...OPEN_STATUSES])
  if (error) throw new Error(`count open: ${error.message}`)
  return count ?? 0
}
