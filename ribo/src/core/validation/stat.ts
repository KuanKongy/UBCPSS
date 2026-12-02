import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, requiredText, yesNo } from './helpers.js'

function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input
  if (has('value')) {
    const n = Number((input.value ?? '').trim())
    if (!Number.isInteger(n) || n < 0) problems.push('value must be a non-negative whole number')
    else out.value = n
  }
  if ('suffix' in input) out.suffix = (input.suffix ?? '').trim() || '+'
  else if (mode === 'create') out.suffix = '+'
  if (has('label')) out.label = requiredText(input.label, 'label', problems)
  if ('caption' in input) out.caption = emptyToNull(input.caption)
  if ('emphasis' in input) out.emphasis = yesNo(input.emphasis, 'emphasis', problems)
  if (problems.length) throw new ValidationError(problems)
  return out
}

export const stats: ContentSchema = {
  table: 'stats',
  label: 'stat',
  labelPlural: 'stats',
  formFields: [
    { key: 'value', label: 'Number', required: true, placeholder: '200', maxLength: 10 },
    { key: 'suffix', label: 'Suffix', required: false, placeholder: '+', maxLength: 5 },
    { key: 'label', label: 'Label', required: true, placeholder: 'members', maxLength: 60 },
    { key: 'caption', label: 'Caption', required: false, maxLength: 100 },
    { key: 'emphasis', label: 'Emphasis? (yes/no)', required: false, maxLength: 3 },
  ],
  parse,
  rowLabel: (r) => `${r.value}${r.suffix ?? ''} ${r.label}`,
  columns: ['value', 'suffix', 'label', 'emphasis', 'caption'],
  hasPublished: false,
  hasSortOrder: true,
}
