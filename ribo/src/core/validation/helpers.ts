/** Shared parsing helpers. slugify and isSafeSvg are verbatim ports from the website. */

export class ValidationError extends Error {
  constructor(public problems: string[]) {
    super(problems.join('; '))
    this.name = 'ValidationError'
  }
}

/** Port of src/admin/imageTools.ts:135 */
export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** Port of src/lib/cms/content.ts:203 */
export const isSafeSvg = (s: string): boolean =>
  /^<svg[\s>]/i.test(s.trim()) && !/<script|\son\w+\s*=|javascript:/i.test(s)

export const emptyToNull = (s: string | undefined): string | null => {
  const t = (s ?? '').trim()
  return t === '' ? null : t
}

export const requiredText = (s: string | undefined, label: string, problems: string[]): string => {
  const t = (s ?? '').trim()
  if (!t) problems.push(`${label} is required`)
  return t
}

/** Accepts "ubc.ca/x" or full URLs; normalizes to https:// and validates. */
export function urlOrNull(s: string | undefined, label: string, problems: string[]): string | null {
  const t = (s ?? '').trim()
  if (!t) return null
  const candidate = /^https?:\/\//i.test(t) ? t : `https://${t}`
  try {
    const u = new URL(candidate)
    if (!u.hostname.includes('.')) throw new Error('no host')
    return candidate
  } catch {
    problems.push(`${label} doesn't look like a URL`)
    return null
  }
}

export function requiredUrl(s: string | undefined, label: string, problems: string[]): string {
  const t = (s ?? '').trim()
  if (!t) {
    problems.push(`${label} is required`)
    return ''
  }
  return urlOrNull(t, label, problems) ?? ''
}

export function initialsFrom(name: string, explicit?: string | null): string {
  const given = (explicit ?? '').trim()
  if (given) return given.toUpperCase().slice(0, 3)
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 3)
}

export function yesNo(s: string | undefined, label: string, problems: string[], fallback = false): boolean {
  const t = (s ?? '').trim().toLowerCase()
  if (!t) return fallback
  if (['y', 'yes', 'true', 'on', '1'].includes(t)) return true
  if (['n', 'no', 'false', 'off', '0'].includes(t)) return false
  problems.push(`${label} must be yes or no`)
  return fallback
}

export function intInRange(
  s: string | undefined,
  label: string,
  min: number,
  max: number,
  problems: string[],
): number | null {
  const t = (s ?? '').trim()
  if (!t) return null
  const n = Number(t)
  if (!Number.isInteger(n) || n < min || n > max) {
    problems.push(`${label} must be a whole number between ${min} and ${max}`)
    return null
  }
  return n
}
