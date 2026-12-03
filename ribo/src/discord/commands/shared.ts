import { MessageFlags, type ChatInputCommandInteraction } from 'discord.js'
import { createRequest } from '../../core/requests.js'
import { schemaFor } from '../../core/validation/index.js'
import type { ContentTable } from '../../types.js'
import { draftPanel, openEditModal, submitImmediate } from '../flows.js'
import { fetchRow, snapshotOf } from '../pickers.js'
import type { Ctx } from '../router.js'

/** Delete flow shared by /request-delete and gallery photo deletion. */
export async function startDeleteDraft(
  i: ChatInputCommandInteraction,
  table: ContentTable,
  row: Record<string, unknown>,
): Promise<void> {
  const schema = schemaFor(table)
  const blocked = schema.deleteBlock?.(row)
  if (blocked) {
    await i.reply({ content: `🔒 Can't request that: ${blocked}.`, flags: MessageFlags.Ephemeral })
    return
  }
  const req = await createRequest({
    kind: 'delete',
    contentType: table,
    targetId: String(row.id),
    payload: { input: {}, current: snapshotOf(table, row), meta: { label: schema.rowLabel(row) } },
    requesterId: i.user.id,
    requesterTag: i.user.username,
    guildId: i.guildId ?? '',
  })
  const panel = draftPanel(req)
  await i.reply({ ...panel, flags: MessageFlags.Ephemeral })
}

/** The non-modal actions every content command shares. */
export async function runEntryAction(
  i: ChatInputCommandInteraction,
  ctx: Ctx,
  table: ContentTable,
  action: string,
  entryId: string | null,
  opts: { meta?: Record<string, unknown> } = {},
): Promise<void> {
  const schema = schemaFor(table)
  if (!entryId) {
    await i.reply({ content: `Pick an existing ${schema.label} with the picker option for this action.`, flags: MessageFlags.Ephemeral })
    return
  }
  const row = await fetchRow(table, entryId)
  if (!row) {
    await i.reply({ content: `I can't find that ${schema.label} anymore — it may have been deleted.`, flags: MessageFlags.Ephemeral })
    return
  }
  const label = schema.rowLabel(row)

  switch (action) {
    case 'edit':
      await openEditModal(i, table, row, opts.meta ?? {})
      return

    case 'reorder': {
      const position = i.options.getInteger('position')
      if (!position || position < 1) {
        await i.reply({ content: 'Give the new `position` (1 = first) for a reorder.', flags: MessageFlags.Ephemeral })
        return
      }
      await submitImmediate(i, ctx, {
        kind: 'reorder',
        table,
        targetId: entryId,
        payload: {
          meta: { position, label, ...(table === 'gallery_photos' ? { album_id: row.album_id } : {}) },
        },
      })
      return
    }

    case 'publish':
    case 'unpublish': {
      if (!schema.hasPublished) {
        await i.reply({ content: `${schema.labelPlural} don't have a publish toggle — they're always shown.`, flags: MessageFlags.Ephemeral })
        return
      }
      const desired = action === 'publish'
      if (Boolean(row.published) === desired) {
        await i.reply({ content: `**${label}** is already ${desired ? 'published' : 'hidden'}.`, flags: MessageFlags.Ephemeral })
        return
      }
      await submitImmediate(i, ctx, {
        kind: 'update',
        table,
        targetId: entryId,
        payload: {
          fields: { published: desired },
          current: snapshotOf(table, row),
          meta: { label },
        },
      })
      return
    }

    default:
      await i.reply({ content: `Unknown action \`${action}\`.`, flags: MessageFlags.Ephemeral })
  }
}
