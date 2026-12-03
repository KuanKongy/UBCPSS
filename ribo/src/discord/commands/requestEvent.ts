import { SlashCommandBuilder } from 'discord.js'
import { openCreateModal } from '../flows.js'
import { autocompleteEntries } from '../pickers.js'
import type { CommandModule } from '../router.js'
import { runEntryAction } from './shared.js'

export const requestEvent: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-event')
    .setDescription('Request an event change: add, edit, set the current event, publish/hide, reorder')
    .addStringOption((o) =>
      o
        .setName('action')
        .setDescription('What should happen')
        .setRequired(true)
        .addChoices(
          { name: 'Add new event', value: 'add' },
          { name: 'Edit event', value: 'edit' },
          { name: 'Make it the current event (banner)', value: 'set-current' },
          { name: 'Move (reorder)', value: 'reorder' },
          { name: 'Show on site (publish)', value: 'publish' },
          { name: 'Hide from site (unpublish)', value: 'unpublish' },
        ),
    )
    .addStringOption((o) => o.setName('event').setDescription('Which event (for everything but add)').setAutocomplete(true))
    .addBooleanOption((o) => o.setName('current').setDescription('Adding: should this become the current event?'))
    .addIntegerOption((o) => o.setName('position').setDescription('New position, 1 = first (for reorder)').setMinValue(1))
    .addStringOption((o) => o.setName('dont-click-this').setDescription('Just press Enter — date, name, speakers & the rest are filled in the form that pops up')),
  minTier: 'submitter',
  async run(i, ctx) {
    const action = i.options.getString('action', true)
    if (action === 'add') {
      const current = i.options.getBoolean('current') === true
      await openCreateModal(i, 'events', current ? { set_current_on_create: true } : {})
      return
    }
    const entryId = i.options.getString('event')
    await runEntryAction(i, ctx, 'events', action, entryId)
  },
  async autocomplete(i) {
    await autocompleteEntries(i, 'events')
  },
}
