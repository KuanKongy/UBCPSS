import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  type MessageActionRowComponentBuilder,
} from 'discord.js'
import { encodeId } from '../../customId.js'
import type { CommandModule } from '../../router.js'

const WELCOME = [
  "I'm Ribo. I keep **ubcpss.ca** up to date: member profiles, events, photo albums and more.",
  '',
  'Start with your own profile. Add your photo, email and LinkedIn so people can actually reach you. Professors and collaborators do check the team page, and a profile they can contact beats a name they cannot.',
  '',
  'Everything you send me is private. Only you see my replies, and only reviewers see your requests. Do not be shy.',
  '',
  'Pick a button below and fill the short form. A reviewer approves it, the site updates, and I DM you at every step. Run `/help` any time to see everything I can do.',
].join('\n')

/** Posts the ElevenLabs-style welcome card into the channel it is run in. */
const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin-panel')
    .setDescription('Post the welcome card with quick-start buttons in this channel'),
  minTier: 'admin',
  async run(i) {
    const embed = new EmbedBuilder()
      .setColor(0x0d9488)
      .setTitle('👋 Time to set up your presence on ubcpss.ca')
      .setDescription(WELCOME)
      .setFooter({ text: 'Ribo 🧬 — UBCPSS website assistant' })
    const rowOne = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId(encodeId('pn', 'm')).setStyle(ButtonStyle.Primary).setEmoji('👤').setLabel('Set up my profile'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'ev')).setStyle(ButtonStyle.Primary).setEmoji('📅').setLabel('Events'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'ct')).setStyle(ButtonStyle.Primary).setEmoji('📝').setLabel('Site content'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'ga')).setStyle(ButtonStyle.Primary).setEmoji('🖼️').setLabel('Gallery'),
    )
    const rowTwo = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId(encodeId('pn', 's')).setStyle(ButtonStyle.Secondary).setEmoji('💡').setLabel('Suggest something'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'r')).setStyle(ButtonStyle.Secondary).setEmoji('📨').setLabel('My requests'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'h')).setStyle(ButtonStyle.Secondary).setEmoji('❓').setLabel('What can I do?'),
    )
    // A visible reply, not ephemeral: this card stays in the channel for everyone.
    await i.reply({ embeds: [embed], components: [rowOne, rowTwo] })
  },
}

export default command
