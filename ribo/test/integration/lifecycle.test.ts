import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FakeDb } from '../helpers/fakeDb.js'

vi.mock('../../src/supabase/client.js', async () => {
  const { FakeDb } = await import('../helpers/fakeDb.js')
  const db = new FakeDb()
  return {
    db,
    must: (res: { data: unknown; error: { message: string } | null }, what: string) => {
      if (res.error) throw new Error(`${what}: ${res.error.message}`)
      return res.data
    },
  }
})

const { db } = (await import('../../src/supabase/client.js')) as unknown as { db: FakeDb }
const { createRequest, getRequest, setStatus, snapshotRevision, updatePayload, StatusConflictError } = await import(
  '../../src/core/requests.js'
)
const { publishRequest } = await import('../../src/core/publish/service.js')
const { executePublishRpc } = await import('../helpers/fakeDb.js')

function reset() {
  db.tables.clear()
  db.rpcHandler = (_name, args) => executePublishRpc(db, args)
}

async function submitted(kind: 'create' | 'update' | 'delete' | 'batch', contentType: string, payload: Record<string, unknown>, targetId?: string) {
  const req = await createRequest({
    kind: kind as never,
    contentType: contentType as never,
    targetId: targetId ?? null,
    payload,
    requesterId: 'user-1',
    requesterTag: 'user',
    guildId: 'guild',
    status: 'pending',
  })
  return req
}

beforeEach(reset)

describe('submit → approve → publish', () => {
  it('an approved FAQ create writes exactly one row with appended sort_order', async () => {
    db.table('faq_items').push({ id: 'f0', question: 'old', answer: 'old', sort_order: 4, published: true })

    const req = await submitted('create', 'faq_items', { fields: { question: 'When?', answer: 'Thursdays.', published: true } })
    await setStatus(req.id, 'pending', 'approved', { reviewer_discord_id: 'admin-1' } as never)

    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)

    const rows = db.table('faq_items')
    expect(rows).toHaveLength(2)
    const added = rows.find((r) => r.question === 'When?')!
    expect(added).toMatchObject({ answer: 'Thursdays.', sort_order: 5, published: true })
    expect(result.request.status).toBe('published')
    expect(result.request.published_row_id).toBe(added.id)
    expect(db.table('ribo_audit_log').some((a) => a.action === 'publish.ok')).toBe(true)
  })

  it('an approved linked-event create lands on top (prepended sort_order)', async () => {
    db.table('linked_events').push(
      { id: 'l0', title: 'Oldest', href: 'https://a', sort_order: 2 },
      { id: 'l1', title: 'Newest so far', href: 'https://b', sort_order: 0 },
    )
    const req = await submitted('create', 'linked_events', { fields: { title: 'Brand new', href: 'https://c' } })
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    const added = db.table('linked_events').find((r) => r.title === 'Brand new')!
    expect(added.sort_order).toBe(-1) // below the current minimum of 0: first on the site
  })

  it('an edit touches only the requested fields', async () => {
    db.table('team_members').push({ id: 'm1', name: 'Someone', role: 'Member', email: 'a@b.ca', sort_order: 1 })
    const req = await submitted('update', 'team_members', { fields: { role: 'Co-President' } }, 'm1')
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    expect(db.table('team_members')[0]).toMatchObject({ name: 'Someone', role: 'Co-President', email: 'a@b.ca' })
  })

  it('adds an email to a member who has none, exactly like the modal flow', async () => {
    db.table('team_members').push({ id: 'm9', name: 'Jon Doe', initials: 'JD', role: 'Events', role_group: 'Events Committee', email: null, linkedin_url: null, sort_order: 3 })
    const { SCHEMAS } = await import('../../src/core/validation/index.js')
    const schema = SCHEMAS.team_members
    const current = db.table('team_members')[0]
    // What the prefilled modal returns when the user only types an email
    const input = { name: 'Jon Doe', role: 'Events', role_group: 'Events Committee', email: 'jon@ubcpss.ca', linkedin_url: '' }
    const fields = schema.parse(input, 'update')
    for (const key of Object.keys(fields)) {
      if (key in current && JSON.stringify(fields[key]) === JSON.stringify(current[key])) delete fields[key]
    }
    expect(fields).toEqual({ email: 'jon@ubcpss.ca' }) // minimization keeps only the change
    const req = await submitted('update', 'team_members', { fields }, 'm9')
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    expect(db.table('team_members')[0]).toMatchObject({ name: 'Jon Doe', email: 'jon@ubcpss.ca' })
  })

  it('set_current moves the banner atomically', async () => {
    db.table('events').push(
      { id: 'e1', name: 'Old', is_current: true, sort_order: 1 },
      { id: 'e2', name: 'New', is_current: false, sort_order: 2 },
    )
    const req = await submitted('create', 'events', {}) // placeholder, overwrite kind below
    await updatePayload(req.id, {})
    await db.from('ribo_requests').update({ kind: 'set_current', target_id: 'e2' }).eq('id', req.id)
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    expect(db.table('events').find((e) => e.id === 'e1')!.is_current).toBe(false)
    expect(db.table('events').find((e) => e.id === 'e2')!.is_current).toBe(true)
  })

  it('delete removes the row', async () => {
    db.table('stats').push({ id: 's1', value: 200, label: 'members', sort_order: 1 })
    const req = await submitted('delete', 'stats', {}, 's1')
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    expect(db.table('stats')).toHaveLength(0)
  })
})

describe('duplicate approval', () => {
  it('the second Approve click loses the CAS race', async () => {
    const req = await submitted('create', 'faq_items', { fields: { question: 'Q', answer: 'A' } })
    await setStatus(req.id, 'pending', 'approved')
    await expect(setStatus(req.id, 'pending', 'approved')).rejects.toBeInstanceOf(StatusConflictError)
  })

  it('a repeated publish is a no-op returning the same row', async () => {
    const req = await submitted('create', 'faq_items', { fields: { question: 'Q', answer: 'A' } })
    await setStatus(req.id, 'pending', 'approved')
    const first = await publishRequest((await getRequest(req.id))!, 'admin-1')
    const second = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(second.ok).toBe(true)
    expect(second.publishedId).toBe(first.publishedId)
    expect(db.table('faq_items')).toHaveLength(1)
  })
})

describe('failure and retry', () => {
  it('a publish error marks the request failed with the message, then retry succeeds', async () => {
    const req = await submitted('create', 'faq_items', { fields: { question: 'Q', answer: 'A' } })
    await setStatus(req.id, 'pending', 'approved')

    db.rpcHandler = () => ({ data: null, error: { message: 'duplicate key value violates unique constraint' } })
    const failed = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(failed.ok).toBe(false)
    expect(failed.request.status).toBe('failed')
    expect(failed.request.publish_error).toContain('duplicate key')
    expect(db.table('faq_items')).toHaveLength(0)

    db.rpcHandler = (_n, args) => executePublishRpc(db, args)
    const retried = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(retried.ok).toBe(true)
    expect(retried.request.status).toBe('published')
    expect(db.table('faq_items')).toHaveLength(1)
  })
})

describe('changes requested → resubmit', () => {
  it('archives the old payload and bumps the revision', async () => {
    const req = await submitted('create', 'faq_items', { fields: { question: 'Q v1', answer: 'A' } })
    await setStatus(req.id, 'pending', 'changes_requested', { review_note: 'typo in Q' } as never)

    const current = (await getRequest(req.id))!
    await snapshotRevision(current, current.review_note)
    await updatePayload(req.id, { fields: { question: 'Q v2', answer: 'A' } })
    const resubmitted = await setStatus(req.id, 'changes_requested', 'pending', {
      revision: current.revision + 1,
      review_note: null,
    } as never)

    expect(resubmitted.revision).toBe(2)
    expect(resubmitted.review_note).toBeNull()
    const revisions = db.table('ribo_request_revisions')
    expect(revisions).toHaveLength(1)
    expect(revisions[0]).toMatchObject({ revision: 1, change_note: 'typo in Q' })
    expect((revisions[0].payload as Record<string, Record<string, string>>).fields.question).toBe('Q v1')
  })
})

describe('cross-table batch', () => {
  it('publishes every item in one go', async () => {
    db.table('team_members').push({ id: 'm1', name: 'A', role: 'Member', sort_order: 1 })
    const req = await submitted('batch', 'mixed', {
      items: [
        { content_type: 'faq_items', kind: 'create', fields: { question: 'Q', answer: 'A' } },
        { content_type: 'team_members', kind: 'update', target_id: 'm1', fields: { role: 'VP' } },
      ],
    })
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(true)
    expect(db.table('faq_items')).toHaveLength(1)
    expect(db.table('team_members')[0].role).toBe('VP')
  })

  it('is all-or-nothing: one bad item rolls back the rest', async () => {
    const req = await submitted('batch', 'mixed', {
      items: [
        { content_type: 'faq_items', kind: 'create', fields: { question: 'Q', answer: 'A' } },
        { content_type: 'team_members', kind: 'update', target_id: 'ghost', fields: { role: 'VP' } },
      ],
    })
    await setStatus(req.id, 'pending', 'approved')
    const result = await publishRequest((await getRequest(req.id))!, 'admin-1')
    expect(result.ok).toBe(false)
    expect(db.table('faq_items')).toHaveLength(0) // first item rolled back too
    expect(result.request.status).toBe('failed')
  })
})
