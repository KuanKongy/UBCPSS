import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, isSafeSvg, requiredText, requiredUrl } from './helpers.js'

/** Mirrors LinksEditor: icon must pass isSafeSvg, protected rows are not deletable. */
function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input
  if (has('label')) out.label = requiredText(input.label, 'label', problems)
  if ('title' in input) out.title = emptyToNull(input.title)
  if (has('url')) out.url = requiredUrl(input.url, 'URL', problems)
  if ('description' in input) out.description = emptyToNull(input.description)
  if ('icon' in input) {
    const icon = emptyToNull(input.icon)
    if (icon && !isSafeSvg(icon)) problems.push('icon must be a plain inline <svg> with no scripts or event handlers')
    out.icon = icon
  }
  if (problems.length) throw new ValidationError(problems)
  return out
}

export const siteLinks: ContentSchema = {
  table: 'site_links',
  label: 'site link',
  labelPlural: 'site links',
  formFields: [
    { key: 'label', label: 'Button text', required: true, placeholder: 'Join our Discord →', maxLength: 60 },
    { key: 'url', label: 'URL', required: true, maxLength: 300 },
    { key: 'title', label: 'Dashboard field title', required: false, maxLength: 60 },
    { key: 'description', label: 'Description (dashboard only)', required: false, maxLength: 150 },
    { key: 'icon', label: 'Inline <svg> icon', required: false, paragraph: true, maxLength: 1500 },
  ],
  parse,
  rowLabel: (r) => `${r.label}${r.key ? ` (${r.key})` : ''}`,
  columns: ['key', 'label', 'title', 'url', 'icon', 'description', 'protected'],
  hasPublished: false,
  hasSortOrder: true,
  deleteBlock: (r) => (r.protected ? 'this is a protected core link (signup, Instagram, Linktree, email) and cannot be deleted' : null),
}
