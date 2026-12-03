import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { db } from '../../../supabase/client.js'
import { STATUSES, type Status } from '../../../types.js'
import { STATUS_LABELS } from '../../embeds.js'
import type { CommandModule } from '../../router.js'

export const adminStats: CommandModule = {
  data: new SlashCommandBuilder().setName('admin-stats').setDescription('Request counts, throughput, oldest waiting'),
  minTier: 'admin',
  async run(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    const { data, error } = await db.from('ribo_requests').select('status,created_at,updated_at')
    if (error) throw new Error(`stats: ${error.message}`)
    const rows = (data ?? []) as { status: Status; created_at: string; updated_at: string }[]

    const byStatus = new Map<Status, number>()
    for (const r of rows) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1)

    const monthAgo = Date.now() - 30 * 86_400_000
    const published30 = rows.filter((r) => r.status === 'published' && new Date(r.updated_at).getTime() > monthAgo).length
    const waiting = rows
      .filter((r) => ['pending', 'under_review', 'failed'].includes(r.status))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    const oldest = waiting[0]
      ? `${Math.max(1, Math.floor((Date.now() - new Date(waiting[0].created_at).getTime()) / 3_600_000))}h`
      : '—'

    const lines = STATUSES.filter((s) => byStatus.get(s)).map((s) => `${STATUS_LABELS[s]} — **${byStatus.get(s)}**`)
    const embed = new EmbedBuilder()
      .setTitle('🧬 Ribo stats')
      .setColor(0x2dd4bf)
      .setDescription(lines.join('\n') || 'No requests yet.')
      .addFields(
        { name: 'Published, last 30 days', value: String(published30), inline: true },
        { name: 'Waiting on a reviewer', value: String(waiting.length), inline: true },
        { name: 'Oldest waiting', value: oldest, inline: true },
      )
    await i.editReply({ embeds: [embed] })
  },
}
