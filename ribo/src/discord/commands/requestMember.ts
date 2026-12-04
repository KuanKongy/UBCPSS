import { SlashCommandBuilder } from 'discord.js'
import { openCreateModal, stashMeta } from '../flows.js'
import { autocompleteEntries } from '../pickers.js'
import type { CommandModule } from '../router.js'
import { memberPickerReply, runEntryAction } from './shared.js'

export const requestMember: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-member')
    .setDescription('Request a team-page change: add or edit a member or exec, show/hide, reorder')
    .addStringOption((o) =>
      o
        .setName('action')
        .setDescription('What should happen')
        .setRequired(true)
        .addChoices(
          { name: 'Add member', value: 'add' },
          { name: 'Edit member (e.g. your own details)', value: 'edit' },
          { name: 'Move (reorder)', value: 'reorder' },
          { name: 'Show on site (publish)', value: 'publish' },
          { name: 'Hide from site (unpublish)', value: 'unpublish' },
        ),
    )
    .addStringOption((o) => o.setName('member').setDescription('Which member (for everything but add)').setAutocomplete(true))
    .addAttachmentOption((o) => o.setName('photo').setDescription('New profile photo (JPEG/PNG/WebP, square works best)'))
    .addIntegerOption((o) => o.setName('position').setDescription('New position, 1 = first (for reorder)').setMinValue(1))
    .addStringOption((o) => o.setName('dont-click-this').setDescription('Just press Enter — name, role, email & LinkedIn are filled in the form that pops up')),
  minTier: 'submitter',
  async run(i, ctx) {
    const action = i.options.getString('action', true)
    const att = i.options.getAttachment('photo')
    const meta = att ? { attachment: { url: att.url, size: att.size, name: att.name } } : {}
    if (action === 'add') {
      await openCreateModal(i, 'team_members', meta)
      return
    }
    const member = i.options.getString('member')
    if (action === 'edit' && !member) {
      // No member picked: offer the same guided "Which one is you?" list as the
      // welcome card. Stash the photo now — the picker's modal pops it on submit.
      if (att) stashMeta(i.user.id, 'team_members', meta)
      await memberPickerReply(i)
      return
    }
    await runEntryAction(i, ctx, 'team_members', action, member, { meta })
  },
  async autocomplete(i) {
    await autocompleteEntries(i, 'team_members')
  },
}
