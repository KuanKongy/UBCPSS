import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { listRequests } from '../../../core/requests.js'
import { NEEDS_ADMIN_STATUSES } from '../../../core/transitions.js'
import { STATUSES, type Status } from '../../../types.js'
import { STATUS_LABELS, requestLine } from '../../embeds.js'
import type { CommandModule } from '../../router.js'

const PAGE = 10

function age(createdAt: string): string {
  const ms = Date.now() - new Date(createdAt).getTime()
  const hours = Math.floor(ms / 3_600_000)
  if (hours < 1) return 'just now'
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export const adminRequests: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin-requests')
    .setDescription('The review queue (default: everything waiting on an admin, oldest first)')
    .addStringOption((o) =>
      o
        .setName('status')
        .setDescription('Only this status (default: pending + under review + failed)')
        .addChoices(...STATUSES.map((s) => ({ name: s.replace('_', ' '), value: s }))),
    )
    .addIntegerOption((o) => o.setName('page').setDescription('Page (10 per page)').setMinValue(1)),
  minTier: 'reviewer',
  async run(i) {
    const status = (i.options.getString('status') as Status | null) ?? null
    const page = i.options.getInteger('page') ?? 1
    const { rows, total } = await listRequests({
      status,
      statuses: status ? undefined : NEEDS_ADMIN_STATUSES,
      offset: (page - 1) * PAGE,
      limit: PAGE,
      oldestFirst: true,
    })
    if (total === 0) {
      await i.reply({
        content: status
          ? `Nothing with status **${STATUS_LABELS[status]}**.`
          : '✨ The queue is clear — nothing waiting on a reviewer.',
        flags: MessageFlags.Ephemeral,
      })
      return
    }
    const pages = Math.max(1, Math.ceil(total / PAGE))
    const embed = new EmbedBuilder()
      .setTitle(status ? `Requests — ${status.replace('_', ' ')}` : 'Waiting on a reviewer')
      .setColor(0xf0b232)
      .setDescription(
        rows
          .map((r) => `${requestLine(r)} · <@${r.requester_discord_id}> · ${age(r.created_at)}`)
          .join('\n')
          .slice(0, 4000),
      )
      .setFooter({ text: `page ${Math.min(page, pages)} of ${pages} · ${total} total · open one: /admin-review id:<number>` })
    await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
  },
}
