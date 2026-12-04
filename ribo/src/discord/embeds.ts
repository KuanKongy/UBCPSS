import { EmbedBuilder } from 'discord.js'
import type { BatchItem, ContentType, RequestRow, Status } from '../types.js'

/** Status palette, mirroring the approved mockups. */
export const STATUS_COLORS: Record<Status, number> = {
  draft: 0x4e5058,
  pending: 0xf0b232,
  under_review: 0xf0b232,
  changes_requested: 0xf0b232,
  approved: 0x2dd4bf,
  published: 0x23a559,
  failed: 0xda373c,
  rejected: 0xda373c,
  cancelled: 0x5865f2,
}

export const STATUS_LABELS: Record<Status, string> = {
  draft: 'Draft',
  pending: '● Pending review',
  under_review: '◉ Under review',
  changes_requested: '✎ Changes requested',
  approved: '✓ Approved',
  published: '✓ Published',
  failed: '✕ Publish failed',
  rejected: '✕ Rejected',
  cancelled: '◌ Cancelled',
}

export const TYPE_LABELS: Record<ContentType, string> = {
  events: 'event',
  team_members: 'member',
  testimonials: 'testimonial',
  gallery_albums: 'gallery album',
  gallery_photos: 'gallery photo',
  faq_items: 'FAQ entry',
  partners: 'partner',
  linked_events: 'linked event',
  stats: 'stat',
  site_links: 'site link',
  mixed: 'batch',
}

const KIND_VERBS: Record<RequestRow['kind'], string> = {
  create: 'New',
  update: 'Edit',
  delete: 'Delete',
  set_current: 'Set current',
  reorder: 'Reorder',
  batch: 'Batch change',
}

export function displayId(req: Pick<RequestRow, 'seq'>): string {
  return `#R-${String(req.seq).padStart(4, '0')}`
}

export function requestTitle(req: RequestRow): string {
  if (req.kind === 'batch') return `${displayId(req)} · Batch change (${batchItems(req).length} items)`
  return `${displayId(req)} · ${KIND_VERBS[req.kind]} ${TYPE_LABELS[req.content_type]}`
}

const trunc = (s: string, n = 180) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (Array.isArray(value)) return value.map(String).join(', ') || '—'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  return String(value)
}

const prettyKey = (k: string) => k.replace(/_/g, ' ')

export function payloadFields(payload: Record<string, unknown>): Record<string, unknown> {
  return (payload.fields as Record<string, unknown>) ?? {}
}

export function payloadCurrent(payload: Record<string, unknown>): Record<string, unknown> {
  return (payload.current as Record<string, unknown>) ?? {}
}

export function payloadMeta(payload: Record<string, unknown>): Record<string, unknown> {
  return (payload.meta as Record<string, unknown>) ?? {}
}

export function batchItems(req: RequestRow): BatchItem[] {
  return (req.payload.items as BatchItem[]) ?? []
}

/** "key: old → new" when editing, "key: value" otherwise. Skips untouched columns. */
export function diffLines(
  fields: Record<string, unknown>,
  current: Record<string, unknown>,
  isUpdate: boolean,
): string[] {
  const lines: string[] = []
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'sort_order') continue
    const now = show(value)
    if (isUpdate && key in current) {
      const before = show(current[key])
      if (before === now) continue
      lines.push(`**${prettyKey(key)}**: ~~${trunc(before, 80)}~~ → **${trunc(now, 80)}**`)
    } else {
      lines.push(`**${prettyKey(key)}**: ${trunc(now)}`)
    }
  }
  return lines
}

function singleBody(req: RequestRow): string[] {
  const fields = payloadFields(req.payload)
  const current = payloadCurrent(req.payload)
  const meta = payloadMeta(req.payload)
  const label = typeof meta.label === 'string' && meta.label ? meta.label : null
  const lines: string[] = []
  if (label) lines.push(`**target**: ${trunc(label, 120)}`)
  switch (req.kind) {
    case 'delete':
      lines.push('removes this entry (and its uploaded files) from the site')
      break
    case 'set_current':
      lines.push('marks this event as the current one (clears the previous banner)')
      break
    case 'reorder':
      lines.push(`moves to position **${show(meta.position)}**`)
      break
    default:
      lines.push(...diffLines(fields, current, req.kind === 'update'))
      if (meta.set_current_on_create === true && !('is_current' in fields)) {
        lines.push('**current event**: becomes the banner event when published')
      }
  }
  if (req.payload.upload) lines.push('**photo**: 📎 new image attached (processed & waiting)')
  const photos = req.payload.photos
  if (Array.isArray(photos) && photos.length > 0) {
    lines.push(`**photos**: 📎 ${photos.length} attached`)
    ;(photos as { alt?: string }[]).slice(0, 10).forEach((p, idx) => {
      lines.push(`   ${idx + 1}. ${p.alt ? trunc(p.alt, 70) : '*no caption yet*'}`)
    })
  }
  return lines
}

function batchBody(req: RequestRow): string[] {
  const items = batchItems(req)
  const lines: string[] = []
  items.forEach((item, idx) => {
    const label = item.meta?.label ?? (typeof item.fields.name === 'string' ? (item.fields.name as string) : null)
    const head = `**${idx + 1}.** [${TYPE_LABELS[item.content_type]}] ${KIND_VERBS[item.kind]}${label ? ` — ${trunc(String(label), 60)}` : ''}`
    lines.push(head)
    for (const l of diffLines(item.fields, item.current ?? {}, item.kind === 'update').slice(0, 4)) {
      lines.push(`   ${l}`)
    }
  })
  return lines
}

export interface RequestEmbedOptions {
  /** Include the full field list (details view); the review card trims long bodies. */
  full?: boolean
}

export function requestEmbed(req: RequestRow, opts: RequestEmbedOptions = {}): EmbedBuilder {
  const lines = req.kind === 'batch' ? batchBody(req) : singleBody(req)
  const max = opts.full ? 40 : 14
  const shown = lines.slice(0, max)
  if (lines.length > max) shown.push(`… ${lines.length - max} more lines — use /request-details`)

  const meta: string[] = [
    `requested by <@${req.requester_discord_id}>${req.revision > 1 ? ` · revision ${req.revision}` : ''}`,
  ]
  if (req.reviewer_discord_id) meta.push(`reviewer <@${req.reviewer_discord_id}>`)
  if (req.review_note) meta.push(`note: ${trunc(req.review_note, 160)}`)
  if (req.status === 'failed' && req.publish_error) meta.push(`error: ${trunc(req.publish_error, 200)}`)

  return new EmbedBuilder()
    .setColor(STATUS_COLORS[req.status])
    .setTitle(requestTitle(req))
    .setDescription([...meta, '', ...shown].join('\n').slice(0, 4000))
    .setFooter({ text: `${STATUS_LABELS[req.status]} · ${displayId(req)}` })
    .setTimestamp(new Date(req.updated_at))
}

/** Short status line for lists (/my-requests, /admin-requests). */
export function requestLine(req: RequestRow): string {
  return `\`${displayId(req)}\` ${requestTitle(req).split('·').slice(1).join('·').trim()} — ${STATUS_LABELS[req.status]}`
}

export function noteEmbed(title: string, body: string, status: Status): EmbedBuilder {
  return new EmbedBuilder().setColor(STATUS_COLORS[status]).setTitle(title).setDescription(body.slice(0, 4000))
}

/** Ribo's voice: short, warm, lightly biological. Used in notifications. */
export const VOICE = {
  received: (id: string) =>
    `🧬 Translated and sent to the review ribosome! Your request is **${id}**. I'll DM you when a reviewer picks it up — track it any time with \`/my-requests\`.`,
  published: (id: string) =>
    `🧬 Protein synthesized! **${id}** was approved and is now live on [ubcpss.ca](https://ubcpss.ca).`,
  approved: (id: string) => `**${id}** was approved. Publishing is queued — I'll confirm when it's live.`,
  rejected: (id: string, reason: string) => `**${id}** was not approved.\n**Reason:** ${reason}`,
  changes: (id: string, note: string) =>
    `**${id}** needs a tweak before it can go live.\n**Reviewer's note:** ${note}\n\nYour answers are saved — resubmit with the button below and fix only what's needed.`,
  cancelled: (id: string) => `**${id}** was cancelled. Nothing was changed on the site.`,
  failed: (id: string) =>
    `**${id}** was approved but publishing hit an error. An admin has been alerted and can retry — nothing half-published.`,
}
