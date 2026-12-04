import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FakeDb } from '../helpers/fakeDb.js'

/**
 * Executes the whole button system against the fake db: every welcome-card
 * opener, every action chain (profile, events, content, gallery albums and
 * photos), the draft panel, and submission. Every control any handler emits
 * is checked against the component registry, so an unwired button can never
 * ship silently again.
 */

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

vi.mock('../../src/images/intake.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/images/intake.js')>()
  return {
    ...actual,
    stageSingleImage: vi.fn(async (_id: string, table: string) => ({
      bucket: table === 'partners' ? 'photos' : 'people',
      staged: 'staging/x/avatar.webp',
      kind: table === 'partners' ? 'logo' : 'avatar',
      sha256: 'abc',
      ts: 1,
    })),
    stageGalleryPhotos: vi.fn(async (_id: string, atts: Array<{ name: string }>) => ({
      photos: atts.map((a, n) => ({
        staged: { lg: `l${n}`, md: `m${n}`, thumb: `t${n}` },
        alt: '',
        ratio: 1.5,
        width: 1600,
        sha256: `sha-${a.name}`,
      })),
      problems: [],
    })),
  }
})

const { db } = (await import('../../src/supabase/client.js')) as unknown as { db: FakeDb }
const { components } = await import('../../src/discord/components/index.js')
const { decodeId, compactUuid } = await import('../../src/discord/customId.js')
const { getConfig, _resetConfigCache } = await import('../../src/core/config.js')
const { logger } = await import('../../src/logger.js')

const USER = 'user-1'
const MEMBER = randomUUID()
const EVENT = randomUUID()
const ALBUM = randomUUID()
const EMPTY_ALBUM = randomUUID()
const PHOTO = randomUUID()
const TESTIMONIAL = randomUUID()

interface Captured {
  via: 'reply' | 'update' | 'showModal' | 'editReply'
  payload: Record<string, unknown> & { toJSON?(): unknown }
}

interface FakeFile {
  url: string
  size: number
  name: string
}

function fake(
  kind: 'button' | 'select' | 'modal',
  opts: { values?: string[]; fields?: Record<string, string>; files?: FakeFile[] } = {},
) {
  const captured: Captured[] = []
  const grab = (via: Captured['via']) => async (payload: Captured['payload']) => {
    captured.push({ via, payload })
  }
  const uploads = () => {
    if (!opts.files?.length) return null
    const coll = new Map(opts.files.map((f, n) => [String(n), f])) as Map<string, FakeFile> & { first(): FakeFile }
    coll.first = () => opts.files![0]
    return coll
  }
  const i = {
    user: { id: USER, username: 'tester' },
    guildId: 'guild-1',
    client: {},
    values: opts.values ?? [],
    isButton: () => kind === 'button',
    isStringSelectMenu: () => kind === 'select',
    isModalSubmit: () => kind === 'modal',
    isChatInputCommand: () => false,
    isFromMessage: () => true,
    reply: grab('reply'),
    update: grab('update'),
    showModal: grab('showModal'),
    editReply: grab('editReply'),
    deferReply: async () => {},
    deferUpdate: async () => {},
    fields: {
      fields: new Map(Object.entries(opts.fields ?? {})),
      getTextInputValue: (k: string) => opts.fields?.[k] ?? '',
      getUploadedFiles: (_k: string) => uploads(),
    },
  }
  return { i, captured }
}

/** Every custom id a payload carries must decode and have a registered handler. */
function assertRouted(captured: Captured[]): void {
  for (const cap of captured) {
    const ids: string[] = []
    if (cap.via === 'showModal') {
      ids.push((cap.payload.toJSON!() as { custom_id: string }).custom_id)
    } else {
      for (const row of (cap.payload.components as Array<{ toJSON(): unknown }> | undefined) ?? []) {
        const json = row.toJSON() as { components?: Array<{ custom_id?: string }> }
        for (const c of json.components ?? []) if (c.custom_id) ids.push(c.custom_id)
      }
    }
    for (const id of ids) {
      const decoded = decodeId(id)
      expect(decoded, `custom id must decode: ${id}`).not.toBeNull()
      expect(components[`${decoded!.ns}:${decoded!.action}`], `handler registered for ${id}`).toBeDefined()
    }
  }
}

async function press(
  key: string,
  args: string[],
  kind: 'button' | 'select' | 'modal' = 'button',
  opts: { values?: string[]; fields?: Record<string, string>; files?: FakeFile[] } = {},
): Promise<Captured[]> {
  const handler = components[key]
  expect(handler, `handler ${key}`).toBeDefined()
  const { i, captured } = fake(kind, opts)
  const ctx = { tier: 'submitter' as const, config: await getConfig(), log: logger }
  await handler.run(i as never, args, ctx)
  assertRouted(captured)
  return captured
}

const buttonIds = (cap: Captured): string[] =>
  ((cap.payload.components as Array<{ toJSON(): unknown }>) ?? []).flatMap(
    (row) => ((row.toJSON() as { components: Array<{ custom_id?: string }> }).components ?? [])
      .map((c) => c.custom_id)
      .filter((id): id is string => Boolean(id)),
  )

interface ModalChild {
  custom_id: string
  value?: string
  type: number
}

const modalOf = (cap: Captured) => cap.payload.toJSON!() as {
  custom_id: string
  components: Array<{ component?: ModalChild; components?: ModalChild[] }>
}

/** The inner inputs of a modal, whether wrapped in Labels or legacy ActionRows. */
const modalInputs = (cap: Captured): ModalChild[] =>
  modalOf(cap).components.flatMap((row) => (row.component ? [row.component] : (row.components ?? [])))

const requests = () => db.table('ribo_requests')

beforeEach(() => {
  db.tables.clear()
  _resetConfigCache()
  db.table('ribo_config').push({ key: 'settings', value: { max_open_requests_per_user: 99 } })
  db.table('team_members').push({
    id: MEMBER, name: 'Jackson Zhou', role: 'VP Admin', role_group: 'Exec',
    email: null, linkedin_url: null, initials: 'JZ', sort_order: 1, published: true,
  })
  db.table('events').push({
    id: EVENT, name: 'Prof Panel', month: 'MAR', day: '20', year: '2026', tag: 'Panel',
    location: 'NEST', is_current: false, sort_order: 1, published: true,
  })
  db.table('gallery_albums').push(
    { id: ALBUM, title: 'Prof Panel 2026', slug: 'prof-panel-2026', sort_order: 1, published: true },
    { id: EMPTY_ALBUM, title: 'Empty album', slug: 'empty', sort_order: 2, published: true },
  )
  db.table('gallery_photos').push({
    id: PHOTO, album_id: ALBUM, alt: 'crowd', sort_order: 1, published: true,
  })
  db.table('testimonials').push({
    id: TESTIMONIAL, name: 'Alum A', program: 'Biology', photo_url: null, sort_order: 1, published: true,
  })
})

describe('welcome card openers', () => {
  it('every opener replies with controls that are all wired', async () => {
    const profile = await press('pn:m', [])
    expect(buttonIds(profile[0])).toHaveLength(6) // add, edit, move, show, hide, remove

    const events = await press('pn:ev', [])
    expect(buttonIds(events[0])).toHaveLength(7) // + make current

    const gallery = await press('pn:ga', [])
    expect(buttonIds(gallery[0])).toHaveLength(11) // upload + 5 album + 5 photo actions

    const content = await press('pn:ct', []) // type select
    expect(buttonIds(content[0])).toHaveLength(1)

    await press('pn:r', []) // my requests (empty)
    await press('pn:s', []) // suggest modal
    await press('pn:h', []) // help overview
  })
})

describe('profile (team member) actions', () => {
  it('add opens a blank member form', async () => {
    const [cap] = await press('hb:a', ['tm', 'a'])
    expect(modalOf(cap).custom_id).toBe(`1:md:n:tm:c:-:0`)
  })

  it('edit mirrors the command: pick yourself, then fields or photo', async () => {
    const [picker] = await press('hb:a', ['tm', 'e'])
    expect(String(picker.payload.content)).toContain('what changes')

    // Picking yourself forks into the command's two options: form or photo.
    const [choice] = await press('pn:p', [], 'select', { values: [MEMBER] })
    const m32 = compactUuid(MEMBER)
    expect(buttonIds(choice)).toEqual([`1:hb:f:tm:${m32}`, `1:hb:o:tm:${m32}`])

    const [modal] = await press('hb:f', ['tm', m32])
    const json = modalOf(modal)
    expect(json.custom_id).toBe(`1:md:n:tm:u:${m32}:0`)
    expect(modalInputs(modal).map((c) => c.value)).toContain('Jackson Zhou') // prefilled

    const [blank] = await press('pn:p', [], 'select', { values: ['__new'] })
    expect(modalOf(blank).custom_id).toBe(`1:md:n:tm:c:-:0`)
  })

  it('move asks for a position and files a reorder request', async () => {
    await press('hb:a', ['tm', 'm']) // entry select
    const [modal] = await press('hb:k', ['tm', 'm'], 'select', { values: [MEMBER] })
    expect(modalOf(modal).custom_id).toBe(`1:hb:q:tm:${compactUuid(MEMBER)}`)

    await press('hb:q', ['tm', compactUuid(MEMBER)], 'modal', { fields: { position: '2' } })
    const req = requests().find((r) => r.kind === 'reorder')!
    expect(req).toMatchObject({ content_type: 'team_members', target_id: MEMBER, status: 'pending' })
    expect((req.payload as { meta: { position: number } }).meta.position).toBe(2)
  })

  it('show is refused when already shown; hide files the toggle', async () => {
    const [already] = await press('hb:k', ['tm', 'p'], 'select', { values: [MEMBER] })
    expect(String(already.payload.content)).toMatch(/already published/)

    await press('hb:k', ['tm', 'u'], 'select', { values: [MEMBER] })
    const req = requests().find((r) => r.kind === 'update')!
    expect((req.payload as { fields: { published: boolean } }).fields.published).toBe(false)
    expect(req.status).toBe('pending')
  })

  it('remove builds a delete draft and submits it for review', async () => {
    const [panel] = await press('hb:k', ['tm', 'd'], 'select', { values: [MEMBER] })
    const draft = requests().find((r) => r.kind === 'delete')!
    expect(buttonIds(panel)).toContain(`1:sf:sub:${compactUuid(String(draft.id))}`)

    await press('sf:sub', [compactUuid(String(draft.id))])
    expect(requests().find((r) => r.id === draft.id)!.status).toBe('pending')
  })
})

describe('gallery photo actions', () => {
  it('caption: album → photo → pre-filled caption form', async () => {
    const [albums] = await press('hb:pa', ['e'])
    expect(buttonIds(albums)).toContain('1:hb:pb:e')

    const [photos] = await press('hb:pb', ['e'], 'select', { values: [ALBUM] })
    expect(buttonIds(photos)).toContain('1:hb:k:gp:e')

    const [modal] = await press('hb:k', ['gp', 'e'], 'select', { values: [PHOTO] })
    const json = modalOf(modal)
    expect(json.custom_id).toBe(`1:md:n:gp:u:${compactUuid(PHOTO)}:0`)
    expect(modalInputs(modal)[0].value).toBe('crowd')
  })

  it('an empty album says so instead of offering photos', async () => {
    const [cap] = await press('hb:pb', ['d'], 'select', { values: [EMPTY_ALBUM] })
    expect(String(cap.payload.content)).toMatch(/no photos/)
  })

  it('move photo files a reorder scoped to its album', async () => {
    await press('hb:k', ['gp', 'm'], 'select', { values: [PHOTO] }) // position modal
    await press('hb:q', ['gp', compactUuid(PHOTO)], 'modal', { fields: { position: '1' } })
    const req = requests().find((r) => r.kind === 'reorder')!
    const meta = (req.payload as { meta: { album_id: string } }).meta
    expect(meta.album_id).toBe(ALBUM)
    expect(req.status).toBe('pending')
  })

  it('hide photo files the publish toggle', async () => {
    await press('hb:k', ['gp', 'u'], 'select', { values: [PHOTO] })
    const req = requests().find((r) => r.kind === 'update')!
    expect((req.payload as { fields: { published: boolean } }).fields.published).toBe(false)
  })

  it('remove photo: delete draft → submit → pending review', async () => {
    const [panel] = await press('hb:k', ['gp', 'd'], 'select', { values: [PHOTO] })
    const draft = requests().find((r) => r.kind === 'delete')!
    expect(draft.content_type).toBe('gallery_photos')
    expect(buttonIds(panel)).toContain(`1:sf:sub:${compactUuid(String(draft.id))}`)

    await press('sf:sub', [compactUuid(String(draft.id))])
    expect(requests().find((r) => r.id === draft.id)!.status).toBe('pending')
  })

  it('remove album goes through the shared delete flow', async () => {
    await press('hb:a', ['ga', 'd']) // entry select
    await press('hb:k', ['ga', 'd'], 'select', { values: [ALBUM] })
    const draft = requests().find((r) => r.kind === 'delete')!
    expect(draft.content_type).toBe('gallery_albums')
  })
})

describe('photo uploads via buttons', () => {
  const FILES: FakeFile[] = [
    { url: 'https://cdn.test/a.jpg', size: 1000, name: 'a.jpg' },
    { url: 'https://cdn.test/b.jpg', size: 2000, name: 'b.jpg' },
  ]

  it('gallery upload into an existing album', async () => {
    const [picker] = await press('hb:up', [])
    expect(buttonIds(picker)).toContain('1:hb:us')

    const [modal] = await press('hb:us', [], 'select', { values: [ALBUM] })
    expect(modalOf(modal).custom_id).toBe(`1:md:gu:${compactUuid(ALBUM)}`)

    const [panel] = await press('md:gu', [compactUuid(ALBUM)], 'modal', { files: FILES })
    expect(panel.via).toBe('editReply')
    const req = requests().find((r) => r.content_type === 'gallery_photos')!
    expect(req).toMatchObject({ kind: 'create', target_id: ALBUM, status: 'draft' })
    expect((req.payload as { photos: unknown[] }).photos).toHaveLength(2)
    expect(buttonIds(panel).some((id) => id.startsWith('1:sf:cap:'))).toBe(true) // captions offered

    await press('sf:sub', [compactUuid(String(req.id))])
    expect(requests().find((r) => r.id === req.id)!.status).toBe('pending')
  })

  it('gallery upload into a brand-new album', async () => {
    const [modal] = await press('hb:us', [], 'select', { values: ['-'] })
    expect(modalOf(modal).custom_id).toBe('1:md:gu:-')

    await press('md:gu', ['-'], 'modal', { fields: { title: 'Launch Night' }, files: FILES })
    const req = requests().find((r) => r.content_type === 'gallery_albums')!
    expect((req.payload as { fields: { title: string } }).fields.title).toBe('Launch Night')
    expect((req.payload as { photos: unknown[] }).photos).toHaveLength(2)
  })

  it('a duplicate album title is refused before anything is staged', async () => {
    const [refusal] = await press('md:gu', ['-'], 'modal', { fields: { title: 'Prof Panel 2026' }, files: FILES })
    expect(refusal.via).toBe('reply')
    expect(String(refusal.payload.content)).toMatch(/already exists/)
    expect(requests()).toHaveLength(0)
  })

  it('the photo choice files a photo-only request, like the command photo option', async () => {
    const m32 = compactUuid(MEMBER)
    const [modal] = await press('hb:o', ['tm', m32])
    expect(modalOf(modal).custom_id).toBe(`1:md:po:tm:${m32}`)

    const [panel] = await press('md:po', ['tm', m32], 'modal', { files: [FILES[0]] })
    expect(panel.via).toBe('editReply') // attachment present → deferred, then panel
    const draft = requests().find((r) => r.content_type === 'team_members' && r.status === 'draft')!
    expect(draft).toMatchObject({ kind: 'update', target_id: MEMBER })
    expect((draft.payload as { upload: { staged: string } }).upload.staged).toBe('staging/x/avatar.webp')
    expect(buttonIds(panel)).toContain(`1:sf:pg:${compactUuid(String(draft.id))}:0`) // fields still reachable

    await press('sf:sub', [compactUuid(String(draft.id))])
    expect(requests().find((r) => r.id === draft.id)!.status).toBe('pending') // photo alone is a valid change
  })

  it('a testimonial edit gets the same fields-or-photo fork', async () => {
    const [choice] = await press('hb:k', ['ts', 'e'], 'select', { values: [TESTIMONIAL] })
    const t32 = compactUuid(TESTIMONIAL)
    expect(buttonIds(choice)).toEqual([`1:hb:f:ts:${t32}`, `1:hb:o:ts:${t32}`])
    const [modal] = await press('hb:f', ['ts', t32])
    expect(modalOf(modal).custom_id).toBe(`1:md:n:ts:u:${t32}:0`)
  })

  it('an event edit opens the form directly — events have no image option', async () => {
    const [modal] = await press('hb:k', ['ev', 'e'], 'select', { values: [EVENT] })
    expect(modalOf(modal).custom_id).toBe(`1:md:n:ev:u:${compactUuid(EVENT)}:0`)
  })

  it('profile photo: draft panel button → file modal → staged upload → submit', async () => {
    // Start an edit draft from the picker, changing only the email.
    const [panel] = await press('md:n', ['tm', 'u', compactUuid(MEMBER), '0'], 'modal', {
      fields: { email: 'jz@ubcpss.ca' },
    })
    const draft = requests().find((r) => r.content_type === 'team_members' && r.status === 'draft')!
    const id32 = compactUuid(String(draft.id))
    expect(buttonIds(panel)).toContain(`1:sf:ph:${id32}`)

    const [modal] = await press('sf:ph', [id32])
    expect(modalOf(modal).custom_id).toBe(`1:md:up:${id32}`)

    const [updated] = await press('md:up', [id32], 'modal', { files: [FILES[0]] })
    expect(updated.via).toBe('editReply')
    const after = requests().find((r) => r.id === draft.id)!
    expect((after.payload as { upload: { staged: string } }).upload.staged).toBe('staging/x/avatar.webp')

    await press('sf:sub', [id32])
    expect(requests().find((r) => r.id === draft.id)!.status).toBe('pending')
  })
})

describe('event add via buttons', () => {
  it('form → later page → current toggle → submit, all executed', async () => {
    const [modal] = await press('hb:a', ['ev', 'a'])
    expect(modalOf(modal).custom_id).toBe('1:md:n:ev:c:-:0')

    // Page 1 submitted: draft panel appears with colour select + current toggle.
    const [panel] = await press('md:n', ['ev', 'c', '-', '0'], 'modal', {
      fields: { date: 'MAR 20 2026', name: 'Launch Night', tag: 'Social', location: 'NEST 2314', time: '7:00 PM' },
    })
    const draft = requests().find((r) => r.content_type === 'events' && r.status === 'draft')!
    const id32 = compactUuid(String(draft.id))
    const panelIds = buttonIds(panel)
    expect(panelIds).toContain(`1:sf:col:${id32}`) // tag colour
    expect(panelIds).toContain(`1:sf:cur:${id32}`) // make-current toggle
    expect(panelIds).toContain(`1:sf:pg:${id32}:1`) // more fields (page 2)

    // "Fix text fields" beyond page 1: open page 2 and add speakers.
    const [page2] = await press('sf:pg', [id32, '1'])
    expect(modalOf(page2).custom_id).toBe(`1:md:p:${id32}:1`)
    await press('md:p', [id32, '1'], 'modal', { fields: { speakers: 'Dr. A, Dr. B' } })

    // Toggle "current event" on.
    const [toggled] = await press('sf:cur', [id32])
    const meta = (requests().find((r) => r.id === draft.id)!.payload as { meta: Record<string, unknown> }).meta
    expect(meta.set_current_on_create).toBe(true)
    expect(buttonIds(toggled)).toContain(`1:sf:cur:${id32}`)

    // Submit: pending, with is_current carried into the fields.
    await press('sf:sub', [id32])
    const submitted = requests().find((r) => r.id === draft.id)!
    expect(submitted.status).toBe('pending')
    const fields = (submitted.payload as { fields: Record<string, unknown> }).fields
    expect(fields.is_current).toBe(true)
    expect(fields.speakers).toEqual(['Dr. A', 'Dr. B'])
  })

  it('make current files a set_current request', async () => {
    await press('hb:k', ['ev', 'c'], 'select', { values: [EVENT] })
    const req = requests().find((r) => r.kind === 'set_current')!
    expect(req).toMatchObject({ target_id: EVENT, status: 'pending' })
  })
})

describe('site content', () => {
  it('type picker routes into the shared action menu', async () => {
    const [menu] = await press('hb:t', [], 'select', { values: ['ts'] })
    expect(buttonIds(menu)).toHaveLength(6)
    const [modal] = await press('hb:a', ['ts', 'a'])
    expect(modalOf(modal).custom_id).toBe('1:md:n:ts:c:-:0')
  })
})
