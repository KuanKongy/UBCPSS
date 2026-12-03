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
  'Ribo turns your requests into changes on **ubcpss.ca**. Everything here is private: replies are visible only to you, so the channel stays clean.',
  '',
  '**How it works**',
  '1. Pick a button below, or type a `/request-…` command.',
  '2. Fill the pop-up form and press **Submit request**.',
  '3. A reviewer approves it and the change goes live. You get a DM at every step.',
  '',
  '_Lost? `/help` lists everything you can run, and `/help command:` explains one command in full._',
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
      .setTitle('👋 Website requests start here')
      .setDescription(WELCOME)
      .setFooter({ text: 'Ribo 🧬 — UBCPSS website assistant' })
    const buttons = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId(encodeId('pn', 'e')).setStyle(ButtonStyle.Primary).setEmoji('📅').setLabel('Add an event'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'm')).setStyle(ButtonStyle.Primary).setEmoji('👤').setLabel('Update a member'),
      new ButtonBuilder().setCustomId(encodeId('pn', 's')).setStyle(ButtonStyle.Secondary).setEmoji('💡').setLabel('Suggest something'),
      new ButtonBuilder().setCustomId(encodeId('pn', 'h')).setStyle(ButtonStyle.Secondary).setEmoji('❓').setLabel('What can I do?'),
    )
    // A visible reply, not ephemeral: this card stays in the channel for everyone.
    await i.reply({ embeds: [embed], components: [buttons] })
  },
}

export default command
