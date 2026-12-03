import { EmbedBuilder, MessageFlags, SlashCommandBuilder, type ButtonInteraction, type ChatInputCommandInteraction } from 'discord.js'
import { listRequests } from '../../core/requests.js'
import { STATUSES, type Status } from '../../types.js'
import { requestLine } from '../embeds.js'
import type { CommandModule } from '../router.js'

const PAGE = 10

/** Render "your requests" — shared by the command and the welcome card's button. */
export async function myRequestsReply(
  i: ChatInputCommandInteraction | ButtonInteraction,
  status: Status | null,
  page: number,
): Promise<void> {
  const { rows, total } = await listRequests({
    requesterId: i.user.id,
    status,
    offset: (page - 1) * PAGE,
    limit: PAGE,
  })
  if (total === 0) {
    await i.reply({
      content: status
        ? `No requests of yours with status **${status.replace('_', ' ')}**.`
        : 'No requests yet — start one with `/request-content`, `/request-event` or `/request-member`.',
      flags: MessageFlags.Ephemeral,
    })
    return
  }
  const pages = Math.max(1, Math.ceil(total / PAGE))
  const embed = new EmbedBuilder()
    .setTitle(`Your requests${status ? ` — ${status.replace('_', ' ')}` : ''}`)
    .setColor(0x2dd4bf)
    .setDescription(rows.map(requestLine).join('\n').slice(0, 4000))
    .setFooter({ text: `page ${Math.min(page, pages)} of ${pages} · ${total} total · details: /request-details id:<number>` })
  await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
}

export const myRequests: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('my-requests')
    .setDescription('See your website requests and where they stand')
    .addStringOption((o) =>
      o
        .setName('status')
        .setDescription('Only this status')
        .addChoices(...STATUSES.map((s) => ({ name: s.replace('_', ' '), value: s }))),
    )
    .addIntegerOption((o) => o.setName('page').setDescription('Page (10 per page)').setMinValue(1)),
  minTier: 'member',
  async run(i) {
    const status = (i.options.getString('status') as Status | null) ?? null
    const page = i.options.getInteger('page') ?? 1
    await myRequestsReply(i, status, page)
  },
}
