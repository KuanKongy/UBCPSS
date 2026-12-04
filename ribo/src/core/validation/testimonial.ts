import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, initialsFrom, requiredText, yesNo } from './helpers.js'

/** Mirrors TestimonialsEditor: at least one of quote/description. */
function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input

  if (has('name')) out.name = requiredText(input.name, 'name', problems)
  if ('year' in input) out.year = emptyToNull(input.year)
  if ('program' in input) out.program = emptyToNull(input.program)
  if ('position' in input) out.position = emptyToNull(input.position)
  if ('quote' in input) out.quote = emptyToNull(input.quote)
  if ('description' in input) out.description = emptyToNull(input.description)
  if ('featured' in input) out.featured = yesNo(input.featured, 'featured', problems)
  if ('initials' in input || (mode === 'create' && typeof out.name === 'string')) {
    out.initials = initialsFrom((out.name as string) ?? '', input.initials)
  }
  if (mode === 'create' && !out.quote && !out.description) {
    problems.push('give at least a quote (first person) or a description (third person)')
  }

  if (problems.length) throw new ValidationError(problems)
  return out
}

export const testimonials: ContentSchema = {
  table: 'testimonials',
  label: 'testimonial',
  labelPlural: 'testimonials',
  formFields: [
    { key: 'name', label: 'Name', required: true, maxLength: 80 },
    { key: 'year', label: 'Year', required: false, placeholder: '3rd year', maxLength: 40 },
    { key: 'program', label: 'Program', required: false, placeholder: 'Integrated Sciences', maxLength: 80 },
    { key: 'quote', label: 'Quote (first person)', required: false, paragraph: true, maxLength: 600 },
    { key: 'description', label: 'Description (third person)', required: false, paragraph: true, maxLength: 600 },
    { key: 'position', label: 'Position', required: false, maxLength: 80 },
    { key: 'featured', label: 'Featured? (yes/no)', required: false, maxLength: 3 },
    { key: 'initials', label: 'Initials (blank = automatic)', required: false, maxLength: 3 },
    { key: 'photo', label: 'Photo (optional)', required: false, file: true, placeholder: 'JPEG/PNG/WebP — a square crop works best. Blank keeps the current one.' },
  ],
  parse,
  rowLabel: (r) => `${r.name}${r.program ? ` (${r.program})` : ''}`,
  columns: ['initials', 'name', 'photo_url', 'year', 'program', 'position', 'quote', 'description', 'featured', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
