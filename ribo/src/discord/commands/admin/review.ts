import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { getRequestBySeq } from '../../../core/requests.js'
import { OPEN_STATUSES } from '../../../core/transitions.js'
import { requestEmbed } from '../../embeds.js'
import { postReviewCard, reviewComponents, updateReviewCard } from '../../review.js'
import type { CommandModule } from '../../router.js'

export const adminReview: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin-review')
    .setDescription('Open one request with its action buttons (also re-posts a lost review card)')
    .addIntegerOption((o) =>
      o.setName('id').setDescription('The request number, e.g. 42 for #R-0042').setRequired(true).setMinValue(1),
    ),
  minTier: 'reviewer',
  async run(i) {
    const seq = i.options.getInteger('id', true)
    const req = await getRequestBySeq(seq)
    if (!req) {
      await i.reply({ content: `No request #R-${String(seq).padStart(4, '0')}.`, flags: MessageFlags.Ephemeral })
      return
    }
    // Heal the channel card: re-post if it was never posted or got deleted.
    if (OPEN_STATUSES.includes(req.status)) {
      if (req.review_message_id) await updateReviewCard(i.client, req)
      else await postReviewCard(i.client, req)
    }
    await i.reply({
      embeds: [requestEmbed(req, { full: true })],
      components: reviewComponents(req),
      flags: MessageFlags.Ephemeral,
    })
  },
}
