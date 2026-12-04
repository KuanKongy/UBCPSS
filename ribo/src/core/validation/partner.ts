import type { ContentSchema } from './index.js'
import { ValidationError, requiredText } from './helpers.js'

function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  if (mode === 'create' || 'name' in input) out.name = requiredText(input.name, 'name', problems)
  if (problems.length) throw new ValidationError(problems)
  return out
}

export const partners: ContentSchema = {
  table: 'partners',
  label: 'partner',
  labelPlural: 'partners',
  formFields: [
    {
      key: 'name',
      label: 'Partner name (match event collab text)',
      required: true,
      maxLength: 100,
    },
    { key: 'logo', label: 'Logo (optional)', required: false, file: true, placeholder: 'JPEG/PNG/WebP — shown on the partners strip. Blank keeps the current one.' },
  ],
  parse,
  rowLabel: (r) => String(r.name),
  columns: ['name', 'logo_url', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
