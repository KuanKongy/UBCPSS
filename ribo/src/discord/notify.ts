import type { ActionRowBuilder, Client, EmbedBuilder, MessageActionRowComponentBuilder } from 'discord.js'
import { logger } from '../logger.js'
import { getConfig } from '../core/config.js'
import type { RequestRow } from '../types.js'

const CANNOT_DM = 50007

/**
 * Tell the requester what happened: DM first, configured channel as the
 * fallback for people with DMs off. Never throws — notifications must not
 * break the main flow.
 */
export async function notifyRequester(
  client: Client,
  req: RequestRow,
  embed: EmbedBuilder,
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [],
): Promise<void> {
  try {
    const user = await client.users.fetch(req.requester_discord_id)
    await user.send({ embeds: [embed], components })
    return
  } catch (err) {
    const code = (err as { code?: number }).code
    if (code !== CANNOT_DM) {
      logger.warn({ err, request: req.id }, 'DM failed for an unexpected reason')
    }
  }
  try {
    const config = await getConfig()
    if (!config.notify_channel_id) {
      logger.warn({ request: req.id }, 'requester unreachable: DMs closed and no notify channel configured')
      return
    }
    const channel = await client.channels.fetch(config.notify_channel_id)
    if (channel?.isSendable()) {
      await channel.send({ content: `<@${req.requester_discord_id}>`, embeds: [embed], components })
    }
  } catch (err) {
    logger.error({ err, request: req.id }, 'notification fallback failed')
  }
}

/** Ping the review channel (new submissions, publish failures). */
export async function notifyReviewChannel(client: Client, content: string): Promise<void> {
  try {
    const config = await getConfig()
    if (!config.review_channel_id) return
    const channel = await client.channels.fetch(config.review_channel_id)
    if (channel?.isSendable()) await channel.send({ content })
  } catch (err) {
    logger.error({ err }, 'review channel notification failed')
  }
}
