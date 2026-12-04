import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js'
import { audit } from '../core/audit.js'
import { getConfig } from '../core/config.js'
import { ImageError } from '../images/download.js'
import { stageGalleryPhotos, stageSingleImage, type AttachmentRef, type StagedGalleryPhoto } from '../images/intake.js'
import { countOpenFor, createRequest, updatePayload, setStatus } from '../core/requests.js'
import { ValidationError, schemaFor, type ContentSchema, type FormField } from '../core/validation/index.js'
import type { BatchItem, ContentTable, RequestKind, RequestRow } from '../types.js'
import { CONTENT_CODES, compactUuid, contentFromCode, encodeId } from './customId.js'
import { displayId, requestEmbed, noteEmbed, VOICE } from './embeds.js'
import { postReviewCard } from './review.js'
import type { Ctx } from './router.js'

export const PAGE_SIZE = 5

export function pagesFor(schema: ContentSchema): FormField[][] {
  const pages: FormField[][] = []
  for (let i = 0; i < schema.formFields.length; i += PAGE_SIZE) {
    pages.push(schema.formFields.slice(i, i + PAGE_SIZE))
  }
  return pages
}

/* ------------------------------------------------------------------ meta stash
 * Command options that must survive until the first modal submit (e.g. an
 * attached photo's URL, or current:true). Held in memory for minutes only;
 * a restart in that window just means re-running the command. */
const pendingMeta = new Map<string, { at: number; meta: Record<string, unknown> }>()
const META_TTL = 15 * 60_000

export function stashMeta(userId: string, table: ContentTable, meta: Record<string, unknown>): void {
  pendingMeta.set(`${userId}:${table}`, { at: Date.now(), meta })
}

export function popMeta(userId: string, table: ContentTable): Record<string, unknown> {
  const key = `${userId}:${table}`
  const hit = pendingMeta.get(key)
  pendingMeta.delete(key)
  if (!hit || Date.now() - hit.at > META_TTL) return {}
  return hit.meta
}

/* ------------------------------------------------------------------ modals */

function modalFor(id: string, title: string, fields: FormField[], values: Record<string, string>): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(id).setTitle(title.slice(0, 45))
  for (const f of fields) {
    const label = new LabelBuilder().setLabel(f.label.slice(0, 45))
    const input = new TextInputBuilder()
      .setCustomId(f.key)
      .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(f.required)
    if (f.placeholder) input.setPlaceholder(f.placeholder.slice(0, 100))
    if (f.maxLength) input.setMaxLength(f.maxLength)
    const v = values[f.key]
    if (v) input.setValue(v.slice(0, f.maxLength ?? 4000))
    label.setTextInputComponent(input)
    modal.addLabelComponents(label)
  }
  return modal
}

export function prefillFromRow(fields: FormField[], row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of fields) {
    const v = f.fromRow ? f.fromRow(row) : row[f.key]
    if (v !== null && v !== undefined && v !== '') out[f.key] = String(v)
  }
  return out
}

/** Open the first form page for a brand-new entry. */
export async function openCreateModal(
  i: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction,
  table: ContentTable,
  meta: Record<string, unknown> = {},
): Promise<void> {
  if (Object.keys(meta).length) stashMeta(i.user.id, table, meta)
  const schema = schemaFor(table)
  const page = pagesFor(schema)[0]
  const id = encodeId('md', 'n', CONTENT_CODES[table], 'c', '-', 0)
  await i.showModal(modalFor(id, `New ${schema.label}`, page, {}))
}

/** Open the first form page pre-filled with today's values. */
export async function openEditModal(
  i: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction,
  table: ContentTable,
  row: Record<string, unknown>,
  meta: Record<string, unknown> = {},
): Promise<void> {
  if (Object.keys(meta).length) stashMeta(i.user.id, table, meta)
  const schema = schemaFor(table)
  const page = pagesFor(schema)[0]
  const id = encodeId('md', 'n', CONTENT_CODES[table], 'u', compactUuid(String(row.id)), 0)
  await i.showModal(modalFor(id, `Edit ${schema.label} — ${schema.rowLabel(row)}`, page, prefillFromRow(page, row)))
}

/** A later page, or re-editing one, from a draft panel button. */
export async function openPageModal(i: ButtonInteraction, req: RequestRow, pageIdx: number): Promise<void> {
  const schema = schemaFor(req.content_type as ContentTable)
  const pages = pagesFor(schema)
  const page = pages[pageIdx]
  if (!page) throw new Error(`no page ${pageIdx} for ${req.content_type}`)
  const input = (req.payload.input as Record<string, string>) ?? {}
  const current = (req.payload.current as Record<string, unknown>) ?? {}
  const values = { ...prefillFromRow(page, current), ...input }
  const id = encodeId('md', 'p', compactUuid(req.id), pageIdx)
  await i.showModal(modalFor(id, `${displayId(req)} — page ${pageIdx + 1}`, page, values))
}

/** One modal collects a batch item's page-1 fields (deeper edits: single request). */
export function modalForBatchItem(
  batch: RequestRow,
  table: ContentTable,
  kind: 'create' | 'update',
  targetId: string | null,
  row: Record<string, unknown>,
): ModalBuilder {
  const schema = schemaFor(table)
  const page = pagesFor(schema)[0]
  const id = encodeId(
    'md',
    'bi',
    compactUuid(batch.id),
    CONTENT_CODES[table],
    kind === 'update' ? 'u' : 'c',
    targetId ? compactUuid(targetId) : '-',
  )
  const title = kind === 'update' ? `Batch: edit ${schema.rowLabel(row)}` : `Batch: new ${schema.label}`
  return modalFor(id, title, page, kind === 'update' ? prefillFromRow(page, row) : {})
}

/** Caption editor: one modal page covers 5 photos. */
export async function openCaptionModal(i: ButtonInteraction, req: RequestRow, page: number): Promise<void> {
  const photos = (req.payload.photos as StagedGalleryPhoto[] | undefined) ?? []
  const from = page * PAGE_SIZE
  const modal = new ModalBuilder()
    .setCustomId(encodeId('md', 'cap', compactUuid(req.id), page))
    .setTitle(`Captions — photos ${from + 1}–${Math.min(photos.length, from + PAGE_SIZE)}`.slice(0, 45))
  for (let k = 0; k < PAGE_SIZE; k++) {
    const idx = from + k
    if (idx >= photos.length) break
    const input = new TextInputBuilder()
      .setCustomId(`p${k}`)
      .setLabel(`Photo ${idx + 1} caption`)
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(200)
    if (photos[idx].alt) input.setValue(photos[idx].alt.slice(0, 200))
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input))
  }
  await i.showModal(modal)
}

/** Tables whose rows carry one image, addable straight from the draft panel. */
export const IMAGE_WORD: Partial<Record<ContentTable, string>> = {
  team_members: 'photo',
  partners: 'logo',
  testimonials: 'photo',
}

const IMAGE_COLUMN: Partial<Record<ContentTable, string>> = {
  team_members: 'photo_url',
  partners: 'logo_url',
  testimonials: 'photo_url',
}

/**
 * The button mirror of the command's separate `photo`/`image` option: after
 * the entry is picked, choose what changes — the fields, or the image. Both
 * roads end on the same draft panel, where the other one stays available.
 */
export async function editChoiceReply(
  i: ButtonInteraction | StringSelectMenuInteraction,
  table: ContentTable,
  row: Record<string, unknown>,
): Promise<void> {
  const word = IMAGE_WORD[table] ?? 'photo'
  const hasImage = Boolean(row[IMAGE_COLUMN[table] ?? 'photo_url'])
  const ct = CONTENT_CODES[table]
  const id32 = compactUuid(String(row.id))
  const buttons = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(encodeId('hb', 'f', ct, id32)).setEmoji('✏️').setLabel('Edit fields').setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(encodeId('hb', 'o', ct, id32))
      .setEmoji('📷')
      .setLabel(hasImage ? `Replace ${word}` : `Add ${word}`)
      .setStyle(ButtonStyle.Secondary),
  )
  const payload = {
    content: `**${schemaFor(table).rowLabel(row)}** — what should change?\n(You can do both: each ends on a draft panel that offers the other.)`,
    components: [buttons],
  }
  if (i.isStringSelectMenu()) await i.update(payload)
  else await i.reply({ ...payload, flags: MessageFlags.Ephemeral })
}

/** The image half of that choice: one file field, nothing else to type. */
export function photoOnlyModal(table: ContentTable, row: Record<string, unknown>): ModalBuilder {
  const word = IMAGE_WORD[table] ?? 'photo'
  const hasImage = Boolean(row[IMAGE_COLUMN[table] ?? 'photo_url'])
  return new ModalBuilder()
    .setCustomId(encodeId('md', 'po', CONTENT_CODES[table], compactUuid(String(row.id))))
    .setTitle(`${hasImage ? 'Replace' : 'Add'} ${word} — ${schemaFor(table).rowLabel(row)}`.slice(0, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(`The ${word} (JPEG/PNG/WebP)`)
        .setDescription(word === 'logo' ? 'Shown on the partners strip.' : 'A square crop works best.')
        .setFileUploadComponent(
          new FileUploadBuilder().setCustomId('photo').setMaxValues(1).setFileTypes('image').setRequired(true),
        ),
    )
}

/** One-field modal: upload or replace the entry's single image. */
export async function openSinglePhotoModal(i: ButtonInteraction, req: RequestRow): Promise<void> {
  const word = IMAGE_WORD[req.content_type as ContentTable] ?? 'photo'
  const modal = new ModalBuilder()
    .setCustomId(encodeId('md', 'up', compactUuid(req.id)))
    .setTitle(`${req.payload.upload ? 'Replace' : 'Add'} ${word} — ${displayId(req)}`.slice(0, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(`The ${word} (JPEG/PNG/WebP)`)
        .setDescription(word === 'logo' ? 'Shown on the partners strip.' : 'A square crop works best.')
        .setFileUploadComponent(
          new FileUploadBuilder().setCustomId('photo').setMinValues(1).setMaxValues(1).setFileTypes('image').setRequired(true),
        ),
    )
  await i.showModal(modal)
}

/** Upload modal for the gallery: photos plus, for a new album, its title. */
export function galleryUploadModal(album: { id: string; title: string } | null, maxPhotos: number): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(encodeId('md', 'gu', album ? compactUuid(album.id) : '-'))
    .setTitle(`Upload photos — ${album ? album.title : 'new album'}`.slice(0, 45))
  if (!album) {
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel('New album title')
        .setDescription('Becomes the album page and its web address.')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('title').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true),
        ),
    )
  }
  modal.addLabelComponents(
    new LabelBuilder()
      .setLabel(`Photos (up to ${maxPhotos})`)
      .setDescription('JPEG/PNG/WebP — captions come after, on the draft panel.')
      .setFileUploadComponent(
        new FileUploadBuilder()
          .setCustomId('photos')
          .setMinValues(1)
          .setMaxValues(Math.min(maxPhotos, 10))
          .setFileTypes('image')
          .setRequired(true),
      ),
  )
  return modal
}

/**
 * Create the gallery upload draft and stage its photos; the interaction must
 * already be deferred (staging downloads and resizes, which takes seconds).
 * Shared by /request-gallery action:upload and the button-menu upload modal.
 */
export async function startGalleryUploadDraft(
  i: ChatInputCommandInteraction | ModalSubmitInteraction,
  args: {
    newAlbumTitle: string | null
    album: Record<string, unknown> | null
    refs: AttachmentRef[]
    maxUploadMb: number
  },
): Promise<void> {
  const { newAlbumTitle, album, refs } = args
  const req = await createRequest({
    kind: 'create',
    contentType: newAlbumTitle ? 'gallery_albums' : 'gallery_photos',
    targetId: album ? String(album.id) : null,
    payload: {
      input: newAlbumTitle ? { title: newAlbumTitle } : {},
      meta: { label: newAlbumTitle ?? String(album!.title) },
      photos_ts: Date.now(),
    },
    requesterId: i.user.id,
    requesterTag: i.user.username,
    guildId: i.guildId ?? '',
  })

  const { photos, problems } = await stageGalleryPhotos(req.id, refs, args.maxUploadMb)
  req.payload = { ...req.payload, photos, meta: { ...(req.payload.meta as object), photo_problems: problems } }
  if (newAlbumTitle) {
    // best-effort parse so the panel previews album fields
    try {
      req.payload.fields = schemaFor('gallery_albums').parse({ title: newAlbumTitle }, 'create')
    } catch {
      /* shown as problems at submit */
    }
  }
  const updated = await updatePayload(req.id, req.payload)
  await i.editReply(draftPanel(updated))
}

/** Page-1 modal for a resubmission, prefilled with the previous answers. */
export function modalPage0ForResubmit(req: RequestRow): ModalBuilder {
  const schema = schemaFor(req.content_type as ContentTable)
  const page = pagesFor(schema)[0]
  const input = (req.payload.input as Record<string, string>) ?? {}
  const current = (req.payload.current as Record<string, unknown>) ?? {}
  const values = { ...prefillFromRow(page, current), ...input }
  return modalFor(encodeId('md', 'r', compactUuid(req.id)), `Revise ${displayId(req)}`, page, values)
}

export function collectModalInput(i: ModalSubmitInteraction, fields: FormField[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of fields) {
    if (i.fields.fields.has(f.key)) out[f.key] = i.fields.getTextInputValue(f.key)
  }
  return out
}

/* ------------------------------------------------------------------ draft panel */

/** Best-effort parse after every change, so the panel previews live values. */
export function reparse(req: RequestRow): RequestRow {
  if (req.kind === 'delete' || req.kind === 'batch') return req
  const schema = schemaFor(req.content_type as ContentTable)
  const input = (req.payload.input as Record<string, string>) ?? {}
  const meta = { ...((req.payload.meta as Record<string, unknown>) ?? {}) }
  try {
    const fields = schema.parse(input, req.kind === 'create' ? 'create' : 'update')
    delete meta.problems
    req.payload = { ...req.payload, fields, meta }
  } catch (err) {
    if (err instanceof ValidationError) {
      req.payload = { ...req.payload, meta: { ...meta, problems: err.problems } }
    } else throw err
  }
  return req
}

export function draftPanel(req: RequestRow): {
  embeds: ReturnType<typeof requestEmbed>[]
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[]
} {
  const isBatch = req.kind === 'batch'
  const pages = isBatch ? [] : pagesFor(schemaFor(req.content_type as ContentTable))
  const id32 = compactUuid(req.id)
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = []

  if (req.content_type === 'events') {
    const input = (req.payload.input as Record<string, string>) ?? {}
    const picked = input.tag_color ?? 'teal'
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(encodeId('sf', 'col', id32))
          .setPlaceholder(`Tag color: ${picked}`)
          .addOptions(
            { label: 'Blue', value: 'blue', default: picked === 'blue' },
            { label: 'Teal', value: 'teal', default: picked === 'teal' },
            { label: 'Gold', value: 'gold', default: picked === 'gold' },
          ),
      ),
    )
  }

  if (req.content_type === 'events' && req.kind === 'create') {
    const curOn = ((req.payload.meta as Record<string, unknown>) ?? {}).set_current_on_create === true
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(encodeId('sf', 'cur', id32))
          .setLabel(curOn ? 'Will become the current event — click to undo' : 'Make it the current event (banner)')
          .setEmoji('📌')
          .setStyle(curOn ? ButtonStyle.Primary : ButtonStyle.Secondary),
      ),
    )
  }

  const photos = (req.payload.photos as StagedGalleryPhoto[] | undefined) ?? []
  if (photos.length > 0) {
    const captionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>()
    for (let page = 0; page * PAGE_SIZE < photos.length && page < 5; page++) {
      const from = page * PAGE_SIZE + 1
      const to = Math.min(photos.length, from + PAGE_SIZE - 1)
      captionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(encodeId('sf', 'cap', id32, page))
          .setLabel(photos.length <= PAGE_SIZE ? 'Add captions' : `Captions ${from}–${to}`)
          .setStyle(ButtonStyle.Secondary),
      )
    }
    rows.push(captionRow)
  }

  const buttons = new ActionRowBuilder<MessageActionRowComponentBuilder>()
  if (isBatch && ((req.payload.items as unknown[]) ?? []).length > 0) {
    buttons.addComponents(
      new ButtonBuilder().setCustomId(encodeId('sf', 'brm', id32)).setLabel('Remove last item').setStyle(ButtonStyle.Secondary),
    )
  }
  if ((req.kind === 'create' || req.kind === 'update') && IMAGE_WORD[req.content_type as ContentTable]) {
    const word = IMAGE_WORD[req.content_type as ContentTable]
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId(encodeId('sf', 'ph', id32))
        .setLabel(req.payload.upload ? `Replace ${word}` : `Add ${word}`)
        .setEmoji('📷')
        .setStyle(ButtonStyle.Secondary),
    )
  }
  if ((req.kind === 'create' || req.kind === 'update') && !(req.content_type === 'gallery_photos')) {
    pages.forEach((_page, idx) => {
      if (pages.length === 1 && idx === 0) return // single page: button added below instead
      buttons.addComponents(
        new ButtonBuilder()
          .setCustomId(encodeId('sf', 'pg', id32, idx))
          .setLabel(idx === 0 ? 'Edit form' : `More fields (page ${idx + 1})`)
          .setStyle(ButtonStyle.Secondary),
      )
    })
    if (pages.length === 1) {
      buttons.addComponents(
        new ButtonBuilder().setCustomId(encodeId('sf', 'pg', id32, 0)).setLabel('Edit form').setStyle(ButtonStyle.Secondary),
      )
    }
  }
  buttons.addComponents(
    new ButtonBuilder().setCustomId(encodeId('sf', 'sub', id32)).setLabel('Submit request').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(encodeId('rq', 'cx', id32)).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  )
  rows.push(buttons)

  const embed = requestEmbed(req)
  const metaBag = (req.payload.meta as Record<string, unknown>) ?? {}
  const problems = [...(((metaBag.problems as string[]) ?? []))]
  if (typeof metaBag.image_problem === 'string') problems.push(metaBag.image_problem)
  if (Array.isArray(metaBag.photo_problems)) problems.push(...(metaBag.photo_problems as string[]))
  if (problems.length) {
    embed.addFields({ name: 'Still needed before submitting', value: problems.map((p) => `• ${p}`).join('\n').slice(0, 1024) })
  }
  return { embeds: [embed], components: rows }
}

/* ------------------------------------------------------------------ submission */

async function quotaProblem(userId: string): Promise<string | null> {
  const config = await getConfig()
  const open = await countOpenFor(userId)
  if (open >= config.settings.max_open_requests_per_user) {
    return `you already have ${open} open requests (limit ${config.settings.max_open_requests_per_user}) — wait for reviews or cancel one with /my-requests`
  }
  return null
}

/** Validate a draft fully and hand it to the reviewers. */
export async function submitDraft(
  i: ButtonInteraction,
  req: RequestRow,
  ctx: Ctx,
): Promise<void> {
  if (req.requester_discord_id !== i.user.id) {
    await i.reply({ content: 'Only the requester can submit this draft.', flags: MessageFlags.Ephemeral })
    return
  }
  if (req.status !== 'draft') {
    await i.reply({ content: 'This draft was already submitted.', flags: MessageFlags.Ephemeral })
    return
  }
  const schema = req.kind === 'batch' ? null : schemaFor(req.content_type as ContentTable)
  const input = (req.payload.input as Record<string, string>) ?? {}
  const current = (req.payload.current as Record<string, unknown>) ?? {}
  const meta = { ...((req.payload.meta as Record<string, unknown>) ?? {}) }

  const hasUpload = Boolean(req.payload.upload)
  const hasPhotos = Array.isArray(req.payload.photos) && (req.payload.photos as unknown[]).length > 0
  const problems: string[] = []
  let fields: Record<string, unknown> = {}
  if (req.kind === 'batch') {
    const items = (req.payload.items as BatchItem[]) ?? []
    const config = await getConfig()
    if (items.length === 0) problems.push('the batch is empty — add changes with `/request-batch action:add` first')
    else if (items.length > config.settings.batch_max_items) {
      problems.push(`too many items (${items.length}) — the limit is ${config.settings.batch_max_items}`)
    }
  } else if (req.kind === 'delete') {
    const block = schema!.deleteBlock?.(current)
    if (block) problems.push(block)
  } else if (req.content_type === 'gallery_photos' && req.kind === 'create') {
    if (!hasPhotos) problems.push('no photos made it through processing — cancel and try again')
  } else {
    try {
      fields = schema!.parse(input, req.kind === 'create' ? 'create' : 'update')
    } catch (err) {
      if (err instanceof ValidationError) problems.push(...err.problems)
      else throw err
    }
  }
  if (typeof meta.image_problem === 'string') problems.push(meta.image_problem)

  if (req.kind === 'update' && problems.length === 0) {
    for (const key of Object.keys(fields)) {
      if (key in current && JSON.stringify(fields[key]) === JSON.stringify(current[key])) delete fields[key]
    }
    if (Object.keys(fields).length === 0 && !hasUpload) {
      problems.push('nothing changed yet — edit at least one field')
    }
  }
  if (meta.set_current_on_create === true) fields.is_current = true

  if (problems.length === 0 && schema?.submitCheck) {
    problems.push(...(await schema.submitCheck(fields, req.target_id)))
  }
  if (problems.length === 0) {
    const quota = await quotaProblem(i.user.id)
    if (quota) problems.push(quota)
  }

  if (problems.length > 0) {
    req.payload = { ...req.payload, meta: { ...meta, problems } }
    await updatePayload(req.id, req.payload)
    const panel = draftPanel(req)
    await i.update(panel)
    return
  }

  delete meta.problems
  req.payload = { ...req.payload, fields, meta }
  await updatePayload(req.id, req.payload)
  const submitted = await setStatus(req.id, 'draft', 'pending')
  await postReviewCard(i.client, submitted)
  await audit('request.submit', { actor: i.user.id, requestId: req.id, details: { kind: req.kind, content_type: req.content_type } })
  await i.update({
    embeds: [noteEmbed(`Request ${displayId(submitted)} submitted`, VOICE.received(displayId(submitted)), 'pending')],
    components: [],
  })
  ctx.log.info({ request: req.id }, 'submitted')
}

/**
 * Requests with nothing to type (reorder, publish toggle, set-current,
 * delete confirmations arrive via a draft panel instead): born pending,
 * review card posted immediately.
 */
export async function submitImmediate(
  i: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
  ctx: Ctx,
  args: {
    kind: RequestKind
    table: ContentTable
    targetId: string | null
    payload: Record<string, unknown>
  },
): Promise<void> {
  const quota = await quotaProblem(i.user.id)
  if (quota) {
    await i.reply({ content: `⚠️ ${quota}`, flags: MessageFlags.Ephemeral })
    return
  }
  const req = await createRequest({
    kind: args.kind,
    contentType: args.table,
    targetId: args.targetId,
    payload: args.payload,
    requesterId: i.user.id,
    requesterTag: i.user.username,
    guildId: i.guildId ?? '',
    status: 'pending',
  })
  await postReviewCard(i.client, req)
  await audit('request.submit', { actor: i.user.id, requestId: req.id, details: { kind: req.kind, content_type: req.content_type } })
  await i.reply({
    embeds: [noteEmbed(`Request ${displayId(req)} submitted`, VOICE.received(displayId(req)), 'pending')],
    flags: MessageFlags.Ephemeral,
  })
  ctx.log.info({ request: req.id }, 'submitted (immediate)')
}

/** Shared by md:n submits — create the draft row and show the panel. */
export async function createDraftFromModal(
  i: ModalSubmitInteraction,
  args: {
    table: ContentTable
    kind: 'create' | 'update' | 'delete'
    targetId: string | null
    input: Record<string, string>
    current: Record<string, unknown> | null
    label: string | null
    /** Image uploaded in the form itself; wins over a stashed command option. */
    attachment?: AttachmentRef | null
  },
): Promise<void> {
  const meta = popMeta(i.user.id, args.table)
  if (args.label) meta.label = args.label
  const attachment = args.attachment ?? (meta.attachment as AttachmentRef | undefined)
  delete meta.attachment
  const payload: Record<string, unknown> = { input: args.input, meta }
  if (args.current) payload.current = args.current

  // Image processing takes seconds; ack first when one is attached.
  if (attachment) await i.deferReply({ flags: MessageFlags.Ephemeral })

  let req = await createRequest({
    kind: args.kind,
    contentType: args.table,
    targetId: args.targetId,
    payload,
    requesterId: i.user.id,
    requesterTag: i.user.username,
    guildId: i.guildId ?? '',
  })

  if (attachment) {
    const config = await getConfig()
    try {
      req.payload.upload = await stageSingleImage(req.id, args.table, attachment, config.settings.max_upload_mb)
    } catch (err) {
      if (err instanceof ImageError) {
        meta.image_problem = `attachment rejected: ${err.message}`
        req.payload = { ...req.payload, meta }
      } else throw err
    }
  }

  req = reparse(req)
  req = await updatePayload(req.id, req.payload)
  const panel = draftPanel(req)
  if (attachment) await i.editReply(panel)
  else await i.reply({ ...panel, flags: MessageFlags.Ephemeral })
}

export function tableFromCode(code: string): ContentTable {
  const ct = contentFromCode(code)
  if (!ct || ct === 'mixed') throw new Error(`bad content code ${code}`)
  return ct
}
