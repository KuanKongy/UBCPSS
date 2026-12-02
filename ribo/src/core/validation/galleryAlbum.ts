import { db } from '../../supabase/client.js'
import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, requiredText, slugify, urlOrNull } from './helpers.js'

/** Mirrors GalleryEditor: slug = slugify(title), must be unique (storage folder). */
function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input

  if (has('title')) {
    out.title = requiredText(input.title, 'title', problems)
    if (mode === 'create' && typeof out.title === 'string') {
      const slug = slugify(out.title as string)
      if (!slug) problems.push('title must contain letters or numbers (it becomes the album slug)')
      out.slug = slug
    }
  }
  if ('subtitle' in input) out.subtitle = emptyToNull(input.subtitle)
  if ('description' in input) out.description = emptyToNull(input.description)
  if ('instagram_url' in input) out.instagram_url = urlOrNull(input.instagram_url, 'Instagram URL', problems)
  if ('instagram_label' in input) out.instagram_label = emptyToNull(input.instagram_label)

  if (problems.length) throw new ValidationError(problems)
  return out
}

export const galleryAlbums: ContentSchema = {
  table: 'gallery_albums',
  label: 'gallery album',
  labelPlural: 'gallery albums',
  formFields: [
    { key: 'title', label: 'Album title', required: true, maxLength: 100 },
    { key: 'subtitle', label: 'Subtitle', required: false, placeholder: 'Department of Zoology, UBC · November 21, 2025', maxLength: 150 },
    { key: 'description', label: 'Description', required: false, paragraph: true, maxLength: 500 },
    { key: 'instagram_url', label: 'Instagram post URL', required: false, maxLength: 200 },
    { key: 'instagram_label', label: 'Instagram link label', required: false, maxLength: 60 },
  ],
  parse,
  rowLabel: (r) => String(r.title),
  columns: ['slug', 'title', 'subtitle', 'description', 'instagram_url', 'instagram_label', 'published'],
  hasPublished: true,
  hasSortOrder: true,
  async submitCheck(fields, targetId) {
    if (typeof fields.slug !== 'string') return []
    let q = db.from('gallery_albums').select('id').eq('slug', fields.slug)
    if (targetId) q = q.neq('id', targetId)
    const { data, error } = await q.limit(1)
    if (error) return [`could not verify slug uniqueness: ${error.message}`]
    return data && data.length > 0 ? [`an album with the slug "${fields.slug}" already exists — pick a different title`] : []
  },
}
