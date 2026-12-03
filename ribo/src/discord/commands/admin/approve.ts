import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { audit } from '../../../core/audit.js'
import { StatusConflictError, getRequestBySeq } from '../../../core/requests.js'
import { approveRequest, publishNow } from '../../actions.js'
import type { CommandModule } from '../../router.js'

export const adminApprove: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin-approve')
    .setDescription('Approve a request by number (failed ones: retries the publish)')
    .addIntegerOption((o) =>
      o.setName('id').setDescription('The request number, e.g. 42 for #R-0042').setRequired(true).setMinValue(1),
    ),
  minTier: 'reviewer',
  async run(i, ctx) {
    const seq = i.options.getInteger('id', true)
    const req = await getRequestBySeq(seq)
    if (!req) {
      await i.reply({ content: `No request #R-${String(seq).padStart(4, '0')}.`, flags: MessageFlags.Ephemeral })
      return
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    try {
      if (req.status === 'approved' || req.status === 'failed') {
        await audit(req.status === 'failed' ? 'publish.retry' : 'publish.manual', { actor: i.user.id, requestId: req.id })
        const outcome = await publishNow(i.client, req, i.user.id)
        await i.editReply({ content: outcome.message })
        return
      }
      if (req.status !== 'pending' && req.status !== 'under_review') {
        await i.editReply({ content: `That request is **${req.status.replace('_', ' ')}** — nothing to approve.` })
        return
      }
      const outcome = await approveRequest(i.client, req, i.user.id, ctx.config.settings.auto_publish)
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
