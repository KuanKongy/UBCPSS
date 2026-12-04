import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { hasTier } from '../../core/permissions.js'
import type { Tier } from '../../types.js'
import type { CommandModule } from '../router.js'

const MEMBER_LINES = [
  '`/my-requests` — your requests and their statuses',
  '`/request-details` — one request in full, with history',
  '`/help` — this message (`/help command:` explains one command in full)',
]

const SUBMITTER_LINES = [
  '`/request-event` — add or edit an event, posters, the current banner',
  '`/request-gallery` — new album or add photos (attach up to 10)',
  '`/request-member` — add or edit a team member or exec',
  '`/request-contact` — club email & site link buttons',
  '`/request-content` — testimonials, FAQ, partners, stats, linked events, site links',
  '`/request-delete` — remove an existing entry (picked from a list)',
  '`/request-batch` — bundle several changes into one reviewable request',
  '`/suggest` — anything else, in your own words',
]

const REVIEWER_LINES = [
  '`/admin-requests` — browse & filter all requests',
  '`/admin-review` — claim a request and see its details',
  '`/admin-approve` · `/admin-reject` — decide by ID (same as the buttons)',
]

const ADMIN_LINES = [
  '`/admin-stats` — request metrics',
  '`/admin-sync` — bot ↔ website consistency check',
  '`/admin-panel` — post the welcome card with quick-start buttons',
]

const SUPER_LINES = [
  '`/admin-config` — channels, auto-publish, limits, daily digest',
  '`/admin-roles` — map Discord roles to Ribo permission tiers',
]

/** Per-command deep guide, shown by `/help command:<name>` and tier-gated. */
export const GUIDES: Record<string, { tier: Tier; what: string; lines: string[] }> = {
  help: {
    tier: 'member',
    what: 'Shows what Ribo can do for you.',
    lines: [
      '`/help` — overview of every command available at your tier.',
      '`/help command:<name>` — the full guide for one command, like this one.',
      'Both lists only show commands your tier can actually run.',
    ],
  },
  'my-requests': {
    tier: 'member',
    what: 'Lists your own requests, newest first, with their IDs and statuses.',
    lines: [
      '`status:` — only one status (draft, pending, changes requested, approved, published, failed, rejected, cancelled).',
      '`page:` — older requests, 10 per page.',
      'Use the ID it shows with `/request-details` for the full picture.',
    ],
  },
  'request-details': {
    tier: 'member',
    what: 'Shows one request in full: every field, status history, and review notes.',
    lines: [
      '`id:` — the request number from `/my-requests` or a review card.',
      'You can see your own requests; reviewers can see everyone’s.',
    ],
  },
  'request-event': {
    tier: 'submitter',
    what: 'Everything about events: new ones, edits, the "Up next" banner, ordering, visibility.',
    lines: [
      '`action:` **Add new event** — a form opens: date, name, tag, location, time. The draft panel then offers page 2 (speakers, speaker title, department, collab, Instagram URL) and the tag colour picker. Add `current:true` to also make it the banner event.',
      '`action:` **Edit event** — pick the event in `event:`, the form comes prefilled; change only what you need.',
      '`action:` **Make it the current event** — just moves the banner, nothing else changes.',
      '`action:` **Move (reorder)** — `position:` is the new spot, counted from 1.',
      '`action:` **Show / Hide** — publish or unpublish without deleting.',
      'The site sorts events by date automatically, so a new event lands in the right place on its own.',
    ],
  },
  'request-member': {
    tier: 'submitter',
    what: 'Team members and execs: one command for both, including your own profile.',
    lines: [
      '`action:` **Add member** — form: name, role, team group, email, LinkedIn (all on page 1); initials on page 2, derived from the name if you leave them blank.',
      '`action:` **Edit member** — pick the person in `member:`, or leave it empty to choose from a "Which one is you?" list; the form comes prefilled. Email and LinkedIn are optional — leave a field empty to keep it empty.',
      '`photo:` — attach a square-ish photo with add or edit; Ribo crops and resizes it to the site format.',
      '`action:` **Move / Show / Hide** — reorder with `position:`, or toggle visibility.',
    ],
  },
  'request-gallery': {
    tier: 'submitter',
    what: 'Photo albums: uploads, captions, ordering, visibility. The one command that takes file attachments in bulk.',
    lines: [
      '`action:` **Upload photos** — attach `photo1:` up to `photo10:`, then pick an existing album in `album:` or type a new album title. Captions are filled in afterwards on the draft panel.',
      '`action:` **Edit album details** — title and subtitle.',
      '`action:` **Edit a photo caption** / **Move a photo** / **Show / Hide / Remove a photo** — pick album, then the photo.',
      '`action:` **Move / Show / Hide album** — whole-album ordering and visibility.',
      'Gallery requests carry files, so they cannot go inside a batch.',
    ],
  },
  'request-contact': {
    tier: 'submitter',
    what: 'The site’s contact points: club email, sign-up links, social buttons.',
    lines: [
      '`link:` — pick which link to change; the form comes prefilled with its current label and URL.',
      'Links the site depends on are protected: they can be edited but not deleted.',
    ],
  },
  'request-content': {
    tier: 'submitter',
    what: 'The general-purpose command for everything without its own command.',
    lines: [
      '`type:` — Testimonial, FAQ entry, Partner, Linked event (Instagram highlight), Stat, or Site link.',
      '`action:` — Add, Edit, Move (reorder with `position:`), Show, or Hide. For anything but Add, pick the entry in `entry:`.',
      '`image:` — only used for a Partner logo or a Testimonial photo.',
    ],
  },
  'request-delete': {
    tier: 'submitter',
    what: 'Removes one entry from the site, with a confirmation step.',
    lines: [
      '`type:` + `entry:` — pick what to delete from a live list.',
      'You confirm on a panel before anything is filed, and a reviewer still has to approve it.',
      'Protected site links are refused here — edit them instead.',
    ],
  },
  'request-batch': {
    tier: 'submitter',
    what: 'A cart: several changes bundled into one request that a reviewer approves in one go.',
    lines: [
      '`action:` **Add a change** — `type:` (any content type except gallery) + `change:` (add, edit, delete, move) + `entry:` where needed. Repeat to grow the batch.',
      '`action:` **Show my batch** — the current contents, with per-item remove buttons.',
      '`action:` **Start a fresh batch** — abandons the open one.',
      'Publishing is all-or-nothing: if one item fails, none of them touch the site.',
    ],
  },
  suggest: {
    tier: 'submitter',
    what: 'The suggestion box: anything the other commands don’t cover, in your own words.',
    lines: [
      'No options — press Enter and a form opens: a one-line summary plus the full text.',
      'It goes straight to the website team’s channel. Nothing to approve, nothing published.',
      'Good for: new ideas, something looks wrong, a change too big for one request.',
    ],
  },
  'admin-requests': {
    tier: 'reviewer',
    what: 'The review queue: browse and filter everyone’s requests.',
    lines: [
      'No options — the queue that needs attention, oldest first.',
      '`status:` and `page:` — filter and page through everything else.',
    ],
  },
  'admin-review': {
    tier: 'reviewer',
    what: 'Pulls up one request with a working review card.',
    lines: [
      '`id:` — the request number.',
      'Useful when the original card in the review channel is stale or buried: this posts a fresh one with live buttons.',
    ],
  },
  'admin-approve': {
    tier: 'reviewer',
    what: 'Approves by ID — exactly what the Approve button does.',
    lines: [
      '`id:` — the request number.',
      'With auto-publish on (the default), approving publishes to ubcpss.ca immediately.',
      'Running it on a failed request retries the publish.',
    ],
  },
  'admin-reject': {
    tier: 'reviewer',
    what: 'Rejects by ID, with a reason the requester receives by DM.',
    lines: ['`id:` — the request number.', '`reason:` — required; be kind, they can file again.'],
  },
  'admin-stats': {
    tier: 'admin',
    what: 'Request metrics at a glance.',
    lines: ['Counts by status, what was published in the last 30 days, and the oldest request still waiting.'],
  },
  'admin-sync': {
    tier: 'admin',
    what: 'Consistency sweep between the bot’s records and the live site.',
    lines: [
      'Checks the current-event flag, requests stuck in approved, and published rows that vanished.',
      'Cleans up orphaned staging uploads while it’s at it.',
    ],
  },
  'admin-panel': {
    tier: 'admin',
    what: 'Posts the welcome card into the channel you run it in.',
    lines: [
      'No options. The card is a full button menu: profile setup, events, site content, gallery, suggestions, your requests, and help — each opens pickers and forms, no commands needed.',
      'Photos too: gallery uploads have their own button, and editing a member, partner or testimonial offers a fields-or-photo choice, like the command options.',
      'Meant for #website-requests — run it there once, then pin the card. The buttons respect tiers like the commands do.',
    ],
  },
  'admin-config': {
    tier: 'superadmin',
    what: 'Ribo’s settings, stored in the database and changeable without a redeploy.',
    lines: [
      '`show` — everything at a glance.',
      '`channels` — `review:` where review cards go (required); `notify:` an optional fallback channel for people with DMs off — leave it unset for DM-only.',
      '`settings` — auto-publish on approve, photos per request, open requests per user, batch size.',
      '`digest` — the daily pending-requests reminder: on/off, hour, timezone.',
    ],
  },
  'admin-roles': {
    tier: 'superadmin',
    what: 'Maps Discord roles to Ribo tiers: member < submitter < reviewer < admin < superadmin.',
    lines: [
      '`show` — the current mapping.',
      '`add tier: role:` — grant a tier to a role. `@everyone` works here, e.g. to let everyone submit.',
      '`remove tier: role:` — take it back.',
      'A person’s tier is the highest their roles map to.',
    ],
  },
}

export function overview(tier: Tier): EmbedBuilder {
  const sections: string[] = []
  sections.push('**For everyone**', ...MEMBER_LINES)
  if (hasTier(tier, 'submitter')) sections.push('', '**Requesting website changes**', ...SUBMITTER_LINES)
  if (hasTier(tier, 'reviewer')) sections.push('', '**Reviewing**', ...REVIEWER_LINES)
  if (hasTier(tier, 'admin')) sections.push('', '**Admin**', ...ADMIN_LINES)
  if (hasTier(tier, 'superadmin')) sections.push('', '**Configuration**', ...SUPER_LINES)
  sections.push(
    '',
    '_How it works: you submit a form → a reviewer approves it in the review channel → the change is live on ubcpss.ca on the next page load. 🧬_',
  )
  return new EmbedBuilder()
    .setColor(0x0d9488)
    .setTitle('Ribo — website requests, right here in Discord')
    .setDescription(sections.join('\n'))
    .setFooter({ text: `your tier: ${tier}` })
}

function guideEmbed(name: string, guide: (typeof GUIDES)[string]): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x0d9488)
    .setTitle(`/${name}`)
    .setDescription([guide.what, '', ...guide.lines].join('\n'))
    .setFooter({ text: `tier required: ${guide.tier}` })
}

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('What Ribo can do for you')
    .addStringOption((o) =>
      o.setName('command').setDescription('One command, explained in full').setAutocomplete(true),
    ),
  minTier: 'member',
  async run(i, ctx) {
    const picked = i.options.getString('command')?.replace(/^\//, '').trim().toLowerCase()
    if (!picked) {
      await i.reply({ embeds: [overview(ctx.tier)], flags: MessageFlags.Ephemeral })
      return
    }
    const guide = GUIDES[picked]
    if (!guide) {
      await i.reply({ content: `I don't have a command called \`/${picked}\` — run \`/help\` for the list.`, flags: MessageFlags.Ephemeral })
      return
    }
    if (!hasTier(ctx.tier, guide.tier)) {
      await i.reply({
        content: `\`/${picked}\` needs the **${guide.tier}** tier — your tier is **${ctx.tier}**.`,
        flags: MessageFlags.Ephemeral,
      })
      return
    }
    await i.reply({ embeds: [guideEmbed(picked, guide)], flags: MessageFlags.Ephemeral })
  },
  async autocomplete(i, ctx) {
    const typed = i.options.getFocused().replace(/^\//, '').trim().toLowerCase()
    const names = Object.keys(GUIDES)
      .filter((name) => hasTier(ctx.tier, GUIDES[name].tier))
      .filter((name) => name.includes(typed))
      .slice(0, 25)
    await i.respond(names.map((name) => ({ name: `/${name}`, value: name })))
  },
}

export default command
