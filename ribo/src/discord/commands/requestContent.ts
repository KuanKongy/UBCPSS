import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import type { ContentTable } from '../../types.js'
import { openCreateModal } from '../flows.js'
import { autocompleteEntries } from '../pickers.js'
import type { CommandModule } from '../router.js'
import { runEntryAction } from './shared.js'

const TYPES: { name: string; value: ContentTable }[] = [
  { name: 'Testimonial', value: 'testimonials' },
  { name: 'FAQ entry', value: 'faq_items' },
  { name: 'Partner', value: 'partners' },
  { name: 'Linked event (Instagram highlight)', value: 'linked_events' },
  { name: 'Stat (the numbers on the homepage)', value: 'stats' },
  { name: 'Site link (buttons, contact URLs)', value: 'site_links' },
]

export const requestContent: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-content')
    .setDescription('Request a website content change: testimonials, FAQ, partners, stats, links')
    .addStringOption((o) =>
      o.setName('type').setDescription('What kind of content').setRequired(true).addChoices(...TYPES),
    )
    .addStringOption((o) =>
      o
        .setName('action')
        .setDescription('What should happen')
        .setRequired(true)
        .addChoices(
          { name: 'Add new', value: 'add' },
          { name: 'Edit existing', value: 'edit' },
          { name: 'Move (reorder)', value: 'reorder' },
          { name: 'Show on site (publish)', value: 'publish' },
          { name: 'Hide from site (unpublish)', value: 'unpublish' },
        ),
    )
    .addStringOption((o) =>
      o.setName('entry').setDescription('Which existing entry (for edit/reorder/publish)').setAutocomplete(true),
    )
    .addIntegerOption((o) => o.setName('position').setDescription('New position, 1 = first (for reorder)').setMinValue(1))
    .addAttachmentOption((o) =>
      o.setName('image').setDescription('Partner logo or testimonial photo (JPEG/PNG/WebP)'),
    )
    .addStringOption((o) => o.setName('dont-click-this').setDescription("Just press Enter — the entry's fields are filled in the form that pops up")),
  minTier: 'submitter',
  async run(i, ctx) {
    const table = i.options.getString('type', true) as ContentTable
    const action = i.options.getString('action', true)
    const att = i.options.getAttachment('image')
    if (att && table !== 'partners' && table !== 'testimonials') {
      await i.reply({
        content: 'The `image` option only applies to partners (logo) and testimonials (photo).',
        flags: MessageFlags.Ephemeral,
      })
      return
    }
    const meta = att ? { attachment: { url: att.url, size: att.size, name: att.name } } : {}
    if (action === 'add') {
      await openCreateModal(i, table, meta)
      return
    }
    await runEntryAction(i, ctx, table, action, i.options.getString('entry'), { meta })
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
