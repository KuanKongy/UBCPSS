import type { BatchItem, ContentTable, RequestRow, WriteOp } from '../../types.js'

/** A processed gallery photo ready to insert (URLs already final). */
export interface PhotoInsert {
  lg_url: string
  md_url: string
  thumb_url: string
  alt: string
  ratio: number
  width: number
}

export interface OpsInput {
  content_type: ContentTable
  kind: BatchItem['kind']
  target_id?: string | null
  fields: Record<string, unknown>
  meta?: { position?: number; album_id?: string | null } & Record<string, unknown>
}

// The site shows these tables in stored order with the newest first, so new
// rows are prepended (sort_order = min - 1) instead of appended. Events are
// not here: the site orders them by their real date.
const PREPEND_TABLES: ReadonlySet<ContentTable> = new Set(['gallery_albums', 'linked_events'])

const insertSort = (table: ContentTable) => (PREPEND_TABLES.has(table) ? ('prepend' as const) : ('append' as const))

/**
 * The write plan for one logical change. Every special case the CMS has:
 * - events_one_current: any write that sets is_current clears the old one
 *   first, inside the same transaction (replaces the set_current_event RPC,
 *   which raises under the service role).
 * - gallery photo reorders are scoped to their album.
 */
export function opsForItem(item: OpsInput): WriteOp[] {
  const { content_type: table, kind, fields } = item
  const target = item.target_id ?? null

  switch (kind) {
    case 'create': {
      const ops: WriteOp[] = []
      if (table === 'events' && fields.is_current === true) ops.push({ op: 'clear_current', table: 'events' })
      ops.push({ op: 'insert', table, row: fields, sort: insertSort(table) })
      return ops
    }
    case 'update': {
      if (!target) throw new Error('update without a target row')
      const ops: WriteOp[] = []
      if (table === 'events' && fields.is_current === true) ops.push({ op: 'clear_current', table: 'events' })
      ops.push({ op: 'update', table, id: target, row: fields })
      return ops
    }
    case 'delete': {
      if (!target) throw new Error('delete without a target row')
      return [{ op: 'delete', table, id: target }]
    }
    case 'set_current': {
      if (table !== 'events') throw new Error('set_current only applies to events')
      if (!target) throw new Error('set_current without a target event')
      return [
        { op: 'clear_current', table: 'events' },
        { op: 'update', table: 'events', id: target, row: { is_current: true } },
      ]
    }
    case 'reorder': {
      if (!target) throw new Error('reorder without a target row')
      const position = item.meta?.position
      if (typeof position !== 'number' || position < 1) throw new Error('reorder needs a position >= 1')
      const scope =
        table === 'gallery_photos' && item.meta?.album_id
          ? { column: 'album_id', value: String(item.meta.album_id) }
          : undefined
      return [{ op: 'reorder', table, id: target, position, scope }]
    }
  }
}

/**
 * Full plan for a request. `photos` carries finalized gallery variants
 * (storage moves happen before the RPC — storage first, DB second).
 */
export function buildWritePlan(req: RequestRow, photos: PhotoInsert[] = []): WriteOp[] {
  if (req.kind === 'batch') {
    const items = (req.payload.items as BatchItem[]) ?? []
    if (items.length === 0) throw new Error('batch request has no items')
    return items.flatMap((item) =>
      opsForItem({
        content_type: item.content_type,
        kind: item.kind,
        target_id: item.target_id,
        fields: item.fields,
        meta: item.meta as OpsInput['meta'],
      }),
    )
  }

  if (req.content_type === 'mixed') throw new Error('mixed content_type outside a batch')

  const meta = (req.payload.meta as OpsInput['meta']) ?? {}
  const fields = (req.payload.fields as Record<string, unknown>) ?? {}

  // Gallery: album create carries its photos; photo appends go to an existing album.
  if (req.content_type === 'gallery_albums' && req.kind === 'create') {
    const ops: WriteOp[] = [{ op: 'insert', table: 'gallery_albums', row: fields, sort: 'prepend', capture: 'album' }]
    for (const p of photos) {
      ops.push({ op: 'insert', table: 'gallery_photos', row: { ...p }, sort: 'append', album_ref: 'album' })
    }
    return ops
  }
  if (req.content_type === 'gallery_photos' && req.kind === 'create') {
    const albumId = req.target_id
    if (!albumId) throw new Error('photo upload without an album target')
    if (photos.length === 0) throw new Error('photo upload with no processed photos')
    return photos.map((p) => ({
      op: 'insert' as const,
      table: 'gallery_photos' as const,
      row: { ...p, album_id: albumId },
      sort: 'append' as const,
    }))
  }

  return opsForItem({
    content_type: req.content_type,
    kind: req.kind as OpsInput['kind'],
    target_id: req.target_id,
    fields,
    meta,
  })
}
