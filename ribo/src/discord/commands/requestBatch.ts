import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js'
import { createRequest, getOpenBatchFor, updatePayload } from '../../core/requests.js'
import { schemaFor } from '../../core/validation/index.js'
import type { BatchItem, ContentTable, RequestRow } from '../../types.js'
import { draftPanel, modalForBatchItem } from '../flows.js'
import { autocompleteEntries, fetchRow, snapshotOf } from '../pickers.js'
import type { CommandModule, Ctx } from '../router.js'

/** Gallery changes carry files and stay out of batches. */
const TYPES: { name: string; value: ContentTable }[] = [
  { name: 'Event', value: 'events' },
  { name: 'Team member', value: 'team_members' },
  { name: 'Testimonial', value: 'testimonials' },
  { name: 'FAQ entry', value: 'faq_items' },
  { name: 'Partner', value: 'partners' },
  { name: 'Linked event', value: 'linked_events' },
  { name: 'Stat', value: 'stats' },
  { name: 'Site link', value: 'site_links' },
]

async function ensureBatch(i: ChatInputCommandInteraction): Promise<RequestRow> {
  const existing = await getOpenBatchFor(i.user.id)
  if (existing) return existing
  return createRequest({
    kind: 'batch',
    contentType: 'mixed',
    payload: { items: [], meta: {} },
    requesterId: i.user.id,
    requesterTag: i.user.username,
    guildId: i.guildId ?? '',
  })
}

async function appendItem(i: ChatInputCommandInteraction, ctx: Ctx, batch: RequestRow, item: BatchItem): Promise<void> {
  const items = [...(((batch.payload.items as BatchItem[]) ?? []))]
  if (items.length >= ctx.config.settings.batch_max_items) {
    await i.reply({
      content: `This batch already has ${items.length} items (the limit) — submit it first.`,
      flags: MessageFlags.Ephemeral,
    })
    return
  }
  items.push(item)
  const updated = await updatePayload(batch.id, { ...batch.payload, items })
  await i.reply({ ...draftPanel(updated), flags: MessageFlags.Ephemeral })
}

export const requestBatch: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-batch')
    .setDescription('Bundle several changes (any mix of content) into one request, approved together')
    .addStringOption((o) =>
      o
        .setName('action')
        .setDescription('What to do with your batch')
        .setRequired(true)
        .addChoices(
          { name: 'Add a change to the batch', value: 'add' },
          { name: 'Show my batch', value: 'show' },
          { name: 'Start a fresh batch', value: 'start' },
        ),
    )
    .addStringOption((o) => o.setName('type').setDescription('Content type of the change (for add)').addChoices(...TYPES))
    .addStringOption((o) =>
      o
        .setName('change')
        .setDescription('What kind of change (for add)')
        .addChoices(
          { name: 'Add new', value: 'add' },
          { name: 'Edit existing', value: 'edit' },
          { name: 'Delete existing', value: 'delete' },
          { name: 'Move (reorder)', value: 'move' },
        ),
    )
    .addStringOption((o) => o.setName('entry').setDescription('Which existing entry (edit/delete/move)').setAutocomplete(true))
    .addIntegerOption((o) => o.setName('position').setDescription('New position, 1 = first (for move)').setMinValue(1))
    .addStringOption((o) => o.setName('dont-click-this').setDescription("Just press Enter — the change's fields are filled in the form that pops up")),
  minTier: 'submitter',
  async run(i, ctx) {
    const action = i.options.getString('action', true)

    if (action === 'start' || action === 'show') {
      const existing = await getOpenBatchFor(i.user.id)
      if (action === 'show' && !existing) {
        await i.reply({ content: 'No open batch — start one with `/request-batch action:add`.', flags: MessageFlags.Ephemeral })
        return
      }
      const batch = existing ?? (await ensureBatch(i))
      await i.reply({ ...draftPanel(batch), flags: MessageFlags.Ephemeral })
      return
    }

    // add
    const table = i.options.getString('type') as ContentTable | null
    const change = i.options.getString('change')
    if (!table || !change) {
      await i.reply({ content: 'For `add`, give both `type` and `change`.', flags: MessageFlags.Ephemeral })
      return
    }
    const schema = schemaFor(table)

    if (change === 'add') {
      const batch = await ensureBatch(i)
      await i.showModal(modalForBatchItem(batch, table, 'create', null, {}))
      return
    }

    const entryId = i.options.getString('entry')
    if (!entryId) {
      await i.reply({ content: `Pick the existing ${schema.label} with the \`entry\` option.`, flags: MessageFlags.Ephemeral })
      return
    }
    const row = await fetchRow(table, entryId)
    if (!row) {
      await i.reply({ content: `I can't find that ${schema.label} anymore.`, flags: MessageFlags.Ephemeral })
      return
    }

    if (change === 'edit') {
      const batch = await ensureBatch(i)
      await i.showModal(modalForBatchItem(batch, table, 'update', String(row.id), row))
      return
    }
    if (change === 'delete') {
      const blocked = schema.deleteBlock?.(row)
      if (blocked) {
        await i.reply({ content: `🔒 Can't add that: ${blocked}.`, flags: MessageFlags.Ephemeral })
        return
      }
      const batch = await ensureBatch(i)
      await appendItem(i, ctx, batch, {
        content_type: table,
        kind: 'delete',
        target_id: String(row.id),
        fields: {},
        current: snapshotOf(table, row),
        meta: { label: schema.rowLabel(row) },
      })
      return
    }
    if (change === 'move') {
      const position = i.options.getInteger('position')
      if (!position) {
        await i.reply({ content: 'Give the new `position` for a move.', flags: MessageFlags.Ephemeral })
        return
      }
      const batch = await ensureBatch(i)
      await appendItem(i, ctx, batch, {
        content_type: table,
        kind: 'reorder',
        target_id: String(row.id),
        fields: {},
        meta: { label: schema.rowLabel(row), position },
      })
      return
    }
    await i.reply({ content: `Unknown change \`${change}\`.`, flags: MessageFlags.Ephemeral })
  },
  async autocomplete(i) {
    const table = i.options.getString('type') as ContentTable | null
    if (!table) {
      await i.respond([]).catch(() => {})
      return
    }
    await autocompleteEntries(i, table)
  },
}
