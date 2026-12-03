/** Shared domain types. The database shapes live in supabase/migrations/0004_ribo.sql. */

export const CONTENT_TYPES = [
  'events',
  'team_members',
  'testimonials',
  'gallery_albums',
  'gallery_photos',
  'faq_items',
  'partners',
  'linked_events',
  'stats',
  'site_links',
] as const
export type ContentTable = (typeof CONTENT_TYPES)[number]
export type ContentType = ContentTable | 'mixed'

export const REQUEST_KINDS = ['create', 'update', 'delete', 'set_current', 'reorder', 'batch'] as const
export type RequestKind = (typeof REQUEST_KINDS)[number]

export const STATUSES = [
  'draft',
  'pending',
  'under_review',
  'changes_requested',
  'approved',
  'published',
  'failed',
  'rejected',
  'cancelled',
] as const
export type Status = (typeof STATUSES)[number]

export const TIERS = ['member', 'submitter', 'reviewer', 'admin', 'superadmin'] as const
export type Tier = (typeof TIERS)[number]

/** One change inside a batch request's payload.items[] */
export interface BatchItem {
  content_type: ContentTable
  kind: Exclude<RequestKind, 'batch'>
  target_id?: string | null
  fields: Record<string, unknown>
  /** Snapshot of the existing row at submission (updates/deletes), for diffs. */
  current?: Record<string, unknown>
  meta?: { label?: string; position?: number }
}

export interface RequestRow {
  id: string
  seq: number
  kind: RequestKind
  content_type: ContentType
  target_id: string | null
  payload: Record<string, unknown>
  status: Status
  revision: number
  requester_discord_id: string
  requester_tag: string
  guild_id: string
  review_channel_id: string | null
  review_message_id: string | null
  reviewer_discord_id: string | null
  review_note: string | null
  published_row_id: string | null
  publish_error: string | null
  created_at: string
  updated_at: string
}

export interface RevisionRow {
  id: string
  request_id: string
  revision: number
  payload: Record<string, unknown>
  change_note: string | null
  created_at: string
}

export interface UploadRow {
  id: string
  request_id: string | null
  sha256: string
  variant: string
  bucket: 'people' | 'photos'
  path: string
  url: string
  staged: boolean
  created_at: string
}

/** Ordered operations executed atomically by the ribo_publish_request RPC. */
export type WriteOp =
  | { op: 'insert'; table: ContentTable; row: Record<string, unknown>; sort?: 'append' | 'prepend'; capture?: string; album_ref?: string }
  | { op: 'update'; table: ContentTable; id: string; row: Record<string, unknown> }
  | { op: 'delete'; table: ContentTable; id: string }
  | { op: 'clear_current'; table: 'events' }
  | { op: 'reorder'; table: ContentTable; id: string; position: number; scope?: { column: string; value: string } }
