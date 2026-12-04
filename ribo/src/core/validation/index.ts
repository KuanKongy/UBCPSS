import type { ContentTable } from '../../types.js'
import { ValidationError } from './helpers.js'
import { events } from './event.js'
import { teamMembers } from './teamMember.js'
import { testimonials } from './testimonial.js'
import { galleryAlbums } from './galleryAlbum.js'
import { galleryPhotos } from './galleryPhoto.js'
import { faqItems } from './faq.js'
import { partners } from './partner.js'
import { linkedEvents } from './linkedEvent.js'
import { stats } from './stat.js'
import { siteLinks } from './siteLink.js'

export interface FormField {
  key: string
  label: string
  required: boolean
  paragraph?: boolean
  placeholder?: string
  maxLength?: number
  /** An optional image upload instead of a text input (placeholder = hint). */
  file?: boolean
  /** Prefill string for edit modals; default String(row[key] ?? ''). */
  fromRow?(row: Record<string, unknown>): string
}

export interface ContentSchema {
  table: ContentTable
  /** 'FAQ entry' */
  label: string
  labelPlural: string
  /** Modal inputs, auto-paged 5 at a time. */
  formFields: FormField[]
  /**
   * Parse collected input strings into row columns. Throws ValidationError.
   * 'create' enforces required fields; 'update' parses what was provided.
   */
  parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown>
  rowLabel(row: Record<string, unknown>): string
  /** Columns snapshotted for diffs and used to prefill edit modals. */
  columns: string[]
  hasPublished: boolean
  hasSortOrder: boolean
  /** Reason this row must not be deleted, or null if deletable. */
  deleteBlock?(row: Record<string, unknown>): string | null
  /** Extra submit-time check (e.g. unique slug); returns problem strings. */
  submitCheck?(fields: Record<string, unknown>, targetId: string | null): Promise<string[]>
}

export const SCHEMAS: Record<ContentTable, ContentSchema> = {
  events,
  team_members: teamMembers,
  testimonials,
  gallery_albums: galleryAlbums,
  gallery_photos: galleryPhotos,
  faq_items: faqItems,
  partners,
  linked_events: linkedEvents,
  stats,
  site_links: siteLinks,
}

export function schemaFor(table: ContentTable): ContentSchema {
  const s = SCHEMAS[table]
  if (!s) throw new ValidationError([`unknown content type ${table}`])
  return s
}

export { ValidationError } from './helpers.js'
