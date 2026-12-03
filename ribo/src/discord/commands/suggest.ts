import {
  ActionRowBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ModalActionRowComponentBuilder,
} from 'discord.js'
import { encodeId } from '../customId.js'
import type { CommandModule } from '../router.js'

/** Shared with the welcome panel's 💡 button. */
export function suggestModal(): ModalBuilder {
  return new ModalBuilder()
      .setCustomId(encodeId('sg', 'm'))
      .setTitle('Suggestion for the website team')
      .addComponents(
        new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('summary')
            .setLabel('One-line summary')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setRequired(true),
        ),
        new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('details')
            .setLabel('Your suggestion or request')
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(1500)
            .setPlaceholder('What should change on the site, and why? Links welcome.')
            .setRequired(true),
        ),
      )
}

/** Freeform suggestion box: no form schema, no publish — a card straight to the review channel. */
const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Anything the other commands don’t cover: ideas, fixes, general website requests'),
  minTier: 'submitter',
  async run(i) {
    await i.showModal(suggestModal())
  },
}

export default command
