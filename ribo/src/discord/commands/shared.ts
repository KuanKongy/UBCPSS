import {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js'
import { createRequest } from '../../core/requests.js'
import { schemaFor } from '../../core/validation/index.js'
import { db, must } from '../../supabase/client.js'
import type { ContentTable } from '../../types.js'
import { encodeId } from '../customId.js'
import { draftPanel, openEditModal, submitImmediate } from '../flows.js'
import { fetchRow, snapshotOf } from '../pickers.js'
import type { Ctx } from '../router.js'

export const NEW_MEMBER = '__new'

/** "Which one is you?" — the guided profile picker, shared by the welcome card button and /request-member action:edit. */
export async function memberPickerReply(i: ChatInputCommandInteraction | ButtonInteraction): Promise<void> {
  const rows = must(
    await db.from('team_members').select('id, name, role').order('sort_order').limit(24),
    'team list',
  ) as { id: string; name: string; role: string }[]
  const select = new StringSelectMenuBuilder()
    .setCustomId(encodeId('pn', 'p'))
    .setPlaceholder('Which one is you?')
    .addOptions(
      ...rows.map((r) => ({ label: r.name, description: r.role, value: r.id })),
      { label: "I'm not on the list yet", description: 'Add yourself to the team page', value: NEW_MEMBER },
    )
  await i.reply({
    content:
      'Pick your profile and I open it pre-filled: change only what you want — photo, email, LinkedIn.\n(Changing your spot on the page is the **Move** button, not Edit.)',
    components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)],
    flags: MessageFlags.Ephemeral,
  })
}

/** Any interaction the shared flows can answer: slash command, button, select, or modal submit. */
export type FlowInteraction =
  | ChatInputCommandInteraction
  | ButtonInteraction
  | StringSelectMenuInteraction
  | ModalSubmitInteraction

/** Delete flow shared by /request-delete, gallery photo deletion, and the button menus. */
export async function startDeleteDraft(
  i: FlowInteraction,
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

/** The entry actions every content command and button menu shares. */
export async function runEntryAction(
  i: FlowInteraction,
  ctx: Ctx,
  table: ContentTable,
  action: string,
  entryId: string | null,
  opts: { meta?: Record<string, unknown>; position?: number | null } = {},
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
      if (i.isModalSubmit()) return // a modal cannot open another modal
      await openEditModal(i, table, row, opts.meta ?? {})
      return

    case 'delete':
      await startDeleteDraft(i, table, row)
      return

    case 'set-current': {
      if (table !== 'events') {
        await i.reply({ content: 'Only events have a current-event banner.', flags: MessageFlags.Ephemeral })
        return
      }
      if (row.is_current === true) {
        await i.reply({ content: `**${label}** is already the current event.`, flags: MessageFlags.Ephemeral })
        return
      }
      await submitImmediate(i, ctx, {
        kind: 'set_current',
        table,
        targetId: entryId,
        payload: { meta: { label: `${row.name} (${row.month} ${row.day} ${row.year})` } },
      })
      return
    }

    case 'reorder': {
      const position = opts.position ?? (i.isChatInputCommand() ? i.options.getInteger('position') : null)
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
