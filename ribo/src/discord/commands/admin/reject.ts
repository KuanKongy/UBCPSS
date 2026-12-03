import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { StatusConflictError, getRequestBySeq } from '../../../core/requests.js'
import { rejectRequest } from '../../actions.js'
import type { CommandModule } from '../../router.js'

export const adminReject: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin-reject')
    .setDescription('Reject a request by number, with a reason the requester sees')
    .addIntegerOption((o) =>
      o.setName('id').setDescription('The request number, e.g. 42 for #R-0042').setRequired(true).setMinValue(1),
    )
    .addStringOption((o) => o.setName('reason').setDescription('Why (sent to the requester)').setRequired(true).setMaxLength(500)),
  minTier: 'reviewer',
  async run(i) {
    const seq = i.options.getInteger('id', true)
    const reason = i.options.getString('reason', true).trim()
    const req = await getRequestBySeq(seq)
    if (!req) {
      await i.reply({ content: `No request #R-${String(seq).padStart(4, '0')}.`, flags: MessageFlags.Ephemeral })
      return
    }
    if (!['pending', 'under_review', 'failed'].includes(req.status)) {
      await i.reply({ content: `That request is **${req.status.replace('_', ' ')}** — it can't be rejected now.`, flags: MessageFlags.Ephemeral })
      return
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    try {
      const outcome = await rejectRequest(i.client, req, i.user.id, reason)
      await i.editReply({ content: outcome.message })
    } catch (err) {
      if (err instanceof StatusConflictError) {
        await i.editReply({ content: 'Someone else acted on it first — check the card.' })
        return
      }
      throw err
    }
  },
}
