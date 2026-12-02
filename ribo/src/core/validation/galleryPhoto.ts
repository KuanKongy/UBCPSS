import type { ContentSchema } from './index.js'
import { ValidationError } from './helpers.js'

/** Single-photo operations: caption (alt) edits, reorder, delete, replace. */
function parse(input: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if ('alt' in input) out.alt = (input.alt ?? '').trim()
  if (Object.keys(out).length === 0) throw new ValidationError(['nothing to change'])
  return out
}

export const galleryPhotos: ContentSchema = {
  table: 'gallery_photos',
  label: 'gallery photo',
  labelPlural: 'gallery photos',
  formFields: [{ key: 'alt', label: 'Caption (alt text)', required: false, maxLength: 200 }],
  parse,
  rowLabel: (r) => String(r.alt || `photo ${String(r.id).slice(0, 8)}`),
  columns: ['album_id', 'lg_url', 'md_url', 'thumb_url', 'alt', 'ratio', 'width', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
