import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { schemaFor } from '../../core/validation/index.js'
import type { ContentTable } from '../../types.js'
import { autocompleteEntries, fetchRow } from '../pickers.js'
import type { CommandModule } from '../router.js'
import { startDeleteDraft } from './shared.js'

const TYPES: { name: string; value: ContentTable }[] = [
  { name: 'Event', value: 'events' },
  { name: 'Team member', value: 'team_members' },
  { name: 'Testimonial', value: 'testimonials' },
  { name: 'Gallery album (and all its photos)', value: 'gallery_albums' },
  { name: 'FAQ entry', value: 'faq_items' },
  { name: 'Partner', value: 'partners' },
  { name: 'Linked event', value: 'linked_events' },
  { name: 'Stat', value: 'stats' },
  { name: 'Site link', value: 'site_links' },
]

export const requestDelete: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-delete')
    .setDescription('Request removing something from the website (reviewed before anything is deleted)')
    .addStringOption((o) => o.setName('type').setDescription('What kind of content').setRequired(true).addChoices(...TYPES))
    .addStringOption((o) => o.setName('entry').setDescription('Which entry to remove').setRequired(true).setAutocomplete(true)),
  minTier: 'submitter',
  async run(i) {
    const table = i.options.getString('type', true) as ContentTable
    const schema = schemaFor(table)
    const entryId = i.options.getString('entry', true)
    const row = await fetchRow(table, entryId)
    if (!row) {
      await i.reply({ content: `That ${schema.label} is already gone.`, flags: MessageFlags.Ephemeral })
      return
    }
    await startDeleteDraft(i, table, row)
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
