import { describe, expect, it } from 'vitest'
import { buildWritePlan, opsForItem } from '../../src/core/publish/ops.js'
import type { RequestRow } from '../../src/types.js'

const req = (over: Partial<RequestRow>): RequestRow =>
  ({
    id: 'r1',
    seq: 1,
    kind: 'create',
    content_type: 'faq_items',
    target_id: null,
    payload: {},
    status: 'approved',
    revision: 1,
    requester_discord_id: 'u',
    requester_tag: 'u',
    guild_id: 'g',
    review_channel_id: null,
    review_message_id: null,
    reviewer_discord_id: null,
    review_note: null,
    published_row_id: null,
    publish_error: null,
    created_at: '',
    updated_at: '',
    ...over,
  }) as RequestRow

describe('what each request kind writes', () => {
  it('create: one insert, sort appended', () => {
    const plan = buildWritePlan(req({ payload: { fields: { question: 'Q', answer: 'A' } } }))
    expect(plan).toEqual([{ op: 'insert', table: 'faq_items', row: { question: 'Q', answer: 'A' }, sort: 'append' }])
  })

  it('event create with is_current clears the old current first (events_one_current)', () => {
    const plan = buildWritePlan(req({ content_type: 'events', payload: { fields: { name: 'X', is_current: true } } }))
    expect(plan[0]).toEqual({ op: 'clear_current', table: 'events' })
    expect(plan[1]).toMatchObject({ op: 'insert', table: 'events' })
  })

  it('set_current compiles to clear + flag, replacing the set_current_event RPC', () => {
    const plan = buildWritePlan(req({ kind: 'set_current', content_type: 'events', target_id: 'e1', payload: {} }))
    expect(plan).toEqual([
      { op: 'clear_current', table: 'events' },
      { op: 'update', table: 'events', id: 'e1', row: { is_current: true } },
    ])
  })

  it('update touches only the given fields of the target row', () => {
    const plan = buildWritePlan(
      req({ kind: 'update', content_type: 'team_members', target_id: 'm1', payload: { fields: { role: 'President' } } }),
    )
    expect(plan).toEqual([{ op: 'update', table: 'team_members', id: 'm1', row: { role: 'President' } }])
  })

  it('gallery photo reorder is scoped to its album', () => {
    const plan = buildWritePlan(
      req({
        kind: 'reorder',
        content_type: 'gallery_photos',
        target_id: 'p1',
        payload: { meta: { position: 2, album_id: 'a1' } },
      }),
    )
    expect(plan).toEqual([
      { op: 'reorder', table: 'gallery_photos', id: 'p1', position: 2, scope: { column: 'album_id', value: 'a1' } },
    ])
  })

  it('new album carries its photos via capture/album_ref', () => {
    const plan = buildWritePlan(
      req({ content_type: 'gallery_albums', payload: { fields: { title: 'T', slug: 't' } } }),
      [
        { lg_url: 'L', md_url: 'M', thumb_url: 'S', alt: 'first', ratio: 1.5, width: 1600 },
        { lg_url: 'L2', md_url: 'M2', thumb_url: 'S2', alt: '', ratio: 1, width: 800 },
      ],
    )
    // Album prepends (newest first on the site); its photos append within it
    expect(plan[0]).toMatchObject({ op: 'insert', table: 'gallery_albums', capture: 'album', sort: 'prepend' })
    expect(plan[1]).toMatchObject({ op: 'insert', table: 'gallery_photos', album_ref: 'album', sort: 'append' })
    expect(plan).toHaveLength(3)
  })

  it('linked event create prepends so it shows first on the site', () => {
    const plan = buildWritePlan(
      req({ content_type: 'linked_events', payload: { fields: { title: 'Panel', href: 'https://x' } } }),
    )
    expect(plan).toEqual([
      { op: 'insert', table: 'linked_events', row: { title: 'Panel', href: 'https://x' }, sort: 'prepend' },
    ])
  })

  it('photo append targets the existing album directly', () => {
    const plan = buildWritePlan(
      req({ content_type: 'gallery_photos', target_id: 'a9', payload: {} }),
      [{ lg_url: 'L', md_url: 'M', thumb_url: 'S', alt: 'x', ratio: 1, width: 100 }],
    )
    expect(plan[0]).toMatchObject({ op: 'insert', table: 'gallery_photos', row: expect.objectContaining({ album_id: 'a9' }) })
  })

  it('batch concatenates item plans in order, any tables mixed', () => {
    const plan = buildWritePlan(
      req({
        kind: 'batch',
        content_type: 'mixed',
        payload: {
          items: [
            { content_type: 'faq_items', kind: 'create', fields: { question: 'Q', answer: 'A' } },
            { content_type: 'team_members', kind: 'update', target_id: 'm1', fields: { role: 'VP' } },
            { content_type: 'stats', kind: 'delete', target_id: 's1', fields: {} },
          ],
        },
      }),
    )
    expect(plan.map((o) => o.op)).toEqual(['insert', 'update', 'delete'])
    expect(plan.map((o) => o.table)).toEqual(['faq_items', 'team_members', 'stats'])
  })

  it('refuses malformed requests loudly', () => {
    expect(() => buildWritePlan(req({ kind: 'update', payload: {} }))).toThrow(/target/)
    expect(() => buildWritePlan(req({ kind: 'batch', content_type: 'mixed', payload: { items: [] } }))).toThrow(/no items/)
    expect(() => buildWritePlan(req({ content_type: 'mixed' }))).toThrow(/batch/)
    expect(() => opsForItem({ content_type: 'faq_items', kind: 'reorder', target_id: 'x', fields: {}, meta: {} })).toThrow(
      /position/,
    )
  })
})
