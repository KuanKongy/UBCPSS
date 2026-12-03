import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { openEditModal } from '../flows.js'
import { autocompleteEntries, fetchRow } from '../pickers.js'
import type { CommandModule } from '../router.js'

export const requestContact: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-contact')
    .setDescription('Request a change to the club email, signup link, or any site button/URL')
    .addStringOption((o) =>
      o.setName('link').setDescription('Which link or contact to change').setRequired(true).setAutocomplete(true),
    )
    .addStringOption((o) => o.setName('dont-click-this').setDescription('Just press Enter — the label and URL are edited in the form that pops up')),
  minTier: 'submitter',
  async run(i) {
    const id = i.options.getString('link', true)
    const row = await fetchRow('site_links', id)
    if (!row) {
      await i.reply({ content: "I can't find that link anymore.", flags: MessageFlags.Ephemeral })
      return
    }
    await openEditModal(i, 'site_links', row)
  },
  async autocomplete(i) {
    await autocompleteEntries(i, 'site_links')
  },
}
