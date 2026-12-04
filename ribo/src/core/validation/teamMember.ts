import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, initialsFrom, requiredText, urlOrNull } from './helpers.js'

/** Mirrors TeamEditor: initials uppercased <=3, avatar_index 0-3, ''->null. */
function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input

  if (has('name')) out.name = requiredText(input.name, 'name', problems)
  if (has('role')) out.role = requiredText(input.role, 'role', problems)
  if ('role_group' in input) out.role_group = (input.role_group ?? '').trim()
  if ('email' in input) {
    const e = emptyToNull(input.email)
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) problems.push("email doesn't look valid")
    out.email = e
  }
  if ('linkedin_url' in input) out.linkedin_url = urlOrNull(input.linkedin_url, 'LinkedIn URL', problems)
  if ('initials' in input || (mode === 'create' && typeof out.name === 'string')) {
    out.initials = initialsFrom((out.name as string) ?? '', input.initials)
    if (!out.initials) problems.push('initials could not be derived — give 1-3 letters')
  }

  if (problems.length) throw new ValidationError(problems)
  return out
}

export const teamMembers: ContentSchema = {
  table: 'team_members',
  label: 'member',
  labelPlural: 'team members',
  formFields: [
    // Page 1 = the profile essentials the welcome card promises: photo, email, LinkedIn.
    { key: 'name', label: 'Name', required: true, maxLength: 80 },
    { key: 'role', label: 'Role (shown on the site)', required: true, placeholder: 'Events Committee', maxLength: 80 },
    { key: 'email', label: 'Email', required: false, maxLength: 120 },
    { key: 'linkedin_url', label: 'LinkedIn URL', required: false, maxLength: 200 },
    { key: 'photo', label: 'Profile photo (optional)', required: false, file: true, placeholder: 'JPEG/PNG/WebP — a square crop works best. Blank keeps the current one.' },
    { key: 'role_group', label: 'Team group (dashboard grouping)', required: false, placeholder: 'Events Committee', maxLength: 80 },
    { key: 'initials', label: 'Initials (1-3 letters, blank = automatic)', required: false, maxLength: 3 },
  ],
  parse,
  rowLabel: (r) => `${r.name} — ${r.role}`,
  columns: ['name', 'initials', 'photo_url', 'role', 'role_group', 'avatar_index', 'email', 'linkedin_url', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
