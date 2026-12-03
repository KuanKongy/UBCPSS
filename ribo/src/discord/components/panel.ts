import {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  type MessageActionRowComponentBuilder,
} from 'discord.js'
import { overview } from '../commands/help.js'
import { suggestModal } from '../commands/suggest.js'
import { encodeId } from '../customId.js'
import { openCreateModal, openEditModal } from '../flows.js'
import { fetchRow } from '../pickers.js'
import { db, must } from '../../supabase/client.js'
import type { ComponentRegistry } from '../router.js'

const NEW_MEMBER = '__new'

/** The welcome card's quick-start buttons (posted by /admin-panel). */
export const panelComponents: ComponentRegistry = {
  'pn:e': {
    minTier: 'submitter',
    async run(i) {
      if (i.isButton()) await openCreateModal(i, 'events')
    },
  },
  // "Set up my profile": pick yourself from the team list, or add yourself.
  'pn:m': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isButton()) return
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
        content: 'Pick your profile and I open it pre-filled: change only what you want, like adding your email or LinkedIn.',
        components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select)],
        flags: MessageFlags.Ephemeral,
      })
    },
  },
  'pn:p': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isStringSelectMenu()) return
      const picked = i.values[0]
      if (picked === NEW_MEMBER) {
        await openCreateModal(i, 'team_members')
        return
      }
      const row = await fetchRow('team_members', picked)
      if (!row) {
        await i.reply({ content: "I can't find that member anymore. Try `/request-member action:edit`.", flags: MessageFlags.Ephemeral })
        return
      }
      await openEditModal(i, 'team_members', row)
    },
  },
  'pn:s': {
    minTier: 'submitter',
    async run(i) {
      if (i.isButton()) await i.showModal(suggestModal())
    },
  },
  'pn:h': {
    minTier: 'member',
    async run(i, _args, ctx) {
      if (i.isButton()) await i.reply({ embeds: [overview(ctx.tier)], flags: MessageFlags.Ephemeral })
    },
  },
}
