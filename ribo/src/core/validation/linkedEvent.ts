import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, requiredText, requiredUrl } from './helpers.js'

function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input
  if (has('title')) out.title = requiredText(input.title, 'title', problems)
  if ('subtitle' in input) out.subtitle = emptyToNull(input.subtitle)
  if (has('instagram_url')) out.instagram_url = requiredUrl(input.instagram_url, 'Instagram URL', problems)
  if (problems.length) throw new ValidationError(problems)
  return out
}

export const linkedEvents: ContentSchema = {
  table: 'linked_events',
  label: 'linked event',
  labelPlural: 'linked events',
  formFields: [
    { key: 'title', label: 'Title', required: true, maxLength: 100 },
    { key: 'subtitle', label: 'Subtitle', required: false, maxLength: 150 },
    { key: 'instagram_url', label: 'Instagram post URL', required: true, maxLength: 200 },
  ],
  parse,
  rowLabel: (r) => String(r.title),
  columns: ['title', 'subtitle', 'instagram_url', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
