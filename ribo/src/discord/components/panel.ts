import { MessageFlags } from 'discord.js'
import { overview } from '../commands/help.js'
import { suggestModal } from '../commands/suggest.js'
import { openCreateModal } from '../flows.js'
import type { ComponentRegistry } from '../router.js'

/** The welcome card's quick-start buttons (posted by /admin-panel). */
export const panelComponents: ComponentRegistry = {
  'pn:e': {
    minTier: 'submitter',
    async run(i) {
      if (i.isButton()) await openCreateModal(i, 'events')
    },
  },
  'pn:m': {
    minTier: 'submitter',
    async run(i) {
      if (i.isButton()) await openCreateModal(i, 'team_members')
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
