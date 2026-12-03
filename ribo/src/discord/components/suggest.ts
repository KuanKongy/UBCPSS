import { EmbedBuilder, MessageFlags } from 'discord.js'
import { audit } from '../../core/audit.js'
import { getConfig } from '../../core/config.js'
import { logger } from '../../logger.js'
import type { ComponentRegistry } from '../router.js'

export const suggestComponents: ComponentRegistry = {
  'sg:m': {
    minTier: 'submitter',
    async run(i) {
      if (!i.isModalSubmit()) return
      const summary = i.fields.getTextInputValue('summary').trim()
      const details = i.fields.getTextInputValue('details').trim()

      const config = await getConfig()
      if (!config.review_channel_id) {
        await i.reply({
          content: '⚠️ No review channel is configured yet, so I have nowhere to send this. Ask an admin to run `/admin-config channels`.',
          flags: MessageFlags.Ephemeral,
        })
        return
      }
      const channel = await i.client.channels.fetch(config.review_channel_id)
      if (!channel?.isSendable()) {
        logger.error({ channel: config.review_channel_id }, 'review channel is not sendable')
        await i.reply({ content: '⚠️ I could not reach the review channel. Ask an admin to check my access.', flags: MessageFlags.Ephemeral })
        return
      }

      const embed = new EmbedBuilder()
        .setColor(0x0d9488)
        .setTitle(`💡 ${summary}`)
        .setDescription([`From <@${i.user.id}> (${i.user.tag})`, '', details].join('\n'))
        .setFooter({ text: 'via /suggest — freeform, nothing to approve' })
        .setTimestamp(new Date())
      await channel.send({ embeds: [embed] })
      await audit('suggestion.posted', { actor: i.user.id, details: { summary } })

      await i.reply({ content: '💡 Sent to the website team. Thanks!', flags: MessageFlags.Ephemeral })
    },
  },
}
