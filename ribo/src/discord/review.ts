import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  type MessageActionRowComponentBuilder,
} from 'discord.js'
import { logger } from '../logger.js'
import { getConfig } from '../core/config.js'
import { setReviewMessage } from '../core/requests.js'
import type { RequestRow } from '../types.js'
import { compactUuid, encodeId } from './customId.js'
import { requestEmbed } from './embeds.js'

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>

const btn = (action: string, req: RequestRow, label: string, style: ButtonStyle) =>
  new ButtonBuilder().setCustomId(encodeId('rq', action, compactUuid(req.id))).setLabel(label).setStyle(style)

/** The buttons a review card shows, by request status. */
export function reviewComponents(req: RequestRow): Row[] {
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>()
  switch (req.status) {
    case 'pending':
      row.addComponents(
        btn('cl', req, 'Claim', ButtonStyle.Secondary),
        btn('ap', req, 'Approve', ButtonStyle.Success),
        btn('rc', req, 'Request changes', ButtonStyle.Secondary),
        btn('rj', req, 'Reject', ButtonStyle.Danger),
        btn('dt', req, 'Details', ButtonStyle.Primary),
      )
      break
    case 'under_review':
      row.addComponents(
        btn('ap', req, 'Approve', ButtonStyle.Success),
        btn('rc', req, 'Request changes', ButtonStyle.Secondary),
        btn('rj', req, 'Reject', ButtonStyle.Danger),
        btn('uc', req, 'Unclaim', ButtonStyle.Secondary),
        btn('dt', req, 'Details', ButtonStyle.Primary),
      )
      break
    case 'approved':
      row.addComponents(btn('pb', req, 'Publish', ButtonStyle.Success), btn('dt', req, 'Details', ButtonStyle.Primary))
      break
    case 'failed':
      row.addComponents(
        btn('pb', req, 'Retry publish', ButtonStyle.Danger),
        btn('rj', req, 'Give up (reject)', ButtonStyle.Secondary),
        btn('dt', req, 'Details', ButtonStyle.Primary),
      )
      break
    case 'published':
      row.addComponents(
        new ButtonBuilder().setLabel('View on site').setStyle(ButtonStyle.Link).setURL('https://ubcpss.ca'),
        btn('dt', req, 'Details', ButtonStyle.Primary),
      )
      break
    default:
      row.addComponents(btn('dt', req, 'Details', ButtonStyle.Primary))
  }
  return [row]
}

/** Post the review card to the configured channel and remember where it lives. */
export async function postReviewCard(client: Client, req: RequestRow): Promise<void> {
  const config = await getConfig()
  if (!config.review_channel_id) {
    logger.warn({ request: req.id }, 'no review channel configured — request is waiting invisibly; run /admin-config channels')
    return
  }
  const channel = await client.channels.fetch(config.review_channel_id)
  if (!channel?.isSendable()) {
    logger.error({ channel: config.review_channel_id }, 'review channel is not sendable')
    return
  }
  const message = await channel.send({ embeds: [requestEmbed(req)], components: reviewComponents(req) })
  await setReviewMessage(req.id, message.channelId, message.id)
}

/**
 * Re-render the stored review card after any status change. Uses the stored
 * channel/message ids, so it works long after the original interaction token
 * expired and across restarts. Deleted message? Logged and skipped.
 */
export async function updateReviewCard(client: Client, req: RequestRow): Promise<void> {
  if (!req.review_channel_id || !req.review_message_id) return
  try {
    const channel = await client.channels.fetch(req.review_channel_id)
    if (!channel?.isTextBased()) return
    const message = await channel.messages.fetch(req.review_message_id)
    await message.edit({ embeds: [requestEmbed(req)], components: reviewComponents(req) })
  } catch (err) {
    logger.warn({ err, request: req.id }, 'could not update review card (deleted?)')
  }
}
