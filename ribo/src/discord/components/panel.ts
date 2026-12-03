import { MessageFlags } from 'discord.js'
import { overview } from '../commands/help.js'
import { NEW_MEMBER, memberPickerReply } from '../commands/shared.js'
import { suggestModal } from '../commands/suggest.js'
import { openCreateModal, openEditModal } from '../flows.js'
import { fetchRow } from '../pickers.js'
import type { ComponentRegistry } from '../router.js'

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
      if (i.isButton()) await memberPickerReply(i)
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
