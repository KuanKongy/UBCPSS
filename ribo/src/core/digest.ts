import { EmbedBuilder, type Client } from 'discord.js'
import { logger } from '../logger.js'
import { requestLine } from '../discord/embeds.js'
import { getConfig, setConfigValue } from './config.js'
import { listRequests } from './requests.js'
import { NEEDS_ADMIN_STATUSES } from './transitions.js'

/** Local date + hour in an IANA timezone, no date libraries. */
export function nowIn(timezone: string): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date())
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 }
}

function age(createdAt: string): string {
  const hours = Math.floor((Date.now() - new Date(createdAt).getTime()) / 3_600_000)
  if (hours < 1) return '<1h'
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/**
 * Once a day, after the configured local hour: if anything is waiting on a
 * reviewer, post one summary to the review channel. Silent when the queue
 * is empty. last_sent (a date, stored in ribo_config) survives restarts, so
 * the digest never double-posts.
 */
export async function digestTick(client: Client): Promise<void> {
  const config = await getConfig()
  const d = config.digest
  if (!d.enabled || !config.review_channel_id) return
  const { date, hour } = nowIn(d.timezone)
  if (hour < d.hour || d.last_sent === date) return

  const { rows, total } = await listRequests({ statuses: NEEDS_ADMIN_STATUSES, limit: 15, oldestFirst: true })
  if (total > 0) {
    const channel = await client.channels.fetch(config.review_channel_id)
    if (channel?.isSendable()) {
      const mentions = [...new Set([...config.roles.reviewer, ...config.roles.admin])].map((id) => `<@&${id}>`).join(' ')
      const lines = rows.map((r) => `${requestLine(r)} · <@${r.requester_discord_id}> · waiting ${age(r.created_at)}`)
      if (total > rows.length) lines.push(`…and ${total - rows.length} more — \`/admin-requests\``)
      const embed = new EmbedBuilder()
        .setTitle(`🧬 Daily digest — ${total} request${total === 1 ? '' : 's'} waiting`)
        .setColor(0xf0b232)
        .setDescription(lines.join('\n').slice(0, 4000))
        .setFooter({ text: 'Approve, request changes or reject right on each card.' })
      await channel.send({ content: mentions || undefined, embeds: [embed] })
      logger.info({ total }, 'daily digest posted')
    }
  }
  await setConfigValue('digest', { ...d, last_sent: date })
}

export function startDigest(client: Client): NodeJS.Timeout {
  const run = () =>
    void digestTick(client).catch((err) => logger.error({ err }, 'digest tick failed'))
  const timer = setInterval(run, 60_000)
  timer.unref()
  setTimeout(run, 10_000).unref() // first check shortly after boot
  return timer
}
