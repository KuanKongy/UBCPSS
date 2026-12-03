import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { hasTier } from '../../core/permissions.js'
import type { CommandModule } from '../router.js'

const MEMBER_LINES = [
  '`/my-requests` — your requests and their statuses',
  '`/request-details` — one request in full, with history',
  '`/help` — this message',
]

const SUBMITTER_LINES = [
  '`/request-event` — add or edit an event, posters, the current banner',
  '`/request-gallery` — new album or add photos (attach up to 10)',
  '`/request-member` — add or edit a team member or exec',
  '`/request-contact` — club email & site link buttons',
  '`/request-content` — testimonials, FAQ, partners, stats, linked events, site links',
  '`/request-delete` — remove an existing entry (picked from a list)',
  '`/request-batch` — bundle several changes into one reviewable request',
]

const REVIEWER_LINES = [
  '`/admin-requests` — browse & filter all requests',
  '`/admin-review` — claim a request and see its details',
  '`/admin-approve` · `/admin-reject` — decide by ID (same as the buttons)',
]

const ADMIN_LINES = ['`/admin-stats` — request metrics', '`/admin-sync` — bot ↔ website consistency check']

const SUPER_LINES = [
  '`/admin-config` — channels, auto-publish, limits, daily digest',
  '`/admin-roles` — map Discord roles to Ribo permission tiers',
]

const command: CommandModule = {
  data: new SlashCommandBuilder().setName('help').setDescription('What Ribo can do for you'),
  minTier: 'member',
  async run(i, ctx) {
    const sections: string[] = []
    sections.push('**For everyone**', ...MEMBER_LINES)
    if (hasTier(ctx.tier, 'submitter')) sections.push('', '**Requesting website changes**', ...SUBMITTER_LINES)
    if (hasTier(ctx.tier, 'reviewer')) sections.push('', '**Reviewing**', ...REVIEWER_LINES)
    if (hasTier(ctx.tier, 'admin')) sections.push('', '**Admin**', ...ADMIN_LINES)
    if (hasTier(ctx.tier, 'superadmin')) sections.push('', '**Configuration**', ...SUPER_LINES)
    sections.push(
      '',
      '_How it works: you submit a form → a reviewer approves it in the review channel → the change is live on ubcpss.ca on the next page load. 🧬_',
    )

    const embed = new EmbedBuilder()
      .setColor(0x0d9488)
      .setTitle('Ribo — website requests, right here in Discord')
      .setDescription(sections.join('\n'))
      .setFooter({ text: `your tier: ${ctx.tier}` })
    await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
  },
}

export default command
