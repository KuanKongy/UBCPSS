import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { hasTier } from '../../core/permissions.js'
import { getRequestBySeq, listRevisions } from '../../core/requests.js'
import { requestEmbed } from '../embeds.js'
import type { CommandModule } from '../router.js'

export const requestDetails: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('request-details')
    .setDescription('Everything about one request')
    .addIntegerOption((o) =>
      o.setName('id').setDescription('The request number, e.g. 42 for #R-0042').setRequired(true).setMinValue(1),
    ),
  minTier: 'member',
  async run(i, ctx) {
    const seq = i.options.getInteger('id', true)
    const req = await getRequestBySeq(seq)
    if (!req) {
      await i.reply({ content: `No request #R-${String(seq).padStart(4, '0')}.`, flags: MessageFlags.Ephemeral })
      return
    }
    if (req.requester_discord_id !== i.user.id && !hasTier(ctx.tier, 'reviewer')) {
      await i.reply({ content: 'Only the requester and reviewers can see request details.', flags: MessageFlags.Ephemeral })
      return
    }
    const embed = requestEmbed(req, { full: true })
    const revisions = await listRevisions(req.id)
    if (revisions.length) {
      embed.addFields({
        name: 'History',
        value: revisions
          .map((r) => `rev ${r.revision} — superseded ${new Date(r.created_at).toLocaleDateString('en-CA')}${r.change_note ? ` ("${r.change_note.slice(0, 80)}")` : ''}`)
          .join('\n')
          .slice(0, 1024),
      })
    }
    await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
  },
}
