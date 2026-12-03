/**
 * Stateless custom-id codec. Everything a button/select/modal needs to act is
 * encoded here (and re-validated server-side), so components keep working
 * across bot restarts and in DMs. Discord caps custom ids at 100 chars.
 */
import type { ContentType, Status } from '../types.js'

const VERSION = '1'
const MAX_LEN = 100

export function encodeId(ns: string, action: string, ...args: Array<string | number>): string {
  const id = [VERSION, ns, action, ...args.map(String)].join(':')
  if (id.length > MAX_LEN) throw new Error(`custom id too long (${id.length}): ${id}`)
  return id
}

export interface DecodedId {
  ns: string
  action: string
  args: string[]
}

export function decodeId(id: string): DecodedId | null {
  const parts = id.split(':')
  if (parts.length < 3 || parts[0] !== VERSION) return null
  const [, ns, action, ...args] = parts
  if (!ns || !action) return null
  return { ns, action, args }
}

/** 36-char uuid -> 32 hex chars, to spend less of the 100-char budget. */
export function compactUuid(uuid: string): string {
  const hex = uuid.replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`not a uuid: ${uuid}`)
  return hex.toLowerCase()
}

export function expandUuid(compact: string): string {
  if (!/^[0-9a-f]{32}$/i.test(compact)) throw new Error(`not a compact uuid: ${compact}`)
  const h = compact.toLowerCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Two-char codes for filters inside pagination custom ids. '--' means "any". */
export const STATUS_CODES: Record<Status, string> = {
  draft: 'dr',
  pending: 'pe',
  under_review: 'ur',
  changes_requested: 'cr',
  approved: 'ap',
  published: 'pu',
  failed: 'fa',
  rejected: 're',
  cancelled: 'ca',
}

export const CONTENT_CODES: Record<ContentType, string> = {
  events: 'ev',
  team_members: 'tm',
  testimonials: 'ts',
  gallery_albums: 'ga',
  gallery_photos: 'gp',
  faq_items: 'fq',
  partners: 'pa',
  linked_events: 'le',
  stats: 'st',
  site_links: 'sl',
  mixed: 'mx',
}

export const ANY_CODE = '--'

const statusByCode = Object.fromEntries(Object.entries(STATUS_CODES).map(([k, v]) => [v, k])) as Record<string, Status>
const contentByCode = Object.fromEntries(Object.entries(CONTENT_CODES).map(([k, v]) => [v, k])) as Record<
  string,
  ContentType
>

export const statusFromCode = (code: string): Status | null =>
  code === ANY_CODE ? null : (statusByCode[code] ?? null)
export const contentFromCode = (code: string): ContentType | null =>
  code === ANY_CODE ? null : (contentByCode[code] ?? null)
