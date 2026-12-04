import { MessageFlags } from 'discord.js'
import { overview } from '../commands/help.js'
import { NEW_MEMBER } from '../commands/shared.js'
import { suggestModal } from '../commands/suggest.js'
import { editChoiceReply, openCreateModal } from '../flows.js'
import { fetchRow } from '../pickers.js'
import type { ComponentRegistry } from '../router.js'
import { actionRows } from './hub.js'

/** The welcome card's quick-start buttons (posted by /admin-panel). */
export const panelComponents: ComponentRegistry = {
  // "Set up my profile": the full member action menu, like the other hubs.
  'pn:m': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isButton()) return
      await i.reply({
        content:
          'What should happen with **team members**?\n' +
          '(**Edit** is the one for your own profile — pick yourself, then change your fields or your photo.)\n' +
          '(**Move** changes where on the page a member appears.)',
        components: actionRows('tm', false),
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
      // Mirror of the command's member + photo + form options: pick what changes.
      await editChoiceReply(i, 'team_members', row)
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
