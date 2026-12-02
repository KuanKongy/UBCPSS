import { describe, expect, it } from 'vitest'
import { SCHEMAS, ValidationError } from '../../src/core/validation/index.js'

const parse = (table: keyof typeof SCHEMAS, input: Record<string, string>, mode: 'create' | 'update' = 'create') =>
  SCHEMAS[table].parse(input, mode)

const problemsOf = (fn: () => unknown): string[] => {
  try {
    fn()
  } catch (err) {
    if (err instanceof ValidationError) return err.problems
    throw err
  }
  return []
}

describe('events', () => {
  it('parses the date line and mirrors the editor transforms', () => {
    const out = parse('events', {
      date: 'march 20 2026',
      name: '  Researcher Speaker Panel  ',
      tag: 'Speaker Panel',
      location: 'NEST 2314',
      time: '',
      speakers: 'Dr. Joy Richman, , Dr. B ',
      instagram_url: 'instagram.com/p/abc',
    })
    expect(out).toMatchObject({
      month: 'MAR',
      day: '20',
      year: '2026',
      name: 'Researcher Speaker Panel',
      time: null,
      speakers: ['Dr. Joy Richman', 'Dr. B'],
      instagram_url: 'https://instagram.com/p/abc',
    })
  })

  it('rejects a bad date and a bad tag color', () => {
    expect(problemsOf(() => parse('events', { date: 'someday', name: 'x', tag: 't', location: 'l' }))).toContainEqual(
      expect.stringContaining('date'),
    )
    expect(problemsOf(() => parse('events', { tag_color: 'purple' }, 'update'))).toContainEqual(
      expect.stringContaining('tag color'),
    )
  })

  it('update mode only touches provided keys', () => {
    expect(parse('events', { location: 'LSK 200' }, 'update')).toEqual({ location: 'LSK 200' })
  })
})

describe('team members', () => {
  it('derives initials and validates email', () => {
    const out = parse('team_members', { name: 'Nam Khanh Le', role: 'Co-President', email: '' })
    expect(out.initials).toBe('NKL')
    expect(out.email).toBeNull()
    expect(problemsOf(() => parse('team_members', { name: 'A', role: 'B', email: 'not-an-email' }))).toContainEqual(
      expect.stringContaining('email'),
    )
  })

  it('respects explicit initials, uppercased and capped at 3', () => {
    expect(parse('team_members', { name: 'Someone Here', role: 'Exec', initials: 'abcd' }).initials).toBe('ABC')
  })
})

describe('testimonials', () => {
  it('needs a quote or a description on create', () => {
    expect(problemsOf(() => parse('testimonials', { name: 'A Student' }))).toContainEqual(
      expect.stringContaining('quote'),
    )
    expect(parse('testimonials', { name: 'A Student', quote: 'Loved it' }).quote).toBe('Loved it')
  })
})

describe('gallery albums', () => {
  it('derives the slug from the title (it becomes the storage folder)', () => {
    expect(parse('gallery_albums', { title: 'Zoology Tour — Nov 2025!' }).slug).toBe('zoology-tour-nov-2025')
  })
  it('refuses a title that slugifies to nothing', () => {
    expect(problemsOf(() => parse('gallery_albums', { title: '???' }))).toContainEqual(
      expect.stringContaining('slug'),
    )
  })
})

describe('stats', () => {
  it('parses number + defaults suffix to +', () => {
    expect(parse('stats', { value: '200', label: 'members' })).toMatchObject({ value: 200, suffix: '+', label: 'members' })
  })
  it('rejects negatives and non-integers', () => {
    expect(problemsOf(() => parse('stats', { value: '-3', label: 'x' }))).not.toHaveLength(0)
    expect(problemsOf(() => parse('stats', { value: '3.5', label: 'x' }))).not.toHaveLength(0)
  })
})

describe('site links', () => {
  it('ports isSafeSvg: scripts and handlers are refused', () => {
    const bad = '<svg onload="alert(1)"><script>x</script></svg>'
    expect(problemsOf(() => parse('site_links', { label: 'x', url: 'ubc.ca', icon: bad }))).toContainEqual(
      expect.stringContaining('icon'),
    )
    expect(parse('site_links', { label: 'x', url: 'ubc.ca', icon: '<svg viewBox="0 0 24 24"></svg>' }).icon).toContain('<svg')
  })

  it('blocks deleting protected rows', () => {
    expect(SCHEMAS.site_links.deleteBlock?.({ protected: true })).toContain('protected')
    expect(SCHEMAS.site_links.deleteBlock?.({ protected: false })).toBeNull()
  })

  it('normalizes URLs', () => {
    expect(parse('site_links', { label: 'Join', url: 'forms.gle/x' }).url).toBe('https://forms.gle/x')
    expect(problemsOf(() => parse('site_links', { label: 'Join', url: 'not a url' }))).toContainEqual(
      expect.stringContaining('URL'),
    )
  })
})

describe('linked events / faq / partners', () => {
  it('linked events require title and instagram url', () => {
    expect(problemsOf(() => parse('linked_events', { title: '', instagram_url: '' }))).toHaveLength(2)
  })
  it('faq requires both question and answer', () => {
    expect(problemsOf(() => parse('faq_items', { question: 'Q?', answer: '' }))).toContainEqual(
      expect.stringContaining('answer'),
    )
  })
  it('partner name is required and trimmed', () => {
    expect(parse('partners', { name: ' UBC Zoology ' }).name).toBe('UBC Zoology')
  })
})
