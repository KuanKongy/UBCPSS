import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type MessageActionRowComponentBuilder,
  type ModalActionRowComponentBuilder,
} from 'discord.js'
import { myRequestsReply } from '../commands/myRequests.js'
import { runEntryAction } from '../commands/shared.js'
import { schemaFor } from '../../core/validation/index.js'
import { db, must } from '../../supabase/client.js'
import type { ContentTable } from '../../types.js'
import { CONTENT_CODES, compactUuid, contentFromCode, encodeId, expandUuid } from '../customId.js'
import { openCreateModal, openEditModal } from '../flows.js'
import { fetchRow } from '../pickers.js'
import type { ComponentRegistry } from '../router.js'

/**
 * The button-menu mirror of the request commands: every action reachable by
 * clicking. hb:a = action chosen (pick an entry next), hb:k = entry chosen,
 * hb:q = position asked via a one-field modal, hb:t = content type chosen.
 */

const ACTIONS: Record<string, { action: string; verb: string }> = {
  a: { action: 'add', verb: 'add' },
  e: { action: 'edit', verb: 'edit' },
  m: { action: 'reorder', verb: 'move' },
  p: { action: 'publish', verb: 'show' },
  u: { action: 'unpublish', verb: 'hide' },
  d: { action: 'delete', verb: 'remove' },
  c: { action: 'set-current', verb: 'make current' },
}

function actionButton(code: string, act: string, label: string, emoji: string, primary = false): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(encodeId('hb', 'a', code, act))
    .setStyle(primary ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setEmoji(emoji)
    .setLabel(label)
}

function row(...buttons: ButtonBuilder[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...buttons)
}

function actionRows(code: string, withCurrent: boolean): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  const first = [
    actionButton(code, 'a', 'Add new', '➕', true),
    actionButton(code, 'e', 'Edit', '✏️'),
    ...(withCurrent ? [actionButton(code, 'c', 'Make current', '📌')] : []),
  ]
  const second = [
    actionButton(code, 'm', 'Move', '↕️'),
    actionButton(code, 'p', 'Show', '👁'),
    actionButton(code, 'u', 'Hide', '🙈'),
    actionButton(code, 'd', 'Remove', '🗑'),
  ]
  return [row(...first), row(...second)]
}

async function entrySelect(table: ContentTable, code: string, act: string): Promise<StringSelectMenuBuilder | null> {
  const schema = schemaFor(table)
  const rows = must(
    await db.from(table).select('*').order('sort_order').limit(25),
    `${table} list`,
  ) as Record<string, unknown>[]
  if (rows.length === 0) return null
  return new StringSelectMenuBuilder()
    .setCustomId(encodeId('hb', 'k', code, act))
    .setPlaceholder(`Which ${schema.label}?`)
    .addOptions(rows.map((r) => ({ label: schema.rowLabel(r).slice(0, 95), value: String(r.id) })))
}

export const hubComponents: ComponentRegistry = {
  // ------------------------------------------------ hub openers (welcome card)
  'pn:ev': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isButton()) return
      await i.reply({
        content: 'What should happen with **events**?\n(The banner note and tag colour appear on the draft panel after the form.)',
        components: actionRows('ev', true),
        flags: MessageFlags.Ephemeral,
      })
    },
  },
  'pn:ct': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isButton()) return
      const types = (['testimonials', 'faq_items', 'partners', 'linked_events', 'stats', 'site_links'] as ContentTable[]).map(
        (t) => ({ label: schemaFor(t).labelPlural, value: CONTENT_CODES[t] }),
      )
      const select = new StringSelectMenuBuilder()
        .setCustomId(encodeId('hb', 't'))
        .setPlaceholder('Which kind of content?')
        .addOptions(types)
      await i.reply({
        content: 'Testimonials, FAQ, partners, linked events, stats, site links — pick one.\n(A partner logo or testimonial photo needs `/request-content` with the `image` option — buttons cannot attach files.)',
        components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)],
        flags: MessageFlags.Ephemeral,
      })
    },
  },
  'pn:ga': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isButton()) return
      await i.reply({
        content:
          '**Photo uploads need the command** — buttons cannot attach files: `/request-gallery action:upload` with `photo1`…`photo10`.\nAlbum housekeeping works right here:',
        components: [
          row(
            actionButton('ga', 'e', 'Edit album', '✏️', true),
            actionButton('ga', 'm', 'Move album', '↕️'),
            actionButton('ga', 'p', 'Show album', '👁'),
            actionButton('ga', 'u', 'Hide album', '🙈'),
          ),
        ],
        flags: MessageFlags.Ephemeral,
      })
    },
  },
  'pn:r': {
    minTier: 'member',
    async run(i) {
      if (i.isButton()) await myRequestsReply(i, null, 1)
    },
  },

  // ------------------------------------------------ hb:t — content type chosen
  'hb:t': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isStringSelectMenu()) return
      const code = i.values[0]
      const table = contentFromCode(code)
      if (!table || table === 'mixed') return
      await i.update({
        content: `What should happen with **${schemaFor(table as ContentTable).labelPlural}**?`,
        components: actionRows(code, false),
      })
    },
  },

  // ------------------------------------------------ hb:a — action chosen
  'hb:a': {
    minTier: 'submitter',
    async run(i, args, _ctx) {
      if (!i.isButton()) return
      const [code, act] = args
      const table = contentFromCode(code) as ContentTable | null
      const spec = ACTIONS[act]
      if (!table || !spec) return
      if (spec.action === 'add') {
        await openCreateModal(i, table)
        return
      }
      const select = await entrySelect(table, code, act)
      if (!select) {
        await i.reply({ content: `There are no ${schemaFor(table).labelPlural} yet.`, flags: MessageFlags.Ephemeral })
        return
      }
      await i.reply({
        content: `Pick the ${schemaFor(table).label} to ${spec.verb}:`,
        components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)],
        flags: MessageFlags.Ephemeral,
      })
    },
  },

  // ------------------------------------------------ hb:k — entry chosen
  'hb:k': {
    minTier: 'submitter',
    async run(i, args, ctx) {
      if (!i.isStringSelectMenu()) return
      const [code, act] = args
      const table = contentFromCode(code) as ContentTable | null
      const spec = ACTIONS[act]
      if (!table || !spec) return
      const entryId = i.values[0]
      if (spec.action === 'edit') {
        const row = await fetchRow(table, entryId)
        if (!row) {
          await i.reply({ content: `I can't find that ${schemaFor(table).label} anymore.`, flags: MessageFlags.Ephemeral })
          return
        }
        await openEditModal(i, table, row)
        return
      }
      if (spec.action === 'reorder') {
        const modal = new ModalBuilder()
          .setCustomId(encodeId('hb', 'q', code, compactUuid(entryId)))
          .setTitle(`Move ${schemaFor(table).label}`)
          .addComponents(
            new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('position')
                .setLabel('New position (1 = first)')
                .setStyle(TextInputStyle.Short)
                .setMaxLength(3)
                .setRequired(true),
            ),
          )
        await i.showModal(modal)
        return
      }
      await runEntryAction(i, ctx, table, spec.action, entryId)
    },
  },

  // ------------------------------------------------ hb:q — position typed
  'hb:q': {
    minTier: 'submitter',
    async run(i, args, ctx) {
      if (!i.isModalSubmit()) return
      const [code, row32] = args
      const table = contentFromCode(code) as ContentTable | null
      if (!table) return
      const position = Number.parseInt(i.fields.getTextInputValue('position').trim(), 10)
      if (!Number.isInteger(position) || position < 1) {
        await i.reply({ content: 'The position must be a number, 1 or higher.', flags: MessageFlags.Ephemeral })
        return
      }
      await runEntryAction(i, ctx, table, 'reorder', expandUuid(row32), { position })
    },
  },
}
