import type { ContentSchema } from './index.js'
import { ValidationError, emptyToNull, requiredText, urlOrNull } from './helpers.js'

const DATE_RE = /^([A-Za-z]{3,9})\s+(\d{1,2})\s+(\d{4})$/

/** Mirrors EventsEditor: trims, uppercases month, splits speakers, ''->null. */
function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input

  if (has('date')) {
    const raw = (input.date ?? '').trim()
    const m = DATE_RE.exec(raw)
    if (!m) {
      problems.push('date must look like "MAR 20 2026" (month day year)')
    } else {
      out.month = m[1].slice(0, 3).toUpperCase()
      out.day = String(Number(m[2]))
      out.year = m[3]
    }
  }
  if (has('name')) out.name = requiredText(input.name, 'event name', problems)
  if (has('tag')) out.tag = requiredText(input.tag, 'tag', problems)
  if (has('location')) out.location = requiredText(input.location, 'location', problems)
  if (has('time')) out.time = emptyToNull(input.time)
  if ('speakers' in input) {
    const list = (input.speakers ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    out.speakers = list.length ? list : null
  }
  if ('speaker_title' in input) out.speaker_title = emptyToNull(input.speaker_title)
  if ('department' in input) out.department = emptyToNull(input.department)
  if ('collab' in input) out.collab = emptyToNull(input.collab)
  if ('instagram_url' in input) out.instagram_url = urlOrNull(input.instagram_url, 'Instagram URL', problems)
  if ('banner_note' in input) out.banner_note = emptyToNull(input.banner_note)
  if ('tag_color' in input) {
    const c = (input.tag_color ?? '').trim().toLowerCase()
    if (!['blue', 'teal', 'gold'].includes(c)) problems.push('tag color must be blue, teal or gold')
    else out.tag_color = c
  }

  if (problems.length) throw new ValidationError(problems)
  return out
}

export const events: ContentSchema = {
  table: 'events',
  label: 'event',
  labelPlural: 'events',
  formFields: [
    {
      key: 'date',
      label: 'Date — month day year',
      required: true,
      placeholder: 'MAR 20 2026',
      maxLength: 20,
      fromRow: (r) => [r.month, r.day, r.year].filter(Boolean).join(' '),
    },
    { key: 'name', label: 'Event name', required: true, maxLength: 120 },
    { key: 'tag', label: 'Tag (shown on the card)', required: true, placeholder: 'Speaker Panel', maxLength: 40 },
    { key: 'location', label: 'Location', required: true, placeholder: 'NEST 2314', maxLength: 80 },
    { key: 'time', label: 'Time', required: false, placeholder: '7:00 PM', maxLength: 60 },
    { key: 'speakers', label: 'Speakers (comma-separated)', required: false, maxLength: 200, fromRow: (r) => (Array.isArray(r.speakers) ? (r.speakers as string[]).join(', ') : '') },
    { key: 'speaker_title', label: 'Speaker title', required: false, maxLength: 120 },
    { key: 'department', label: 'Department / faculty', required: false, maxLength: 150 },
    { key: 'collab', label: 'Collab (partner name, as on the site)', required: false, maxLength: 100 },
    { key: 'instagram_url', label: 'Instagram post URL', required: false, maxLength: 200 },
    { key: 'banner_note', label: 'Banner note (current event only)', required: false, maxLength: 150 },
  ],
  parse,
  rowLabel: (r) => `${r.name} (${r.month} ${r.day} ${r.year})`,
  columns: [
    'month', 'day', 'year', 'tag', 'tag_color', 'name', 'speaker_title', 'department',
    'speakers', 'collab', 'location', 'time', 'instagram_url', 'is_current', 'banner_note', 'published',
  ],
  hasPublished: true,
  hasSortOrder: true,
}
